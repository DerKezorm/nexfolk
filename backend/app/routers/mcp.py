"""AI tools (MCP): the routes of the shared module ``vendor/nexmcp`` (mcp 1.1.0) with nexfolk's store and tools
(``services/mcp.py``).

``POST /api/mcp`` for programs with a key, OAuth for programs that connect themselves (``/.well-known/…``,
``/api/oauth/register``, ``/token``, ``/revoke``; the consent behind ``/api/oauth/authorize`` for a signed-in browser,
the page ``/oauth/authorize``), and the pages' routes under ``/api/connections/mcp`` (rights per tool, requests, the
operator's settings). MCP keys themselves are made, listed and revoked through the key module
(``routers/connections.py``). The session cookie counts for nothing at ``/api/mcp``; a paired device's token opens
none of the pages (``deps.DEVICE_REFUSED_PREFIXES``). A request waiting for the account's yes goes to it by mail
(``services/mcp.notify``, MCP 14: nexfolk has no bell).
"""

from __future__ import annotations

from collections.abc import Iterator

from fastapi import HTTPException, Request

from ..deps import DbSession, client_ip, require_account, require_operator
from ..services import mcp as mcp_service
from ..services import settings_service
from ..services.mcp import CONFIG, McpStore
from ..vendor.nexmcp import McpRefused, api


def _store(db: DbSession) -> Iterator[McpStore]:
    yield McpStore(db)


def _address(request: Request) -> str:
    from ..db import SessionLocal

    with SessionLocal() as db:
        public = settings_service.public_url(db)
    return public or str(request.base_url).rstrip("/")


def _error(refusal: McpRefused) -> Exception:
    # nexfolk's form of a refusal: {"detail": {"code", "message", …}}.
    return HTTPException(status_code=refusal.status, detail=refusal.as_dict())


router = api.router(config=CONFIG, store=_store, account=require_account, operator=require_operator,
                    address=_address, sender=client_ip, prefix="/api/connections/mcp", error=_error, tags=["mcp"],
                    notify=lambda event, request: mcp_service.notify(event, request))
