"""Connections with other nex apps: the routes of the shared module ``vendor/nexverbinden`` (verbinden 0.1.4) with
nexfolk's store (``services/verbinden.py``).

The same places in every app: ``/.well-known/nex-app`` (who answers here), ``/api/connect/…`` (the cards, the consent,
the operator's switch and addresses, and between the apps ``token``, ``revoke``, ``retire``, ``hello``), the pages
``/connect/app`` and ``/connect/return`` in the browser. nexfolk is a host only: its partners use its ``/api/v1``
(``routers/v1.py``).
"""

from __future__ import annotations

from collections.abc import Iterator

from fastapi import HTTPException, Request

from ..deps import DbSession, require_account, require_operator
from ..services import settings_service
from ..services import verbinden as verbinden_service
from ..services.verbinden import CONFIG, VerbindenStore
from ..vendor.nexverbinden import Refused, api


def _store(db: DbSession) -> Iterator[VerbindenStore]:
    yield VerbindenStore(db)


def _address(request: Request) -> str:
    from ..db import SessionLocal

    with SessionLocal() as db:
        public = settings_service.public_url(db)
    return public or str(request.base_url).rstrip("/")


def _error(refusal: Refused) -> Exception:
    # nexfolk's form of a refusal: {"detail": {"code", "message", …}}.
    return HTTPException(status_code=refusal.status, detail=refusal.as_dict())


router = api.router(config=CONFIG, store=_store, account=require_account, operator=require_operator,
                    address=_address, error=_error, tags=["connect"],
                    # Through a small wrapper, so that the contract hears every call (V39).
                    on_disconnected=lambda store, account_id, partner: verbinden_service.disconnected(
                        store, account_id, partner))
