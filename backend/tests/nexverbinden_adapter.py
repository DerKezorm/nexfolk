"""nexverbinden contract tests: nexfolk's adapter (copied once from the module's template, now nexfolk's file).

The contract tests in ``backend/tests/nexverbinden/`` connect nexfolk with a partner app the module brings
(``verbinden_partner.ReferenceApp``) playing nextime, which reads birthdays and contacts in nexfolk (catalog V2) and
grants nexfolk nothing (``birthdays.read`` and ``people.read`` since verbinden 0.1.3). nexfolk runs as in production on the database of the test session (``tests/conftest.py``
empties it before every test), at its public address ``https://folk.example.com``; ``owner`` has two address books
with a contact each (the areas a partner may be given), ``other`` one.

nexfolk had no connection typed in by hand (``older_link`` False); its older form is an API key of ``owner``
(``nf_api_``), which keeps opening ``GET /api/v1/me``. Its own tables of earlier ways to other apps are the keys
(``api_tokens``) and the device passwords for CardDAV (``devices``); the birthday calendar's address lives in the
account's preferences.
"""

from __future__ import annotations

import hashlib
import secrets
import sqlite3
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from verbinden_contract import StandardAdapter

NAMES = {"owner": "kim", "other": "sam", "operator": "keeper"}
#: The shown names ``make_account`` gives (the user name with a capital), for the consent page (verbinden 0.1.8, B1).
SHOWN = {role: name.capitalize() for role, name in NAMES.items()}


