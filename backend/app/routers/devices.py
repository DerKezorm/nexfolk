"""Setting up the address books on phones and programs (CardDAV).

| Method | Path | What |
|---|---|---|
| GET | ``/api/devices`` | the own devices, the address and name to type, HTTPS, the books that can come along |
| POST | ``/api/devices`` | ``{"name", "books"}``: a device, its password (shown once), a setup link (QR, 10 min) |
| PATCH | ``/api/devices/{id}`` | ``{"name"?, "books"?}``: rename a device, change its books |
| DELETE | ``/api/devices/{id}`` | lock a device out |
| GET | ``/api/device-setup/{code}`` | without sign-in: what the setup page on the phone shows |
| GET | ``/api/device-setup/{code}/profile`` | without sign-in: the profile for iPhone and iPad (one account per book) |
| POST | ``/api/device-setup/{code}/credentials`` | without sign-in: address, name, password to type |
"""

from __future__ import annotations

from typing import Annotated, Any
from urllib.parse import urlsplit

import segno
from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import get_settings
from ..deps import Account, DbSession
from ..errors import error
from ..models import Account as AccountRow
from ..services import devices, folk, settings_service

router = APIRouter(tags=["devices"])

BookIds = list[Annotated[str, Field(min_length=1, max_length=36)]]


class DeviceIn(BaseModel):
    name: str = Field(max_length=400)
    #: The books the device gets; left out or null: every book, also those that come later.
    books: BookIds | None = Field(default=None, max_length=200)
    #: What kind of device it is ("iPhone", "DAVx5"), until it says so itself at its first sync.
    kind: str = Field(default="", max_length=40)


class DevicePatch(BaseModel):
    name: str | None = Field(default=None, max_length=400)
    books: BookIds | None = Field(default=None, max_length=200)
    all_books: bool = False


def base_url(request: Request, db: Session) -> str:
    """The address devices reach nexfolk under: the public address when set, else this request's."""
    return settings_service.public_url(db) or str(request.base_url).rstrip("/")


def https(request: Request, db: Session) -> bool:
    if get_settings().dav_allow_http:
        return True
    return base_url(request, db).lower().startswith("https://") and request.url.scheme == "https"


def books_of(db: Session, account: AccountRow, chosen: list[str] | None) -> list[dict[str, Any]]:
    return [
        {"id": book.id, "name": book.name, "color": book.color, "right": right}
        for book, right in folk.books_for_device(db, account, chosen)
    ]


def _check_books(db: Session, account: AccountRow, books: list[str] | None) -> list[str] | None:
    if books is None:
        return None
    seen = {book.id for book, _ in folk.visible_books(db, account)}
    return [book for book in dict.fromkeys(books) if book in seen]


@router.get("/api/devices", summary="Own devices and what to type into an address book program")
def list_devices(request: Request, account: Account, db: DbSession) -> dict[str, Any]:
    return {
        "devices": devices.listing(db, account),
        "https": https(request, db),
        "address": base_url(request, db) + "/dav/",
        "user": account.name,
        "books": books_of(db, account, None),
        "minutes": devices.SETUP_MINUTES,
    }


@router.post("/api/devices", status_code=201, summary="A device with its own password and a setup link")
def create_device(payload: DeviceIn, request: Request, account: Account, db: DbSession) -> dict[str, Any]:
    if not https(request, db):
        raise error("https_required", "Address book programs connect only over HTTPS.", 409)
    device, password, token = devices.create(db, account, payload.name, _check_books(db, account, payload.books))
    if payload.kind:
        device.client = payload.kind.strip()[:40]
        db.commit()
    link = f"{base_url(request, db)}/setup/{token}"
    return {
        "device": devices.device_out(device),
        "password": password,
        "address": base_url(request, db) + "/dav/",
        "user": account.name,
        "code": token,
        "link": link,
        "qr": segno.make(link, error="m").svg_data_uri(scale=4, border=2),
        "minutes": devices.SETUP_MINUTES,
    }


@router.patch("/api/devices/{device_id}", summary="Rename a device or change the books it gets")
def update_device(device_id: int, payload: DevicePatch, account: Account, db: DbSession) -> dict[str, Any]:
    device = devices.own(db, account, device_id)
    if payload.name is not None:
        device.name = devices.clean_name(payload.name)
    if payload.all_books:
        device.books = None
    elif payload.books is not None:
        device.books = _check_books(db, account, payload.books)
    db.commit()
    return devices.device_out(device)


@router.delete("/api/devices/{device_id}", status_code=204, summary="Lock a device out")
def lock_out(device_id: int, account: Account, db: DbSession) -> None:
    devices.lock_out(db, account, device_id)


@router.get("/api/device-setup/{code}", summary="What the setup page on the phone shows")
def setup_page(code: str, db: DbSession) -> dict[str, Any]:
    row = devices.setup_of(db, code)
    account, device, _ = devices.use(db, code)
    return {
        "device": device.name,
        "account": account.shown_name,
        "books": books_of(db, account, device.books),
        "expires_at": row.expires_at.isoformat(),
    }


@router.get("/api/device-setup/{code}/profile", summary="The profile for iPhone and iPad, one account per book")
def setup_profile(code: str, request: Request, db: DbSession) -> Response:
    account, device, password = devices.use(db, code)
    base = base_url(request, db)
    parts = urlsplit(base)
    secure = parts.scheme == "https"
    books = [(b["id"], b["name"]) for b in books_of(db, account, device.books)]
    body = devices.mobileconfig(
        host=parts.hostname or "",
        port=parts.port or (443 if secure else 80),
        https=secure,
        base=base,
        account=account,
        device=device,
        password=password,
        books=books,
    )
    return Response(
        content=devices.sign_profile(body),
        media_type="application/x-apple-aspen-config",
        headers={"Content-Disposition": 'attachment; filename="nexfolk.mobileconfig"', "Cache-Control": "no-store"},
    )


@router.post("/api/device-setup/{code}/credentials", summary="Address, name and password to type")
def setup_credentials(code: str, request: Request, db: DbSession) -> dict[str, Any]:
    account, device, password = devices.use(db, code)
    return {
        "address": base_url(request, db) + "/dav/",
        "user": account.name,
        "password": password,
        "device": device.name,
        "books": books_of(db, account, device.books),
    }
