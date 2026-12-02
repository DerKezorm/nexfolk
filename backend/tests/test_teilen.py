"""Sharing an address book through the shared module teilen (0.3.0): the level of before (``write``) becomes ``edit``
without anything lost, the phones keep a shared book as they had it, a share made in the dialog reaches a phone once
its person chooses the book there, the routes and the answers of before stay for programs.

The module's own contract runs in ``tests/nexteilen``; this file is about nexfolk around it."""

from __future__ import annotations

import base64
import gzip
import json
import sqlite3
import sys
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

sys.path.insert(0, str(Path(__file__).resolve().parent / "bestand"))

from bauen import dump_datei, manifest_datei

from app import main as main_module
from app.config import get_settings
from app.db import SessionLocal, engine
from app.main import app
from app.models import Account
from app.models_folk import AddressBook, BookShare
from app.security import brake
from app.vendor.nexpost import testing as post_testing

from .conftest import TAB, make_account, new_client, sign_in

MANIFEST = json.loads(manifest_datei().read_text(encoding="utf-8"))
FAMILIE = MANIFEST["buecher"]["familie"]
ERIKA = next(geraet for geraet in MANIFEST["geraete"] if geraet["konto"] == "erika-muster")

PF = (
    '<d:propfind xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/">'
    "<d:prop><d:displayname/><cs:getctag/><d:sync-token/><d:current-user-privilege-set/></d:prop></d:propfind>"
)
CARD = "BEGIN:VCARD\r\nVERSION:3.0\r\nN:Phone;Ida;;;\r\nFN:Ida Phone\r\nUID:{uid}\r\nEND:VCARD\r\n"


def _phone(user: str, password: str, base: str = "http://testserver") -> TestClient:
    auth = base64.b64encode(f"{user}:{password}".encode()).decode()
    return TestClient(app, base_url=base, headers={"Authorization": "Basic " + auth})


def _dav(phone: TestClient, method: str, path: str, body: str = "", **headers: str) -> Any:
    return phone.request(method, path, content=body.encode(), headers=headers, follow_redirects=False)


# --- The shares of before ---------------------------------------------------------------------------------------------


@pytest.fixture
def bestand_mit_aendern(monkeypatch) -> dict[str, Any]:
    """The database of 0.1.0 (``tests/bestand``) with one more share as nexfolk stored it before 0.3.0: Kim may change
    the book "Familie" (``write``), Erika keeps reading it. Started like a container after an update."""
    monkeypatch.setattr(main_module, "init_db", getattr(main_module.init_db, "__wrapped__", main_module.init_db))
    engine.dispose()
    ziel = get_settings().database_path
    for rest in ("", "-wal", "-shm"):
        Path(str(ziel) + rest).unlink(missing_ok=True)
    verbindung = sqlite3.connect(str(ziel))
    try:
        verbindung.executescript(gzip.decompress(dump_datei().read_bytes()).decode("utf-8"))
        verbindung.execute("UPDATE auth_sessions SET expires_at = datetime('now', '+30 days')")
        verbindung.execute(
            "INSERT INTO book_shares (book_id, account_id, \"right\", created_at) "
            "SELECT ?, id, 'write', '2026-11-25 08:00:00' FROM accounts WHERE name = 'kim'", (FAMILIE,))
        verbindung.commit()
        vorher = {
            "shares": verbindung.execute(
                "SELECT s.id, a.name, s.\"right\", s.created_at FROM book_shares s JOIN accounts a ON a.id = s.account_id "
                "ORDER BY s.id").fetchall(),
            "revision": verbindung.execute("SELECT revision FROM address_books WHERE id = ?", (FAMILIE,)).fetchone()[0],
            "contacts": verbindung.execute("SELECT COUNT(*) FROM contacts").fetchone()[0],
        }
    finally:
        verbindung.close()
    with TestClient(app, base_url=MANIFEST["oeffentliche_adresse"], headers=TAB):
        pass
    brake.forget()
    return vorher


