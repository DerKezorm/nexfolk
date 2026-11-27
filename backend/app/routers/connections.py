"""API keys (schluessel 1.0.0, plan "Einstellungen" E27): the routes of the shared key module for the cards
"API-Schlüssel" (Mein Konto › Verbindungen), "Schnittstellen" (Server › Verbindungen) and "API-Schlüssel aller Konten"
(Server › Konten) under ``/api/connections``, browser sessions only; and the first route a key reaches,
``GET /api/v1/me``.

A key of nexfolk reads only: besides ``/api/v1/me`` the address books, contacts and birthdays of ``routers/v1.py``
(stage E6 as far as the modules need it; the routes that change are for connections with other nex apps).
``GET /api/v1/docs`` describes the interface for a signed-in browser (the link "Beschreibung der Schnittstelle" of the
cards, E39 as nexnotes).
"""

from __future__ import annotations

import html
from collections.abc import Iterator
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse

from ..deps import DbSession, require_account, require_operator
from ..services import settings_service
from ..services.schluessel_store import CONFIG, SchluesselStore
from ..vendor import nexschluessel
from ..vendor.nexschluessel import api


def _store(db: DbSession) -> Iterator[SchluesselStore]:
    yield SchluesselStore(db)


def _address(request: Request) -> str:
    from ..db import SessionLocal

    with SessionLocal() as db:
        public = settings_service.public_url(db)
    return public or str(request.base_url).rstrip("/")


router = APIRouter()
router.include_router(api.router(config=CONFIG, store=_store, account=require_account, operator=require_operator,
                                 address=_address, tags=["keys"]))


@router.get("/api/v1/me", tags=["api"], summary="Who a key acts for, and its right")
def me(request: Request, db: DbSession) -> dict[str, Any]:
    try:
        found = nexschluessel.authenticate(SchluesselStore(db), CONFIG,
                                           nexschluessel.tokens.bearer(request.headers.get("authorization")))
    except nexschluessel.KeyRefused as refusal:
        raise HTTPException(status_code=refusal.status, detail=refusal.as_dict()) from None
    db.commit()
    return {"id": found.holder.id, "name": found.holder.name, "display_name": found.holder.display_name,
            "right": found.key.right}


#: What the description says of each route for programs (method, path, what it answers).
ROUTES = [
    ("GET", "/api/v1/me", "Who the key acts for: id, name, display name, and the key's right (read)."),
    ("GET", "/api/v1/address-books", "The address books the account sees: id, name, its right, number of contacts."),
    ("GET", "/api/v1/contacts", "Contacts by name, with their fields; ?book=<id>, ?q=<words>, ?limit=, ?offset=."),
    ("GET", "/api/v1/contacts/{id}", "One contact with its fields, relations and anniversaries."),
    ("GET", "/api/v1/people", "People by name or mail address (?q=, ?limit=): only id, name and mail addresses."),
    ("GET", "/api/v1/birthdays", "Birthdays and anniversaries from today on, with the age; ?days=1 to 366 (30)."),
]


@router.get("/api/v1/docs", include_in_schema=False)
def docs(request: Request, db: DbSession) -> HTMLResponse:
    """The description of the interface, for a member signed in in the browser (never a key: a program reads the
    routes themselves)."""
    if request.headers.get("authorization"):
        raise HTTPException(status_code=401, detail={"code": "sign_in_required", "message": "Sign in first."})
    require_account(request)
    off = not SchluesselStore(db).switch(nexschluessel.SWITCH_API)
    notice = ("<p><strong>The operator has switched the API off.</strong> Keys work again once it is switched on.</p>"
              if off else "")
    rows = "".join(
        f"<tr><td><code>{html.escape(method)}</code></td><td><code>{html.escape(path)}</code></td>"
        f"<td>{html.escape(text)}</td></tr>"
        for method, path, text in ROUTES
    )
    page = (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1"><title>nexfolk API</title></head><body>'
        f"<h1>nexfolk API</h1>{notice}"
        "<p>Every request carries an API key in <code>Authorization: Bearer nf_api_…</code>. A key reads only and "
        "never more than its account. Make one under Settings › My account › Connections › API keys.</p>"
        "<p>Errors answer as <code>{\"detail\": {\"code\", \"message\"}}</code>: 401 <code>token_invalid</code> "
        "(unknown, blocked, expired, or its account out), 401 <code>second_factor_required</code> (the account owes a "
        "second factor), 403 <code>api_off</code> (the operator switched the interface off).</p>"
        f"<table><thead><tr><th>Method</th><th>Path</th><th>Answer</th></tr></thead><tbody>{rows}</tbody></table>"
        "</body></html>"
    )
    return HTMLResponse(page, headers={"Cache-Control": "no-store"})
