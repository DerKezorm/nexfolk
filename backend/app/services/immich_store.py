"""The shared module immich (``vendor/neximmich``) over nexfolk's own tables and settings: "Aus Immich" beside choosing
a file for a contact's photo.

- **The operator's settings** are ``immich_allowed`` (off on a new server) and ``immich_address`` in the settings; the
  right per account is ``Account.immich_allowed`` (konten 1.3.0, on until the operator takes it).
- **A person's connection** lies in ``immich_links``, sealed with the server's key in a context of the account (a value
  sealed for one account never opens for another); it goes with its account.
- **What nexfolk takes** (decisions 7, 8, 10 of the plan): photos only, the large picture Immich made of it
  (``preview``; nexfolk makes 512 pixels of it anyway), one at a time, with the people of Immich and their faces.
- **Taking is choosing, as a file is chosen:** the contact editor keeps a chosen photo until "Sichern" and then puts
  it through ``PUT /api/contacts/{id}/photo`` with the square chosen, the way of an upload. So ``take`` keeps nothing
  on the server: it checks that the person may change the contact (or add to the address book of a new one), draws the
  picture anew (upright, 1600 pixels at most, nothing of the file but its pixels, as ``avatars.photo_source`` does for
  an upload) and hands it to the page with the square to start from: around the contact's face where Immich found it
  (``avatars.around_face``), else the middle.
"""

from __future__ import annotations

import base64
from collections.abc import Iterator
from typing import Any

from fastapi import Request
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..errors import error
from ..models import OPERATOR, Account
from ..models_folk import RIGHT_EDIT
from ..models_immich import ImmichLink
from ..security import decrypt_secret, encrypt_secret
from ..vendor import neximmich
from . import avatars, folk, settings_service

#: What nexfolk takes from Immich: photos, the large picture, with people.
CONFIG = neximmich.AppConfig(app_name="nexfolk", accepts=("image",), forms=("preview",), people=True,
                             logger_name="nexfolk.immich")


def configure() -> None:
    neximmich.configure(CONFIG)


def _context(account: Any) -> str:
    return f"immich|{int(account)}"


class ImmichStore:
    """``neximmich.Store`` inside one session."""

    def __init__(self, db: Session) -> None:
        self.db = db

    # --- The operator -------------------------------------------------------------------------------------------

    def settings(self) -> neximmich.Settings:
        values = settings_service.get_all(self.db)
        return neximmich.Settings(address=str(values.get("immich_address") or ""),
                                  allowed=bool(values.get("immich_allowed")))

    def save_settings(self, settings: neximmich.Settings) -> None:
        settings_service.save(self.db, {"immich_address": settings.address, "immich_allowed": settings.allowed},
                              commit=False)

    def allowed(self, account: Any) -> bool:
        return bool(self.db.scalar(select(Account.immich_allowed).where(Account.id == account)))

    # --- The person's connection ---------------------------------------------------------------------------------

    def link(self, account: Any) -> str | None:
        return self.db.scalar(select(ImmichLink.sealed).where(ImmichLink.account_id == account))

    def save_link(self, account: Any, sealed: str) -> None:
        row = self.db.get(ImmichLink, account)
        if row is None:
            self.db.add(ImmichLink(account_id=account, sealed=sealed))
        else:
            row.sealed = sealed
        self.db.flush()

    def remove_link(self, account: Any) -> None:
        self.db.execute(delete(ImmichLink).where(ImmichLink.account_id == account))

    def links(self) -> int:
        return int(self.db.scalar(select(func.count()).select_from(ImmichLink)) or 0)

    def seal(self, account: Any, text: str) -> str:
        return encrypt_secret(text, _context(account))

    def unseal(self, account: Any, sealed: str) -> str:
        return decrypt_secret(sealed, _context(account))

    def time_zone(self, account: Any) -> str:
        # nexfolk keeps no time zone per account: the server's.
        return ""

    # --- Taking a photo -------------------------------------------------------------------------------------------

    def limit(self, viewer: neximmich.Viewer) -> int | None:
        return avatars.MAX_BYTES

    def _check(self, viewer: neximmich.Viewer, target: dict[str, Any]) -> None:
        """The checks of ``PUT /api/contacts/{id}/photo``: the person may change the contact; for a contact not saved
        yet, may add to the address book it goes into."""
        account = self.db.get(Account, viewer.id)
        if account is None:
            raise error("contact_not_found", "This contact does not exist.", 404)
        contact_id = str(target.get("contact") or "")[:36]
        if contact_id:
            _contact, right = folk.visible_contact(self.db, account, contact_id)
        else:
            book, right = folk.right_of(self.db, account, str(target.get("book") or "")[:36])
            if book.source_kind and not book.source_write:
                right = "read"
        if right not in (folk.OWN, RIGHT_EDIT):
            raise error("book_read_only", "You may only read this address book.", 403)

    def admit(self, viewer: neximmich.Viewer, target: dict[str, Any], name: str, size: int | None) -> None:
        """Before anything is fetched: a contact the person may only read takes no photo."""
        self._check(viewer, target)

    def take(self, viewer: neximmich.Viewer, fetched: neximmich.Fetched, target: dict[str, Any]) -> dict[str, Any]:
        """The picture for the contact editor, drawn anew as an upload is, with the square to start from."""
        self._check(viewer, target)
        try:
            data, width, height = avatars.photo_source(fetched.read())
        except avatars.AvatarError as exc:
            raise error(exc.code, exc.message, 422, max_mb=avatars.MAX_BYTES // (1024 * 1024)) from exc
        face = avatars.around_face(fetched.faces, width, height, str(target.get("name") or "")[:300])
        crop = face or avatars.middle(width, height)
        return {"picture": "data:image/jpeg;base64," + base64.b64encode(data).decode("ascii"), "width": width,
                "height": height, "crop": crop.json(), "face": face is not None}

    def commit(self) -> None:
        self.db.commit()


def request_store(request: Request) -> Iterator[ImmichStore]:
    """The dependency of the module's routes: a store over a session of its own."""
    from ..db import SessionLocal

    with SessionLocal() as db:
        yield ImmichStore(db)


def viewer_of(account: Account) -> neximmich.Viewer:
    return neximmich.Viewer(id=account.id, operator=account.role == OPERATOR, language=account.language or "")