def test_a_share_to_change_of_before_becomes_edit_and_nothing_else_moves(bestand_mit_aendern: dict[str, Any]) -> None:
    vorher = bestand_mit_aendern
    assert [row[2] for row in vorher["shares"]] == ["read", "write"]
    with SessionLocal() as db:
        nachher = [(row.id, db.get(Account, row.account_id).name, row.right, row.created_at)
                   for row in db.scalars(select(BookShare).order_by(BookShare.id))]
        book = db.get(AddressBook, FAMILIE)
        assert book is not None and book.revision == vorher["revision"], "the phones' sync state stays"
        from app.models_folk import Contact

        assert db.query(Contact).count() == vorher["contacts"]
    assert [(row[0], row[1], row[2]) for row in nachher] == [
        (vorher["shares"][0][0], "erika-muster", "read"), (vorher["shares"][1][0], "kim", "edit")]
    assert all(row[3] is not None for row in nachher), "since when stays"
    # A second start changes nothing more.
    from app.db import _levels_of_teilen

    assert _levels_of_teilen() == 0


def test_the_dialog_and_the_phones_see_the_shares_of_before(bestand_mit_aendern: dict[str, Any]) -> None:
    with SessionLocal() as db:
        jonas = db.scalar(select(Account).where(Account.name == "jonas"))
        kim = db.scalar(select(Account).where(Account.name == "kim"))
        assert jonas is not None and kim is not None
        db.expunge(jonas)
        db.expunge(kim)
    base = MANIFEST["oeffentliche_adresse"]
    with TestClient(app, base_url=base, headers=TAB) as owner:
        sign_in(owner, jonas)
        sharing = owner.get(f"/api/sharing/address_book/{FAMILIE}")
        assert sharing.status_code == 200, sharing.text
        body = sharing.json()
        assert body["levels"] == ["read", "edit"] and body["owner"]["id"] == jonas.id
        assert sorted((row["person"]["name"], row["level"]) for row in body["people"]) == sorted(
            [(kim.shown_name, "edit"), (_shown("erika-muster"), "read")])
        assert "@" not in sharing.text, "no address of anybody"
    # Erika's phone of before still reads the book and may not write it.
    phone = _phone(ERIKA["benutzer"], ERIKA["passwort"], base)
    book = f"/dav/books/{ERIKA['benutzer']}/{FAMILIE}/"
    seen = _dav(phone, "PROPFIND", book, PF, Depth="0")
    assert seen.status_code == 207 and "write-content" not in seen.text
    assert _dav(phone, "PUT", book + "teilen-erika.vcf", CARD.format(uid="teilen-erika-0300")).status_code == 403
    # Kim, who may change it, gets it on a new phone with every right and writes into it.
    with TestClient(app, base_url=base, headers=TAB) as browser:
        sign_in(browser, kim)
        made = browser.post("/api/devices", json={"name": "Pixel"})
        assert made.status_code == 201, made.text
    kims = _phone(made.json()["user"], made.json()["password"], base)
    home = _dav(kims, "PROPFIND", f"/dav/books/{made.json()['user']}/", PF, Depth="1")
    assert FAMILIE in home.text and "write-content" in home.text
    put = _dav(kims, "PUT", f"/dav/books/{made.json()['user']}/{FAMILIE}/teilen-kim.vcf", CARD.format(uid="teilen-kim-0300"))
    assert put.status_code == 201, put.text


def _shown(name: str) -> str:
    with SessionLocal() as db:
        row = db.scalar(select(Account).where(Account.name == name))
        assert row is not None
        return row.shown_name


# --- Sharing now ------------------------------------------------------------------------------------------------------


def _book(client: TestClient, name: str) -> str:
    made = client.post("/api/books", json={"name": name})
    assert made.status_code == 201, made.text
    return made.json()["id"]


