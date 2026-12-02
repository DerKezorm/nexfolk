"""nexteilen contract tests: nexfolk's adapter (copied once from the module's template, now nexfolk's file).

The contract tests in ``backend/tests/nexteilen/`` run the module inside nexfolk: its configuration
(``services/teilen_store.py``), its routes under ``/api/sharing`` (nexfolk has no app interface under ``/api/app/1``
yet), the address books as the things (an own one with ``read``/``edit``, one read along from a CardDAV server that
cannot be shared), the books of ``GET /api/folk`` as what a person sees. No guest links (decision 7: never for
contacts). The database is the one of the test session (``tests/conftest.py`` empties it before every test).
"""

from __future__ import annotations

import itertools
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from teilen_contract import StandardAdapter

ROLES = ("owner", "friend", "other")
_names = itertools.count()


class Adapter(StandardAdapter):
    package = "app.vendor.nexteilen"
    post_package = "app.vendor.nexpost"
    prefix = "/api/sharing"
    app_prefix: str | None = None
    hello: str | None = None
    has_owner = True
    # nexfolk has no guide of its own: the words of sharing are in the frontend only.
    words_places: tuple[str, ...] = ("frontend/src",)
    old_words_kept: tuple[tuple[str, str, str], ...] = ()

    def start(self) -> None:
        from app.db import SessionLocal
        from app.models import MEMBER, OPERATOR, Account
        from app.security import hash_password
        from app.services import teilen_store

        teilen_store.configure()
        self.ids: dict[str, int] = {}
        self.clients: list[Any] = []
        run = next(_names)
        with SessionLocal() as db:
            for role in ROLES:
                row = Account(name=f"teilen{run}-{role}", display_name=f"{role.capitalize()} {run}",
                              email=f"{role}{run}@example.com", email_confirmed=True,
                              role=OPERATOR if role == "owner" else MEMBER,
                              password_hash=hash_password("correct horse battery"))
                db.add(row)
                db.commit()
                self.ids[role] = row.id

    def stop(self) -> None:
        for found in self.clients:
            found.close()

    def client(self, role: str) -> Any:
        from fastapi.testclient import TestClient

        from app.main import app
        from tests.conftest import TAB, sign_in

        made = TestClient(app, base_url="https://folk.example.com", headers=TAB)
        if role in self.ids:
            from app.db import SessionLocal
            from app.models import Account

            with SessionLocal() as db:
                row = db.get(Account, self.ids[role])
                assert row is not None
                db.expunge(row)
            sign_in(made, row)
        self.clients.append(made)
        return made

    def device(self, role: str) -> Any:
        raise NotImplementedError("nexfolk has no app interface under /api/app/1")

    def account_id(self, role: str) -> Any:
        return self.ids[role]

    def address(self, role: str) -> str:
        from app.db import SessionLocal
        from app.models import Account

        with SessionLocal() as db:
            row = db.get(Account, self.ids[role])
            assert row is not None
            return row.email

    def thing(self) -> tuple[str, Any]:
        made = self.client("owner").post("/api/books", json={"name": f"Familie {next(_names)}"})
        assert made.status_code == 201, made.text
        return "address_book", made.json()["id"]

    def unshareable(self) -> tuple[str, Any] | None:
        # A book read along from a CardDAV server: the source stays the source, nexfolk hands it on to nobody.
        from app.db import SessionLocal
        from app.models_folk import AddressBook

        with SessionLocal() as db:
            book = AddressBook(owner_id=self.ids["owner"], name=f"Arbeit {next(_names)}", source_kind="carddav")
            db.add(book)
            db.commit()
            return "address_book", book.id

    def sees(self, role: str, kind: str, thing_id: Any) -> bool:
        listed = self.client(role).get("/api/folk")
        assert listed.status_code == 200, listed.text
        return str(thing_id) in {book["id"] for book in listed.json()["books"]}

    def guest_opens(self, url: str) -> bool:
        return False

    def allow_guest_links(self, allowed: bool) -> None:
        return None

    def switch_share_mail(self, role: str, on: bool) -> None:
        # As on My account › Notifications: the account's own route, kept in its preferences.
        switched = self.client(role).put("/api/folk/share-mail", json={"on": on})
        assert switched.status_code == 200, switched.text
        assert switched.json()["share_mail"] is on

    def block(self, role: str) -> None:
        from app.db import SessionLocal
        from app.models import Account, utcnow

        with SessionLocal() as db:
            row = db.get(Account, self.ids[role])
            assert row is not None
            row.blocked_at = utcnow()
            db.commit()

    @contextmanager
    def store(self) -> Iterator[Any]:
        from app.db import SessionLocal
        from app.services.teilen_store import TeilenStore

        with SessionLocal() as db:
            yield TeilenStore(db, base="https://folk.example.com")
