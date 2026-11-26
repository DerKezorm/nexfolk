"""nexsicherung contract tests: nexfolk' adapter (copied once from the module's template, now nexfolk' file).

The contract tests in ``backend/tests/nexsicherung/`` run the module against nexfolk' real hooks
(``app/services/backup_hooks.py``), its routes (``/api/server/storage`` and the old ``/api/backups``) and its data. The
database and data folder are the ones of the test session (``tests/conftest.py`` empties the database, the attachments
and the backups before every test).
"""

from __future__ import annotations

import json
import os
import secrets
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, ClassVar

from sicherung_contract import StandardAdapter

from app.vendor.nexsicherung.routes import former_names


class Adapter(StandardAdapter):
    package = "app.vendor.nexsicherung"
    prefix = "/api/server/storage"
    legacy_prefix = "/api/backups"
    legacy_header = "x-nexfolk-password"
    # E53: what nexfolk gives the routers for its description (``routers/backups.py``): the names its own backup routes
    # had before the module, as the module lists them for /api/backups.
    operation_ids: ClassVar[dict[str, str]] = former_names(legacy_prefix)["operation_ids"]
    summaries: ClassVar[dict[str, str]] = former_names(legacy_prefix)["summaries"]
    schema_names: ClassVar[dict[str, str]] = former_names(legacy_prefix)["schema_names"]
    # The old routes check {name} as nexfolk's own did (pattern and length, ``former_names`` hands it to the router).
    name_pattern = True

    def description(self) -> dict[str, Any]:
        """nexfolk publishes its description only with ``NEXFOLK_API_DOCS``: its own, never one only for the tests."""
        from app.main import app

        return app.openapi()

    def start(self) -> None:
        from fastapi.testclient import TestClient

        from app.main import app
        from app.models import MEMBER, OPERATOR
        from tests.conftest import TAB, make_account

        self._password = secrets.token_urlsafe(12)
        self._operator = make_account("olli", OPERATOR, password=self._password)
        self._member = make_account("mika", MEMBER, password=secrets.token_urlsafe(12))
        self._clients: list[Any] = []
        self._main = TestClient(app, base_url="http://testserver", headers=TAB)
        self._main.__enter__()

    def stop(self) -> None:
        for client in self._clients:
            client.close()
        self._main.__exit__(None, None, None)

    @property
    def password(self) -> str:
        return self._password

    def _client(self, account: Any) -> Any:
        from tests.conftest import new_client

        client = new_client(account)
        self._clients.append(client)
        return client

    def operator(self) -> Any:
        return self._client(self._operator)

    def member(self) -> Any:
        return self._client(self._member)

    def restart(self) -> None:
        """The next start: the database closed, the staged restore swapped in, the database opened and checked."""
        from app.db import engine, init_db
        from app.services import backups

        engine.dispose()
        backups.configure()
        backups.tidy_at_start()
        backups.apply_pending()
        init_db()

    def add_content(self, label: str) -> None:
        """A contact in an address book of the operator, and a file in the media folder (which a backup carries)."""
        from app.db import SessionLocal
        from app.models import Account
        from app.services import backups, folk

        root = backups.media_root()
        root.mkdir(parents=True, exist_ok=True)
        name = secrets.token_hex(8) + ".bin"
        (root / name).write_bytes(label.encode() * 50)
        with SessionLocal() as db:
            account = db.get(Account, self._operator.id)
            book = folk.create_book(db, account, f"Book {label}", "#8a4f7d")
            folk.create_contact(db, account, book.id, {"fields": {"family": label}})

    def content(self) -> Any:
        from app.db import SessionLocal
        from app.models_folk import AddressBook, Contact
        from app.services import backup_hooks, backups
        from app.vendor.nexsicherung import tools

        with SessionLocal() as db:
            names = sorted(contact.sort_name for contact in db.query(Contact).filter(Contact.deleted_at.is_(None)))
            books = sorted(book.name for book in db.query(AddressBook))
        files = sorted((rel, tools.sha256_file(full)) for rel, full in backup_hooks.media_files(backups.media_root()))
        return {"contacts": names, "books": books, "files": files}

    def legacy_archive(self) -> tuple[Path, Any]:
        """A backup as nexfolk 0.1.0 made it (``services/backups.create`` before the module): the same members and
        manifest, version 0.1.0, the old name."""
        self.add_content("from the old version")
        held = self.content()
        from app.services import backup_hooks, backups

        folder = backups.folder()
        folder.mkdir(parents=True, exist_ok=True)
        moment = datetime(2026, 10, 1, 3, 0, 0, tzinfo=UTC)
        target = folder / f"nexfolk-{moment.strftime('%Y-%m-%d-%H%M%S')}.zip"
        backup_hooks.write_archive(target, {"version": "0.1.0", "created": moment.isoformat(timespec="seconds"),
                                            "kind": "scheduled", "note": ""})
        # 0.1.0 wrote the manifest as its dataclass: every field, in this order.
        with zipfile.ZipFile(target) as archive:
            manifest = json.loads(archive.read(backup_hooks.MANIFEST))
            members = [(info, archive.read(info)) for info in archive.infolist() if info.filename != backup_hooks.MANIFEST]
        old = {key: manifest[key]
               for key in ("version", "created", "kind", "note", "notes", "files", "bytes", "books", "media")}
        os.remove(target)
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
            for info, data in members:
                archive.writestr(info, data)
            archive.writestr(backup_hooks.MANIFEST, json.dumps(old, ensure_ascii=False))
        return target, held

    def settings_schedule(self) -> tuple[str, int]:
        found = self.operator().get("/api/settings").json()
        return found["backup_schedule"], found["backup_keep"]