def test_a_book_shared_in_the_dialog_reaches_a_phone_once_its_person_chooses_it(client: TestClient,
                                                                                 operator: Account) -> None:
    nora = make_account("nora")
    family = _book(client, "Familie")
    with new_client(nora) as other:
        own = _book(other, "Eigenes")
        everything = other.post("/api/devices", json={"name": "Pixel"}).json()
        chosen = other.post("/api/devices", json={"name": "iPhone", "books": [own]}).json()
        with post_testing.catch_mail() as caught:
            shared = client.put(f"/api/sharing/address_book/{family}/people/{nora.id}", json={"level": "edit"})
            assert shared.status_code == 200, shared.text
        assert [letter.to for letter in caught.letters if letter.kind == "share"] == ["nora@example.com"]
        letter = next(letter for letter in caught.letters if letter.kind == "share")
        assert "Familie" in letter.text and f"/buch/{family}" in letter.text
        # The phone that takes every book has it at once, to change; the one with a choice only once it is chosen.
        all_books = _phone("nora", everything["password"])
        home = _dav(all_books, "PROPFIND", "/dav/books/nora/", PF, Depth="1")
        assert family in home.text and "write-content" in home.text
        assert _dav(all_books, "PUT", f"/dav/books/nora/{family}/a.vcf", CARD.format(uid="a")).status_code == 201
        some = _phone("nora", chosen["password"])
        assert family not in _dav(some, "PROPFIND", "/dav/books/nora/", PF, Depth="1").text
        assert other.patch(f"/api/devices/{chosen['device']['id']}",
                           json={"books": [own, family]}).status_code == 200
        assert family in _dav(some, "PROPFIND", "/dav/books/nora/", PF, Depth="1").text
        # Down to reading: the phones may no longer write, at once.
        lowered = client.put(f"/api/sharing/address_book/{family}/people/{nora.id}", json={"level": "read"})
        assert lowered.status_code == 200
        assert _dav(all_books, "PUT", f"/dav/books/nora/{family}/b.vcf", CARD.format(uid="b")).status_code == 403
        assert "write-content" not in _dav(all_books, "PROPFIND", f"/dav/books/nora/{family}/", PF, Depth="0").text
        # Taken back: gone from every phone.
        assert client.delete(f"/api/sharing/address_book/{family}/people/{nora.id}").status_code == 200
        assert family not in _dav(all_books, "PROPFIND", "/dav/books/nora/", PF, Depth="1").text
        assert family not in _dav(some, "PROPFIND", "/dav/books/nora/", PF, Depth="1").text


def test_labels_favourites_and_gift_ideas_stay_with_each_person(client: TestClient, operator: Account) -> None:
    nora = make_account("nora")
    family = _book(client, "Familie")
    contact = client.post("/api/contacts", json={"book": family, "fields": {"given": "Ruth"}}).json()
    client.patch(f"/api/contacts/{contact['id']}",
                 json={"personal": {"favorite": True, "ideas": [{"text": "Schal", "done": False, "year": None}]}})
    assert client.put(f"/api/sharing/address_book/{family}/people/{nora.id}", json={"level": "edit"}).status_code == 200
    with new_client(nora) as other:
        seen = next(c for c in other.get("/api/folk").json()["contacts"] if c["id"] == contact["id"])
    assert seen["personal"]["favorite"] is False and seen["personal"]["ideas"] == []


def test_a_member_who_has_the_book_leaves_and_its_standard_book_goes_with_it(client: TestClient,
                                                                             operator: Account) -> None:
    nora = make_account("nora")
    family = _book(client, "Familie")
    client.put(f"/api/sharing/address_book/{family}/people/{nora.id}", json={"level": "edit"})
    with new_client(nora) as other:
        assert other.put("/api/folk/default-book", json={"book": family}).status_code == 204
        # Who only has the book sees nobody else in it (the dialog is the owner's).
        refused = other.get(f"/api/sharing/address_book/{family}")
        assert refused.status_code == 403 and refused.json()["detail"]["code"] == "share_not_allowed"
        assert other.delete(f"/api/sharing/address_book/{family}/people/{nora.id}").status_code == 204
        state = other.get("/api/folk").json()
    assert family not in [book["id"] for book in state["books"]]
    assert state["default_book"] != family
    with SessionLocal() as db:
        row = db.get(Account, nora.id)
        assert row is not None and (row.preferences or {}).get("default_book") != family


def test_a_book_read_along_cannot_be_shared(client: TestClient, operator: Account) -> None:
    with SessionLocal() as db:
        book = AddressBook(owner_id=operator.id, name="iCloud", source_kind="icloud")
        db.add(book)
        db.commit()
        book_id = book.id
    nora = make_account("nora")
    refused = client.get(f"/api/sharing/address_book/{book_id}")
    assert refused.status_code == 409 and refused.json()["detail"]["code"] == "share_not_shareable"
    put = client.put(f"/api/sharing/address_book/{book_id}/people/{nora.id}", json={"level": "read"})
    assert put.status_code == 409
    with SessionLocal() as db:
        assert db.query(BookShare).count() == 0


