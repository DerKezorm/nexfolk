"""nexschluessel contract tests: nexfolk's adapter (copied once from the module's template, now nexfolk's file).

The contract tests in ``backend/tests/nexschluessel/`` run the module inside nexfolk: its store over ``api_tokens``
(``services/schluessel_store.py``), its routes under ``/api/connections`` and the route a key reaches,
``GET /api/v1/me``. The database is the one of the test session (``tests/conftest.py`` empties it before every test).
nexfolk's API keys read only and reach every contact the account sees: no areas. Its MCP keys (with the module mcp)
read or write and may be limited to address books: ``owner`` and ``other`` have one each. The operator's MCP switch
is off on a fresh installation (MCP decision 5); here it is on, as an operator would have it, so that MCP keys can be
made (the contract switches it off where it tests the switch).
"""

from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta
from typing import Any

from schluessel_contract import LegacyKey, StandardAdapter

NAMES = {"owner": "owner", "other": "other", "operator": "keeper"}


class Adapter(StandardAdapter):
    package = "app.vendor.nexschluessel"
    prefix = "/api/connections"

    def start(self) -> None:
        from fastapi.testclient import TestClient

        from app.main import app
        from app.models import MEMBER, OPERATOR
        from tests.conftest import TAB, make_account

        self._accounts = {
            role: make_account(name, OPERATOR if role == "operator" else MEMBER) for role, name in NAMES.items()
        }
        self._clients: dict[str, Any] = {}
        self._main = TestClient(app, base_url="http://testserver", headers=TAB)
        self._main.__enter__()
        from app.db import SessionLocal
        from app.models import Account
        from app.services import folk, settings_service

        self._books: dict[str, str] = {}
        with SessionLocal() as db:
            settings_service.save(db, {"mcp_enabled": True})
            for role in ("owner", "other"):
                account = db.get(Account, self._accounts[role].id)
                assert account is not None
                self._books[role] = folk.create_book(db, account, f"{role} book", "#8a4f7d").id

    def stop(self) -> None:
        for client in self._clients.values():
            client.close()
        self._main.__exit__(None, None, None)

    def config(self) -> Any:
        from app.services.schluessel_store import CONFIG

        return CONFIG

    def client(self, role: str) -> Any:
        from tests.conftest import new_client

        if role not in self._clients:
            self._clients[role] = new_client(None if role == "anonymous" else self._accounts[role])
        return self._clients[role]

    def legacy_keys(self) -> list[LegacyKey]:
        """nexfolk never handed keys out (its frame's ``apitokens.make`` was not reachable): the only form is the one
        the frame would have written, an API token reading."""
        return [LegacyKey("API token of the frame", "api", "nf_api_", "read")]

    def make_legacy(self, spec: LegacyKey, *, account: str = "owner", expired: bool = False) -> str:
        """As the frame's ``apitokens.make`` wrote a row (``kind = 'api'``, the visible start, 90 days); a paired
        device's row beside it, which is never a key of the module."""
        from app.db import SessionLocal
        from app.models import TOKEN_API, TOKEN_DEVICE, ApiToken, utcnow

        token = spec.prefix + secrets.token_urlsafe(32)
        now = utcnow()
        with SessionLocal() as db:
            db.add(ApiToken(account_id=self._accounts[account].id, kind=TOKEN_API, name=spec.label, level=spec.right,
                            token_hash=hashlib.sha256(token.encode("utf-8")).hexdigest(),
                            prefix=token[: len(spec.prefix) + 4], created_at=now,
                            expires_at=now - timedelta(hours=1) if expired else now + timedelta(days=90)))
            db.add(ApiToken(account_id=self._accounts[account].id, kind=TOKEN_DEVICE, name="iPhone",
                            token_hash=secrets.token_hex(32), prefix="nfd_"))
            db.commit()
        return token

    def probe(self, kind: str, secret: str) -> int:
        headers = {"Authorization": f"Bearer {secret}"}
        if kind == "mcp":
            return self.client("anonymous").post(
                "/api/mcp", headers=headers, json={"jsonrpc": "2.0", "id": 1, "method": "initialize"}
            ).status_code
        return self.client("anonymous").get("/api/v1/me", headers=headers).status_code

    def owe_factor(self) -> None:
        """The operator requires a second factor; the owner has none. Its browser signed in through a provider that
        checks the second factor itself (nexfolk lets such a session in), so the page opens while the keys rest: the
        provider's check for one sign-in does not count for keys (``totp.factor_missing``)."""
        from app.db import SessionLocal
        from app.models import Account
        from app.security import SESSION_COOKIE, start_session
        from app.services import settings_service

        with SessionLocal() as db:
            settings_service.save(db, {"two_factor_required": True})
            row = db.get(Account, self._accounts["owner"].id)
            assert row is not None
            token = start_session(db, row, "127.0.0.1", "contract", provider_checked=True)
        self.client("owner").cookies.set(SESSION_COOKIE, token)

    def foreign_area(self) -> Any:
        return self._books["other"]
