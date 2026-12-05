"""After a move: "Neue holen" fetches what changed at the source since nexfolk last saw it and keeps what was changed
in nexfolk; "Zurück nach iCloud" sends back what the source lacks, a list per book, and deletes nothing. The password
is kept encrypted, so that neither asks again."""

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
    # The password is kept, but only encrypted: not in the answer, not readable in the database.
    assert moved["password_kept"] is True
    assert SECRET not in str(state)
    with open(engine.url.database, "rb") as database:
        assert SECRET.encode() not in database.read()

    # Since the move: two new at the source, Ruth got a number, an address and another note there, Ben was deleted
    # in nexfolk and changed at the source.
    contacts = _contacts(client)
    assert client.post("/api/contacts/delete", json={"ids": [contacts["Ben"]["id"]]}).status_code == 200
    source.put("ruth.vcf", _ruth_with_more())
    source.put("ben.vcf", card("ben", "Ben", "neu"))
    source.put("carla.vcf", card("carla", "Carla"))
    source.put("dora.vcf", card("dora", "Dora"))
    other = client.post("/api/books", json={"name": "Arbeit", "color": "#4a6491"}).json()["id"]

    # No password: the one of the move is taken.
    found = client.post(f"/api/sources/{book}/news", json={})
    assert found.status_code == 200, found.text
    found = found.json()
    assert sorted(n["name"] for n in found["new"]) == ["Carla", "Dora"]
    assert [(s["name"], sorted(s["adds"])) for s in found["supplement"]] == [("Ruth", ["emails", "note", "phones"])]

    pulled = client.post(
        f"/api/sources/{book}/pull",
        json={"take": {"carla": other, "dora": ""}, "supplement": ["ruth"]},
    )
    assert pulled.json() == {"created": 1, "supplemented": 1, "skipped": 1}, pulled.text
    contacts = _contacts(client)
    assert contacts["Carla"]["book"] == other
    ruth = contacts["Ruth"]["fields"]
    assert ruth["note"] == "zwei", "changed at the source, left as it was in nexfolk"
    assert [p["value"] for p in ruth["phones"]] == ["0151 2345"]
    assert [e["value"] for e in ruth["emails"]] == ["ruth@example.org"]
    assert "Ben" not in contacts, "a contact deleted in nexfolk stays deleted"
    books = {b["id"]: b for b in client.get("/api/folk").json()["books"]}
    assert books[book]["moved"]["pulled_at"] and books[other]["moved"] is None

    # Asked again: Dora ("nicht holen") is not offered again, nothing is left to add.
    again = client.post(f"/api/sources/{book}/news", json={"password": SECRET}).json()
    assert again == {"new": [], "supplement": []}


def test_what_was_changed_in_nexfolk_is_not_news_and_stays(client: TestClient, operator: Account, monkeypatch) -> None:
    """Befund 3: a company changed in nexfolk after the move was offered as a change at iCloud, and taking it brought
    the old one back. Only what changed at the source counts; what the owner changed stays."""
    source = _source(monkeypatch)
    book = _move(client, source)
    ruth = _contacts(client)["Ruth"]
    fields = {**ruth["fields"], "org": "Neue Firma", "note": "meins", "phones": []}
    assert client.patch(f"/api/contacts/{ruth['id']}", json={"fields": fields}).status_code == 200

    # Nothing changed at the source: nothing to fetch, though nexfolk differs from it.
    assert client.post(f"/api/sources/{book}/news", json={}).json() == {"new": [], "supplement": []}

    # The source changes the note and adds a number: only the number is offered, the note in nexfolk stays.
    source.put(
        "ruth.vcf",
        "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:ruth\r\nN:;Ruth;;;\r\nFN:Ruth\r\nORG:Alte Firma\r\nNOTE:zwei\r\n"
        "TEL;TYPE=CELL:0151 2345\r\nEND:VCARD\r\n",
    )
    found = client.post(f"/api/sources/{book}/news", json={}).json()
    assert [(s["name"], sorted(s["adds"])) for s in found["supplement"]] == [("Ruth", ["phones"])]
    assert client.post(f"/api/sources/{book}/pull", json={"supplement": ["ruth"]}).status_code == 200
    ruth = _contacts(client)["Ruth"]["fields"]
    assert (ruth["org"], ruth["note"]) == ("Neue Firma", "meins")
    assert [p["value"] for p in ruth["phones"]] == ["0151 2345"]

    # A change not taken (unticked) is not offered again.
    source.put("ruth.vcf", source.cards[BOOK + "ruth.vcf"].replace("0151 2345", "0151 2345\r\nEMAIL:r@example.org"))
    assert client.post(f"/api/sources/{book}/news", json={}).json()["supplement"]
    assert client.post(f"/api/sources/{book}/pull", json={"supplement": []}).status_code == 200
    assert client.post(f"/api/sources/{book}/news", json={}).json() == {"new": [], "supplement": []}


def test_a_book_moved_before_the_state_was_kept_offers_only_later_changes(
    client: TestClient, operator: Account, monkeypatch
) -> None:
    source = _source(monkeypatch)
    book = _move(client, source)
    with SessionLocal() as db:
        origin = db.get(MoveOrigin, book)
        origin.seen, origin.password_enc = None, ""
        db.commit()
    ruth = _contacts(client)["Ruth"]
    assert client.patch(f"/api/contacts/{ruth['id']}", json={"fields": {**ruth["fields"], "note": ""}}).status_code == 200

    # No password kept (moved before it was): asked for.
    asked = client.post(f"/api/sources/{book}/news", json={})
    assert asked.status_code == 422 and asked.json()["detail"]["code"] == "source_password_needed"
    # The first look notes the source as it is: the note emptied in nexfolk does not come back.
    assert client.post(f"/api/sources/{book}/news", json={"password": SECRET}).json() == {"new": [], "supplement": []}
    books = {b["id"]: b for b in client.get("/api/folk").json()["books"]}
    assert books[book]["moved"]["password_kept"] is True, "the password given is kept from now on"
    source.put("ruth.vcf", card("ruth", "Ruth", "drei"))
    found = client.post(f"/api/sources/{book}/news", json={}).json()
    assert [(s["name"], s["adds"]) for s in found["supplement"]] == [("Ruth", ["note"])]


def test_a_password_the_source_refuses_is_asked_again(client: TestClient, operator: Account, monkeypatch) -> None:
    source = _source(monkeypatch)
    book = _move(client, source)

    def refusing(user: str, password: str) -> httpx.Client:
        # Apple took the old app-specific password back.
        handler = (lambda request: httpx.Response(401)) if password == SECRET else source.handler
        made = httpx.Client(transport=httpx.MockTransport(handler), base_url="https://dav.example.com")
        made.nexfolk_login = (user, password)  # type: ignore[attr-defined]
        return made

    monkeypatch.setattr(sources, "_client", refusing)
    refused = client.post(f"/api/sources/{book}/news", json={})
    assert refused.status_code == 422 and refused.json()["detail"]["code"] == "source_refused"
    # A new app-specific password: taken and kept in place of the old one.
    assert client.post(f"/api/sources/{book}/news", json={"password": "neu-4712"}).status_code == 200
    assert client.post(f"/api/sources/{book}/news", json={}).status_code == 200
    with open(engine.url.database, "rb") as database:
        assert b"neu-4712" not in database.read()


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
    # No password: the one kept since the move (same account, same address) is taken.
    login = {"kind": "icloud", "user": "u@example.org", "href": REMOTE, "books": [book]}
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