class Adapter(StandardAdapter):
    package = "app.vendor.nexverbinden"
    partner = "nextime"
    base = "https://folk.example.com"
    older_link = False
    shown_names = SHOWN

    def start(self, folder: Path, *, older: bool = False) -> None:
        from app.db import SessionLocal
        from app.main import app
        from app.models import MEMBER, OPERATOR, TOKEN_API, Account, ApiToken, utcnow
        from app.services import folk, settings_service
        from tests.conftest import TAB, make_account

        self._app = app
        self._sessions: list[Any] = []
        self._clients: dict[str | None, TestClient] = {}
        self._accounts = {
            role: make_account(name, OPERATOR if role == "operator" else MEMBER) for role, name in NAMES.items()
        }
        self._main = TestClient(app, base_url=self.base, headers=TAB)
        self._main.__enter__()
        # Every call of nexfolk's on_disconnected (V39), as the contract reads it.
        from app.services import verbinden as service

        self._ended: list[tuple[Any, str]] = []
        self._disconnected = service.disconnected

        def heard(store: Any, account_id: Any, partner: str) -> None:
            self._ended.append((account_id, partner))
            self._disconnected(store, account_id, partner)

        service.disconnected = heard
        with SessionLocal() as db:
            settings_service.save(db, {"public_url": self.base})
            for role, books in (("owner", ("Family", "Work")), ("other", ("Club",))):
                account = db.get(Account, self._accounts[role].id)
                assert account is not None
                for number, name in enumerate(books):
                    book = folk.create_book(db, account, name, "#8a4f7d")
                    folk.create_contact(db, account, book.id, {"fields": {
                        "given": f"{name} friend", "family": role, "birthday": f"1980-0{number + 1}-15"}})
            if older:
                # As the frame wrote an API token before the module (``apitokens.make``): an API key of the owner.
                token = "nf_api_" + secrets.token_urlsafe(32)
                now = utcnow()
                db.add(ApiToken(account_id=self._accounts["owner"].id, kind=TOKEN_API, name="Script", level="read",
                                token_hash=hashlib.sha256(token.encode("utf-8")).hexdigest(), prefix=token[:11],
                                created_at=now))
                db.commit()
                self.older_key = token
                self.older_key_path = "/api/v1/me"

    @property
    def store(self) -> Any:  # type: ignore[override]
        from app.db import SessionLocal
        from app.services.verbinden import VerbindenStore

        session = SessionLocal()
        self._sessions.append(session)
        return VerbindenStore(session)

    def stop(self) -> None:
        from app.services import verbinden as service

        service.disconnected = self._disconnected
        for session in self._sessions:
            session.close()
        for client in self._clients.values():
            client.close()
        self._main.__exit__(None, None, None)

    def asgi(self) -> Any:
        return self._app

    def client(self, role: str | None) -> TestClient:
        from tests.conftest import TAB, sign_in

        if role not in self._clients:
            client = TestClient(self._app, base_url=self.base, headers=TAB)
            if role is not None:
                sign_in(client, self._accounts[role])
            self._clients[role] = client
        return self._clients[role]

    def config(self) -> Any:
        from app.services.verbinden import CONFIG

        return CONFIG

    def account_id(self, role: str) -> Any:
        return self._accounts[role].id

    def disconnected(self) -> list[tuple[Any, str]]:
        return list(self._ended)

    def block(self, role: str, blocked: bool = True) -> None:
        from app.db import SessionLocal
        from app.models import Account
        from app.services import accounts

        with SessionLocal() as db:
            row = db.get(Account, self._accounts[role].id)
            if blocked:
                accounts.block(db, row)
            else:
                accounts.unblock(db, row)
        if not blocked and role in self._clients:
            # Unblocking ends the account's sessions (konten): its browser signs in again.
            from tests.conftest import sign_in

            sign_in(self._clients[role], self._accounts[role])

    def lock(self, role: str, locked: bool = True) -> None:
        """verbinden 0.2.1 (E41): the account locked after failed sign-ins, as ``KontenStore.note_failure`` leaves it."""
        from datetime import timedelta

        from app.db import SessionLocal
        from app.models import Account, utcnow

        with SessionLocal() as db:
            row = db.get(Account, self._accounts[role].id)
            assert row is not None
            row.locked_until = utcnow() + timedelta(minutes=15) if locked else None
            db.commit()

    def require_second_factor(self, role: str, required: bool = True) -> None:
        """verbinden 0.2.1 (E41): the operator requires a second factor, which the password account has not set up."""
        from app.db import SessionLocal
        from app.services import settings_service

        with SessionLocal() as db:
            settings_service.save(db, {"two_factor_required": bool(required)})

    def probe(self, purpose: str) -> str | None:
        return {
            "contacts.read": "/api/v1/contacts",
            "birthdays.read": "/api/v1/birthdays?days=366",
            "contacts.write": "/api/v1/address-books/writable",
            "people.read": "/api/v1/people?q=friend",
            # verbinden 0.3.0 (V64): business cards for nexnotes.
            "cards.read": "/api/v1/cards?q=friend",
        }[purpose]

    def people(self, answer: Any) -> list[dict[str, Any]]:
        return list(answer["people"])

    def cards(self, answer: Any) -> list[dict[str, Any]]:
        return list(answer["cards"])

    def areas_seen(self, purpose: str, answer: Any) -> set[str]:
        if purpose == "contacts.read":
            return {str(contact["book"]) for contact in answer["contacts"]}
        if purpose == "birthdays.read":
            return {str(occasion["book"]) for occasion in answer["occasions"]}
        if purpose in ("people.read", "cards.read"):
            # A person or a card names no book (only id, name, mail addresses …): the book of each, as nexfolk keeps it.
            from app.db import SessionLocal
            from app.models_folk import Contact

            found = answer["people"] if purpose == "people.read" else answer["cards"]
            with SessionLocal() as db:
                return {str(db.get(Contact, person["id"]).book_id) for person in found}
        return {str(book["id"]) for book in answer["address_books"]}

    def write_into(self, purpose: str, area: Any) -> tuple[str, str, Any]:
        # V41 (verbinden 0.1.7): nexmail writes here with contacts.write; a new contact goes into the book given.
        assert purpose == "contacts.write", purpose
        return ("POST", "/api/v1/contacts", {"book": area, "fields": {"given": "Written"}})

    def _database(self) -> str:
        from app.db import engine

        return str(engine.url.database)

    def everything(self) -> str:
        with sqlite3.connect(self._database()) as db:
            return "\n".join(db.iterdump())

    def own_tables(self) -> dict[str, Any]:
        with sqlite3.connect(self._database()) as db:
            return {name: db.execute(f'SELECT * FROM "{name}" ORDER BY rowid').fetchall()  # noqa: S608
                    for name in ("api_tokens", "devices", "device_setups")}
