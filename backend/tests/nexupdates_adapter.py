"""nexupdates contract tests: nexfolk's adapter (copied once from the module's template, now nexfolk's file).

The contract tests in ``backend/tests/nexupdates/`` run the module inside nexfolk: its start (``services/updates.py``
configures the module with the switch ``update_check`` in the settings table), its checks of accounts and operators,
the routes under ``/api/about`` and the setup route ``POST /api/setup`` with its box "Nach neuen Versionen sehen". The
database is the one of the test session (``tests/conftest.py`` empties it before every test). The accounts come only
when a test asks for a client, so the setup still finds an empty installation.

nexfolk has no bell (U19): nothing looks in the background and no operator is told. ``look`` is what nexfolk does
instead, the operator opening "Über nexfolk" (after the module's background look, which does nothing here); the bell
cases skip.
TODO updates 0.1.1: the contract has no switch for an app without a bell (einst-fragen/nexfolk-module.md, Nr. 1).
"""

from __future__ import annotations

from typing import Any

import pytest
from updates_contract import StandardAdapter, contract_package

ROLES = {"operator": "olli", "member": "mika"}


class Adapter(StandardAdapter):
    package = "app.vendor.nexupdates"
    prefix = "/api/about"
    also: tuple[str, ...] = ()

    def start(self) -> None:
        from fastapi.testclient import TestClient

        from app.main import app
        from tests.conftest import TAB

        self._accounts: dict[str, Any] = {}
        self._clients: dict[str, Any] = {}
        self._main = TestClient(app, base_url="http://testserver", headers=TAB)
        self._main.__enter__()

    def stop(self) -> None:
        from app.services import updates

        for client in self._clients.values():
            client.close()
        self._main.__exit__(None, None, None)
        # The contract pointed the module at its stand-in; the next test gets nexfolk's own configuration again.
        updates.configure()

    def restart(self) -> None:
        """The next start on the same data: nexfolk configures the module as at every start."""
        from app.services import updates

        updates.configure()

    def client(self, role: str) -> Any:
        from app.models import MEMBER, OPERATOR
        from tests.conftest import new_client

        if role not in self._clients:
            if role == "anonymous":
                self._clients[role] = new_client(None)
            else:
                if role not in self._accounts:
                    from tests.conftest import make_account

                    self._accounts[role] = make_account(ROLES[role], OPERATOR if role == "operator" else MEMBER)
                self._clients[role] = new_client(self._accounts[role])
        return self._clients[role]

    def stored_switch(self) -> Any:
        from app.db import SessionLocal
        from app.models import Setting

        with SessionLocal() as db:
            row = db.get(Setting, "update_check")
            return None if row is None else row.value

    def store_legacy_switch(self, on: bool) -> None:
        """As nexfolk wrote it before the module: a boolean under ``update_check`` (the settings page, the about
        page)."""
        from app.db import SessionLocal
        from app.services import settings_service

        with SessionLocal() as db:
            settings_service.save(db, {"update_check": on})

    def setup(self, on: bool) -> None:
        from tests.conftest import SETUP_CODE

        answer = self._main.post("/api/setup", json={
            "display_name": "Setup", "password": "correct horse battery staple", "code": SETUP_CODE,
            "update_check": on,
        })
        assert answer.status_code == 200, answer.text

    def look(self) -> None:
        # The module's background look does nothing without a bell (U19); then an operator opens "Über nexfolk".
        assert contract_package(self).look_once() is None
        self.client("operator").get(f"{self.prefix}/updates")

    def bell(self) -> list[str]:
        pytest.skip("nexfolk has no bell (U19): no operator is told in the background")

    def bell_notices(self) -> list[tuple[str, str, str]]:
        pytest.skip("nexfolk has no bell (U19): no operator is told in the background")
