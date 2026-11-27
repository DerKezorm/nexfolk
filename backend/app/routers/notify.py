"""Notifications in the browser over HTTP (``services/webpush.py``): the browser's own sign-up for Web Push, the list
of the account's browsers for the page Notifications, removing one, and a test notification. What they carry (the
birthdays of the day) is sent by ``services/birthdays.py``.

A browser's sign-up belongs to the session it is made in, so these ways take the session cookie only, never a token.
The ways and their answers are nexnotes' (``/api/notify/webpush``, ``/api/notify/devices``).
"""

from __future__ import annotations

import json
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import APIRouter, FastAPI, Request
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..deps import Account, DbSession, _bearer, browser_only
from ..errors import error
from ..models import AuthSession, utcnow
from ..models_push import WebPushSubscription
from ..security import SESSION_COOKIE, hash_token
from ..services import birthdays, mailer, webpush

logger = logging.getLogger("nexfolk.webpush")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    webpush.register()
    yield


router = APIRouter(prefix="/api/notify", tags=["notifications"], lifespan=lifespan)

#: The test notification, in the account's language.
PROBE = {
    "de": {"title": "Probemeldung von nexfolk", "body": "So kommen Mitteilungen in diesem Browser an."},
    "en": {"title": "Test notification from nexfolk", "body": "This is how notifications arrive in this browser."},
}


def _session_id(request: Request, db: DbSession, *, required: bool = False) -> int | None:
    """The browser session of the request; ``None`` for a token (a device, a program)."""
    if _bearer(request):
        if required:
            raise browser_only()
        return None
    cookie = request.cookies.get(SESSION_COOKIE)
    found = db.scalar(select(AuthSession.id).where(AuthSession.token_hash == hash_token(cookie))) if cookie else None
    if found is None and required:
        raise error("sign_in_required", "Sign in first.", 401)
    return found


class KeysIn(BaseModel):
    p256dh: str = Field(min_length=1, max_length=200)
    auth: str = Field(min_length=1, max_length=100)


class SubscriptionIn(BaseModel):
    endpoint: str = Field(min_length=8, max_length=webpush.MAX_ENDPOINT)
    keys: KeysIn


@router.get("/webpush", summary="The server's key for a browser's sign-up, and whether this browser is signed up")
def webpush_state(request: Request, account: Account, db: DbSession) -> dict[str, Any]:
    """The server's public key for ``pushManager.subscribe`` and whether this browser is signed up."""
    session_id = _session_id(request, db)
    row = webpush.of_session(db, session_id) if session_id is not None else None
    return {"key": webpush.public_key(db), "subscribed": row is not None and row.account_id == account.id}


@router.put("/webpush", status_code=204, summary="This browser gets notifications from now on")
def subscribe(body: SubscriptionIn, request: Request, account: Account, db: DbSession) -> None:
    """This browser allowed notifications: from now on they come here too, until it signs out."""
    session_id = _session_id(request, db, required=True)
    assert session_id is not None
    endpoint = body.endpoint.strip()
    if not webpush.endpoint_valid(endpoint):
        raise error("webpush_endpoint", "This is not the address of a push service.", 422, fields=["endpoint"])
    if not webpush.valid_keys(body.keys.p256dh, body.keys.auth):
        raise error("webpush_keys", "The browser's keys are not usable.", 422, fields=["keys"])
    webpush.subscribe(
        db,
        account.id,
        session_id,
        endpoint,
        body.keys.p256dh,
        body.keys.auth,
        request.headers.get("user-agent", ""),
        pushed_day=birthdays.pushed_day(account),
    )
    logger.info("A browser signed up for notifications account_id=%s", account.id)


@router.delete("/webpush", status_code=204, summary="This browser gets no notifications any more")
def unsubscribe(request: Request, account: Account, db: DbSession) -> None:
    session_id = _session_id(request, db, required=True)
    assert session_id is not None
    if webpush.unsubscribe(db, account.id, session_id):
        logger.info("A browser stopped notifications account_id=%s", account.id)


@router.get("/devices", summary="Where the account's notifications arrive: its browsers")
def devices(request: Request, account: Account, db: DbSession) -> dict[str, Any]:
    """The page Notifications (plan "Einstellungen", E57): the account's browsers with this one marked, each since
    when and last reached. ``apps`` stays empty: nexfolk has no app of its own on the phone."""
    return {"apps": [], **webpush.devices_of(db, account.id, _session_id(request, db))}


@router.delete("/webpush/{subscription_id}", status_code=204, summary="Notifications off for one of the own browsers")
def remove_browser(subscription_id: int, account: Account, db: DbSession) -> None:
    """Another browser of the account gets no notifications any more (its sign-up goes). Only one's own."""
    if not webpush.remove(db, account.id, subscription_id):
        raise error("not_found", "Not found.", 404)
    logger.info("A browser was removed from notifications account_id=%s", account.id)


@router.post("/webpush/test", status_code=204, summary="A test notification to this browser")
def test_notification(request: Request, account: Account, db: DbSession) -> None:
    """``Probemeldung schicken``: one notification to this browser at once, in the account's language, opening the
    page Notifications."""
    session_id = _session_id(request, db, required=True)
    assert session_id is not None
    row = webpush.of_session(db, session_id)
    if row is None or row.account_id != account.id:
        raise error("webpush_off", "Notifications are not on in this browser.", 409)
    words = PROBE.get(mailer.language_for(db, account), PROBE["en"])
    body = {**words, "url": "/settings/notifications", "tag": "probe"}
    try:
        webpush.deliver(db, row, json.dumps(body, ensure_ascii=False).encode("utf-8"), topic="probe")
    except webpush.Gone:
        webpush.unsubscribe(db, account.id, session_id)
        raise error("webpush_off", "Notifications are not on in this browser.", 409) from None
    except webpush.Failed as exc:
        logger.warning("Test notification not delivered account_id=%s reason=%s", account.id, exc.code)
        raise error("webpush_failed", "The browser's push service did not take the notification.", 502) from exc
    fresh = db.get(WebPushSubscription, row.id)
    if fresh is not None:
        fresh.last_ok_at = utcnow()
        db.commit()
    logger.info("Test notification sent account_id=%s", account.id)
