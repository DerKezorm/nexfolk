"""The symbols of address books are the lucide names of the kit's catalogue (ui 1.6.0, since 0.6.0): the server knows the
same names as the page, renames the short names of before once and takes a short name from a page of before."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from app import db as app_db
from app.db import SessionLocal
from app.models import Account
from app.models_folk import AddressBook
from app.services import settings_service, symbols

CATALOGUE = Path(__file__).resolve().parents[2] / "frontend" / "src" / "vendor" / "nexui" / "symbolCatalogue.ts"
ENTRY = re.compile(r"^  \{ name: '([a-z0-9-]+)',.*$", re.MULTILINE)
WAS = re.compile(r"was: '([a-z0-9-]+)'")


def _entries() -> list[tuple[str, str]]:
    """Each symbol of the catalogue with the short name it had in nexnotes (``was``), or ``""``."""
    out = []
    for line in ENTRY.finditer(CATALOGUE.read_text(encoding="utf-8")):
        was = WAS.search(line.group(0))
        out.append((line.group(1), was.group(1) if was else ""))
    return out


def _book(client: TestClient, name: str = "Familie", **more) -> str:
    answer = client.post("/api/books", json={"name": name, **more})
    assert answer.status_code == 201, answer.text
    return answer.json()["id"]


def _icons(client: TestClient) -> dict[str, str]:
    return {book["id"]: book["icon"] for book in client.get("/api/folk").json()["books"]}


def test_the_server_knows_the_kits_catalogue() -> None:
    entries = _entries()
    assert len(entries) == 272
    assert symbols.SYMBOLS == tuple(name for name, _ in entries)


def test_the_old_names_are_the_kits() -> None:
    # The kit's symbolFromAppName(name, 'nexnotes'): every short name of before that is not its lucide name.
    assert symbols.OLD_NAMES == {old: name for name, old in _entries() if old}
    assert len(symbols.OLD_NAMES) == 89
    assert symbols.OLD_NAMES["people"] == "users"
    assert symbols.OLD_NAMES["book"] == "book-open" and symbols.OLD_NAMES["book-closed"] == "book"
    assert symbols.OLD_NAMES["phone"] == "smartphone" and symbols.OLD_NAMES["call"] == "phone"


def test_a_page_of_before_sends_a_short_name(client: TestClient, operator: Account) -> None:
    book = _book(client, icon="people")
    assert _icons(client)[book] == "users"
    assert client.patch(f"/api/books/{book}", json={"icon": "checklist"}).status_code == 204
    assert _icons(client)[book] == "list-checks"
    # ``book``, ``phone`` and ``key`` are lucide names as well: they stay what they say now.
    for name in ("book", "phone", "key"):
        assert client.patch(f"/api/books/{book}", json={"icon": name}).status_code == 204
        assert _icons(client)[book] == name


def test_only_names_of_the_catalogue(client: TestClient, operator: Account) -> None:
    book = _book(client)
    for wrong in ("gift-box", "briefcase2", "book-user", "a" * 40):
        refused = client.patch(f"/api/books/{book}", json={"icon": wrong})
        assert refused.status_code == 422 and refused.json()["detail"]["code"] == "book_icon_invalid", wrong
    assert client.patch(f"/api/books/{book}", json={"icon": "chef-hat"}).status_code == 204


def _store(**icons: str) -> None:
    with SessionLocal() as db:
        for book_id, icon in icons.items():
            db.execute(update(AddressBook).where(AddressBook.id == book_id).values(icon=icon))
        db.commit()
        settings_service.save(db, {symbols.MIGRATED: ""})


def test_the_stored_names_of_before_are_renamed_once(
    client: TestClient, operator: Account, monkeypatch: pytest.MonkeyPatch
) -> None:
    ids = {name: _book(client, name) for name in ("a", "b", "c", "d", "e", "f", "g")}
    # As a database of 0.5.0 holds them: short names, one unknown, none, one that is the same either way.
    _store(**{ids["a"]: "people", ids["b"]: "book", ids["c"]: "book-closed", ids["d"]: "phone", ids["e"]: "call",
              ids["f"]: "gift-box", ids["g"]: ""})
    made: list[str] = []
    monkeypatch.setattr("app.services.backups.create", lambda **kw: made.append(kw.get("note", "")))
    assert app_db._symbol_names() == 5
    assert made == ["before renaming symbols"]
    icons = _icons(client)
    # book (open) and book-closed do not run into each other, nor phone (smartphone) and call (phone).
    assert [icons[ids[name]] for name in "abcdefg"] == ["users", "book-open", "book", "smartphone", "phone", "gift-box", ""]
    with SessionLocal() as db:
        assert settings_service.get(db, symbols.MIGRATED) == symbols.LUCIDE
    # Once only: a lucide name that was a short name before (book) is not moved again.
    assert app_db._symbol_names() == 0 and made == ["before renaming symbols"]
    assert _icons(client)[ids["c"]] == "book"


def test_nothing_to_rename_makes_no_backup(
    client: TestClient, operator: Account, monkeypatch: pytest.MonkeyPatch
) -> None:
    book = _book(client, icon="users")
    _store(**{book: "users"})
    made: list[str] = []
    monkeypatch.setattr("app.services.backups.create", lambda **kw: made.append("x"))
    assert app_db._symbol_names() == 0 and made == []
    assert _icons(client)[book] == "users"
    with SessionLocal() as db:
        assert settings_service.get(db, symbols.MIGRATED) == symbols.LUCIDE
