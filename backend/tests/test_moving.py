"""After a move: "Neue holen" fetches what is new at the source and only adds to what nexfolk has; "Zurück nach
iCloud" sends back what the source lacks, a list per book, and deletes nothing. The password is never kept."""

from __future__ import annotations

import httpx
from fastapi.testclient import TestClient

from app.db import SessionLocal, engine
from app.models import Account
from app.models_folk import MoveOrigin
from app.services import sources

from .conftest import make_account, new_client
from .test_readalong import BOOK, FakeSource, card

SECRET = "geheim-Passwort-4711"
REMOTE = "https://dav.example.com" + BOOK


def _source(monkeypatch) -> FakeSource:
    source = FakeSource()

    def make(user: str, password: str) -> httpx.Client:
        made = httpx.Client(
            auth=httpx.BasicAuth(user, password),
            transport=httpx.MockTransport(source.handler),
            base_url="https://dav.example.com",
        )
        made.nexfolk_login = (user, password)  # type: ignore[attr-defined]
        return made

    monkeypatch.setattr(sources, "_client", make)
    return source


def _move(client: TestClient, source: FakeSource) -> str:
    source.put("ruth.vcf", card("ruth", "Ruth", "eins"))
    source.put("ben.vcf", card("ben", "Ben"))
    login = {"kind": "carddav", "url": "https://dav.example.com/", "user": "u@example.org", "password": SECRET}
    moved = client.post("/api/sources/move", json={**login, "books": [REMOTE]})
    assert moved.status_code == 200, moved.text
    return moved.json()["books"][0]["book"]


def _contacts(client: TestClient) -> dict[str, dict]:
    return {c["fields"]["given"]: c for c in client.get("/api/folk").json()["contacts"]}


def _ruth_with_more() -> str:
    return (
        "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:ruth\r\nN:;Ruth;;;\r\nFN:Ruth\r\nNOTE:zwei\r\n"
        "TEL;TYPE=CELL:0151 2345\r\nEMAIL;TYPE=HOME:ruth@example.org\r\nEND:VCARD\r\n"
    )


def test_fetching_what_is_new_adds_and_never_overwrites(client: TestClient, operator: Account, monkeypatch) -> None:
    source = _source(monkeypatch)
    book = _move(client, source)
    state = client.get("/api/folk").json()
    moved = state["books"][0]["moved"]
    assert (moved["kind"], moved["user"], moved["pulled_at"]) == ("carddav", "u@example.org", None)
    # The password is not kept anywhere: not in the answer, not in the database.
    assert SECRET not in str(state)
    with open(engine.url.database, "rb") as database:
        assert SECRET.encode() not in database.read()

    # Since the move: two new at the source, Ruth got a number and an address there (and another note), Ben was
    # deleted in nexfolk and changed at the source.
    contacts = _contacts(client)
    assert client.post("/api/contacts/delete", json={"ids": [contacts["Ben"]["id"]]}).status_code == 200
    source.put("ruth.vcf", _ruth_with_more())
    source.put("ben.vcf", card("ben", "Ben", "neu"))
    source.put("carla.vcf", card("carla", "Carla"))
    source.put("dora.vcf", card("dora", "Dora"))
    other = client.post("/api/books", json={"name": "Arbeit", "color": "#4a6491"}).json()["id"]

    found = client.post(f"/api/sources/{book}/news", json={"password": SECRET})
    assert found.status_code == 200, found.text
    found = found.json()
    assert sorted(n["name"] for n in found["new"]) == ["Carla", "Dora"]
    assert [(s["name"], sorted(s["adds"])) for s in found["supplement"]] == [("Ruth", ["emails", "phones"])]

    pulled = client.post(
        f"/api/sources/{book}/pull",
        json={"password": SECRET, "take": {"carla": other, "dora": ""}, "supplement": ["ruth"]},
    )
    assert pulled.json() == {"created": 1, "supplemented": 1, "skipped": 1}, pulled.text
    contacts = _contacts(client)
    assert contacts["Carla"]["book"] == other
    ruth = contacts["Ruth"]["fields"]
    assert ruth["note"] == "eins", "what nexfolk has stays"
    assert [p["value"] for p in ruth["phones"]] == ["0151 2345"]
    assert [e["value"] for e in ruth["emails"]] == ["ruth@example.org"]
    assert "Ben" not in contacts, "a contact deleted in nexfolk stays deleted"
    books = {b["id"]: b for b in client.get("/api/folk").json()["books"]}
    assert books[book]["moved"]["pulled_at"] and books[other]["moved"] is None

    # Asked again: Dora ("nicht holen") is not offered again, nothing is left to add.
    again = client.post(f"/api/sources/{book}/news", json={"password": SECRET}).json()
    assert again == {"new": [], "supplement": []}


