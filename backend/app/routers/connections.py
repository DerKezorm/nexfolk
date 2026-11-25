"""API keys (schluessel 1.0.0, plan "Einstellungen" E27): the routes of the shared key module for the cards
"API-Schlüssel" (Mein Konto › Verbindungen), "Schnittstellen" (Server › Allgemein) and "API-Schlüssel aller Konten"
(Server › Konten) under ``/api/connections``, browser sessions only; and the first route a key reaches,
``GET /api/v1/me``.

A key of nexfolk reads only. What it reads besides ``/api/v1/me`` comes with the round that connects the nex apps
(open question in the plan's notes); until then a program can check its key and who it acts for.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

from fastapi import APIRouter, HTTPException, Request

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