def test_no_guest_link_for_contacts(client: TestClient, operator: Account) -> None:
    family = _book(client, "Familie")
    body = client.get(f"/api/sharing/address_book/{family}").json()
    assert body["guest"]["offered"] is False and body["guest"]["link"] is None
    refused = client.put(f"/api/sharing/address_book/{family}/guest-link", json={"expires_on": None})
    assert refused.status_code == 409 and refused.json()["detail"]["code"] == "share_guest_not_offered"


# --- The mail of a share (teilen 0.1.3, decision 8) ------------------------------------------------------------------


def test_the_mail_of_a_share_is_on_until_the_person_switches_it_off_on_notifications(client: TestClient,
                                                                                     operator: Account) -> None:
    nora = make_account("nora")
    family = _book(client, "Familie")
    work = _book(client, "Arbeit")
    with new_client(nora) as other:
        # Nothing chosen yet: on, and nothing written for it.
        assert other.get("/api/folk/reminders").json()["share_mail"] is True
        # The birthdays saved on the same page leave the choice alone, and the other way round.
        assert other.put("/api/folk/reminders", json={"day": False}).status_code == 200
        off = other.put("/api/folk/share-mail", json={"on": False})
        assert off.status_code == 200, off.text
        assert off.json()["share_mail"] is False and off.json()["reminders"]["day"] is False
        assert other.put("/api/folk/reminders", json={"day": True}).json()["share_mail"] is False
        assert other.put("/api/folk/share-mail", json={"on": "maybe"}).status_code == 422
    with SessionLocal() as db:
        row = db.get(Account, nora.id)
        assert row is not None and row.preferences["share_mail"] is False and row.preferences["reminders"]["day"]
    with post_testing.catch_mail() as caught:
        assert client.put(f"/api/sharing/address_book/{family}/people/{nora.id}",
                          json={"level": "read"}).status_code == 200
    assert [letter for letter in caught.letters if letter.kind == "share"] == []
    with new_client(nora) as other:
        assert family in [book["id"] for book in other.get("/api/folk").json()["books"]]
        assert other.put("/api/folk/share-mail", json={"on": True}).json()["share_mail"] is True
    with post_testing.catch_mail() as caught:
        client.put(f"/api/sharing/address_book/{work}/people/{nora.id}", json={"level": "read"})
    assert [letter.to for letter in caught.letters if letter.kind == "share"] == ["nora@example.com"]


def test_the_mail_of_a_share_needs_a_session(client: TestClient, operator: Account) -> None:
    with new_client() as stranger:
        assert stranger.put("/api/folk/share-mail", json={"on": False}).status_code == 401


# --- The ways of before -----------------------------------------------------------------------------------------------


def test_the_route_of_before_takes_write_and_shares_through_the_module(client: TestClient, operator: Account) -> None:
    nora = make_account("nora")
    family = _book(client, "Familie")
    with post_testing.catch_mail() as caught:
        assert client.put(f"/api/books/{family}/shares/{nora.id}", json={"right": "write"}).status_code == 204
    assert [letter.to for letter in caught.letters if letter.kind == "share"] == ["nora@example.com"]
    with SessionLocal() as db:
        assert [row.right for row in db.scalars(select(BookShare))] == ["edit"]
    assert client.put(f"/api/books/{family}/shares/{nora.id}", json={"right": "edit"}).status_code == 204
    assert client.put(f"/api/books/{family}/shares/{operator.id}", json={"right": "read"}).status_code == 422
    # A person leaves on the old way too.
    with new_client(nora) as other:
        assert other.delete(f"/api/books/{family}/shares/{nora.id}").status_code == 204
        assert other.get("/api/folk").json()["books"] == []


def test_programs_read_the_right_of_before_and_the_level_of_now(client: TestClient, operator: Account) -> None:
    nora = make_account("nora")
    family = _book(client, "Familie")
    client.put(f"/api/sharing/address_book/{family}/people/{nora.id}", json={"level": "edit"})
    with new_client(nora) as other:
        secret = other.post("/api/connections/keys", json={"kind": "api", "name": "Script", "right": "read"}).json()[
            "secret"]
        books = client.get("/api/v1/address-books", headers={"Authorization": f"Bearer {secret}"}).json()
        own = _book(other, "Eigenes")
        books = client.get("/api/v1/address-books", headers={"Authorization": f"Bearer {secret}"}).json()
    found = {book["id"]: book for book in books["address_books"]}
    assert (found[family]["right"], found[family]["level"]) == ("write", "edit")
    assert (found[own]["right"], found[own]["level"]) == ("own", "owner")