def test_only_the_owner_of_a_moved_book_fetches(client: TestClient, operator: Account, monkeypatch) -> None:
    source = _source(monkeypatch)
    book = _move(client, source)
    plain = client.post("/api/books", json={"name": "Eigen", "color": "#4a6491"}).json()["id"]
    refused = client.post(f"/api/sources/{plain}/news", json={"password": SECRET})
    assert refused.status_code == 404 and refused.json()["detail"]["code"] == "not_moved"
    nora = make_account("nora")
    assert client.put(f"/api/books/{book}/shares/{nora.id}", json={"right": "write"}).status_code == 204
    with new_client(nora) as other:
        shared = other.get("/api/folk").json()["books"][0]
        assert shared["moved"] is None, "the name of the owner's account at the source is the owner's business"
        assert other.post(f"/api/sources/{book}/news", json={"password": SECRET}).status_code == 403
    source.cards.clear()
    wrong = client.post(f"/api/sources/{book}/pull", json={"password": SECRET, "take": {"x": "not-a-book"}})
    assert wrong.status_code == 404


def test_back_to_icloud_sends_what_is_missing_and_a_list_per_book(
    client: TestClient, operator: Account, monkeypatch
) -> None:
    source = _source(monkeypatch)
    book = _move(client, source)
    assert client.post("/api/contacts", json={"book": book, "fields": {"given": "Eve"}}).status_code == 201
    source.cards.clear()
    source.put("ruth.vcf", card("ruth", "Ruth", "an der Quelle"))
    login = {"kind": "icloud", "user": "u@example.org", "password": SECRET, "href": REMOTE, "books": [book]}
    monkeypatch.setattr(sources, "ICLOUD", "https://dav.example.com/")

    counted = client.post("/api/sources/back", json={**login, "dry_run": True})
    assert counted.status_code == 200, counted.text
    assert counted.json() == {"sent": 2, "there": 1, "lists": ["card"]}
    assert list(source.cards) == [BOOK + "ruth.vcf"], "counting writes nothing"

    sent = client.post("/api/sources/back", json=login).json()
    assert sent == {"sent": 2, "there": 1, "lists": ["card"]}
    texts = list(source.cards.values())
    assert sum("FN:Eve" in t for t in texts) == 1 and sum("FN:Ben" in t for t in texts) == 1
    assert source.cards[BOOK + "ruth.vcf"] == card("ruth", "Ruth", "an der Quelle"), "nothing there is overwritten"
    groups = [t for t in texts if "X-ADDRESSBOOKSERVER-KIND:group" in t]
    assert len(groups) == 1 and "FN:card" in groups[0]
    assert groups[0].count("X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:") == 3

    # Once more: nothing doubled, the list stays one.
    again = client.post("/api/sources/back", json=login).json()
    assert again == {"sent": 0, "there": 3, "lists": ["card"]}
    assert len(source.cards) == 4
    with SessionLocal() as db:
        assert db.get(MoveOrigin, book).returned_at is not None


def test_back_to_another_server_names_the_book_as_a_category(
    client: TestClient, operator: Account, monkeypatch
) -> None:
    source = _source(monkeypatch)
    book = _move(client, source)
    source.cards.clear()
    login = {
        "kind": "carddav",
        "url": "https://dav.example.com/",
        "user": "u",
        "password": SECRET,
        "href": REMOTE,
        "books": [book],
    }
    assert client.post("/api/sources/back", json=login).json() == {"sent": 2, "there": 0, "lists": []}
    assert all("CATEGORIES:card" in text for text in source.cards.values())
    assert not any("X-ADDRESSBOOKSERVER-KIND" in text for text in source.cards.values())
    with new_client(make_account("otto")) as stranger:
        assert stranger.post("/api/sources/back", json=login).status_code in (403, 404)
