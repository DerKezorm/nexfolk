"""neximmich contract tests: nexfolk's adapter (copied once from the module's template, now nexfolk's file).

The contract tests in ``backend/tests/neximmich/`` run the module inside nexfolk: its configuration and store
(``services/immich_store.py``: photos, the large picture, with people), its routes under ``/api/immich`` (nexfolk has
no app interface under ``/api/app/1`` yet), the right "Immich erlaubt" of konten 1.3.0, and a contact of the role as
the place a photo is taken into. Taking hands the picture to the page, which keeps it with "Sichern" through
``PUT /api/contacts/{id}/photo`` like a file chosen; ``holds`` goes that way and reads the photo back. The database is
the one of the test session (``tests/conftest.py`` empties it before every test).
"""

from __future__ import annotations

import base64
import itertools
from typing import Any

from immich_contract import StandardAdapter

ROLES = ("operator", "member", "other")
_names = itertools.count()


class Adapter(StandardAdapter):
    package = "app.vendor.neximmich"
    prefix = "/api/immich"
    app_prefix: str | None = None
    hello: str | None = None

    def start(self) -> None:
        from app.db import SessionLocal
        from app.models import MEMBER, OPERATOR, Account
        from app.security import hash_password
        from app.services import avatars, immich_store

        immich_store.configure()
        self.limit = avatars.MAX_BYTES
        self.ids: dict[str, int] = {}
        self.clients: list[Any] = []
        run = next(_names)
        with SessionLocal() as db:
            for role in ROLES:
                row = Account(name=f"immich{run}-{role}", display_name=f"{role.capitalize()} {run}",
                              email=f"{role}{run}@example.com", email_confirmed=True,
                              role=OPERATOR if role == "operator" else MEMBER,
                              password_hash=hash_password("correct horse battery"))
                db.add(row)
                db.commit()
                self.ids[role] = row.id

    def stop(self) -> None:
        from app.services import avatars

        avatars.MAX_BYTES = self.limit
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

    def set_right(self, role: str, allowed: bool) -> None:
        from app.db import SessionLocal
        from app.services.konten_store import KontenStore
        from app.vendor import nexkonten

        with SessionLocal() as db:
            nexkonten.manage.set_right(KontenStore(db), self.ids[role], "immich", allowed,
                                       actor_id=self.ids["operator"])
            db.commit()

    def set_limit_mb(self, megabytes: int) -> None:
        # nexfolk's limit is fixed, no setting of the operator (20 MB, ``avatars.MAX_BYTES``, the same as for an
        # upload); the test moves it for its run, ``stop`` puts it back.
        from app.services import avatars

        avatars.MAX_BYTES = megabytes * 1024 * 1024

    def target(self, role: str) -> dict[str, Any]:
        client = self.client(role)
        book = client.post("/api/books", json={"name": f"Familie {next(_names)}"})
        assert book.status_code == 201, book.text
        made = client.post("/api/contacts", json={"book": book.json()["id"], "fields": {"given": "Anna", "family": "Beispiel"}})
        assert made.status_code in (200, 201), made.text
        return {"contact": made.json()["id"], "name": "Anna Beispiel"}

    def holds(self, role: str, target: dict[str, Any], answer: dict[str, Any]) -> bool:
        picture = str(answer.get("picture") or "")
        if not picture.startswith("data:image/jpeg;base64,"):
            return False
        client = self.client(role)
        crop = answer["crop"]
        put = client.put(f"/api/contacts/{target['contact']}/photo",
                         content=base64.b64decode(picture.split(",", 1)[1]),
                         params={"x": crop["x"], "y": crop["y"], "size": crop["size"]},
                         headers={"Content-Type": "image/jpeg"})
        if put.status_code != 200:
            return False
        found = client.get(f"/api/contacts/{target['contact']}/photo")
        return found.status_code == 200 and found.content[:3] == b"\xff\xd8\xff"

    def kept_name(self, role: str, target: dict[str, Any], answer: dict[str, Any]) -> str | None:
        # A contact's photo has no name of its own: it lies in the card.
        return None

    def stored_link(self, role: str) -> str:
        from app.db import SessionLocal
        from app.models_immich import ImmichLink

        with SessionLocal() as db:
            row = db.get(ImmichLink, self.ids[role])
            return row.sealed if row is not None else ""
