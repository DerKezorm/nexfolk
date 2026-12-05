"""Reading along: a book in step with its source, both ways, the source winning a conflict."""

from __future__ import annotations

import hashlib
from urllib.parse import unquote

import httpx
from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.models import Account
from app.models_folk import SourceLink
from app.services import readalong, sources

BOOK = "/dav/home/card/"


class FakeSource:
    """A CardDAV server that keeps what is written to it."""

    def __init__(self) -> None:
        self.cards: dict[str, str] = {}
        self.ctag = 1

    def put(self, name: str, text: str) -> None:
        self.cards[BOOK + name] = text
        self.ctag += 1

    def etag(self, path: str) -> str:
        return '"' + hashlib.sha1(self.cards[path].encode()).hexdigest()[:12] + '"'

    def handler(self, request: httpx.Request) -> httpx.Response:
        path, method = unquote(request.url.path), request.method
        ms = '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav" xmlns:cs="http://calendarserver.org/ns/">{}</d:multistatus>'
        if method == "PROPFIND" and path == "/":
            return httpx.Response(
                207,
                text=ms.format(
                    "<d:response><d:href>/</d:href><d:propstat><d:prop><card:addressbook-home-set><d:href>/dav/home/</d:href></card:addressbook-home-set></d:prop></d:propstat></d:response>"
                ),
            )
        if method == "PROPFIND" and path == "/dav/home/":
            return httpx.Response(
                207,
                text=ms.format(
                    f"<d:response><d:href>{BOOK}</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><card:addressbook/></d:resourcetype><d:displayname>card</d:displayname></d:prop></d:propstat></d:response>"
                ),
            )
        if method == "PROPFIND" and path == BOOK:
            if request.headers.get("depth") == "0":
                return httpx.Response(
                    207,
                    text=ms.format(
                        f"<d:response><d:href>{BOOK}</d:href><d:propstat><d:prop><cs:getctag>{self.ctag}</cs:getctag></d:prop></d:propstat></d:response>"
                    ),
                )
            inner = "".join(
                f"<d:response><d:href>{p}</d:href><d:propstat><d:prop><d:getetag>{self.etag(p)}</d:getetag></d:prop></d:propstat></d:response>"
                for p in self.cards
            )
            return httpx.Response(207, text=ms.format(inner))
        if method == "REPORT" and path == BOOK:
            body = request.content.decode()
            inner = "".join(
                f"<d:response><d:href>{p}</d:href><d:propstat><d:prop><d:getetag>{self.etag(p)}</d:getetag><card:address-data>{t}</card:address-data></d:prop></d:propstat></d:response>"
                for p, t in self.cards.items()
                if f"<d:href>{p}</d:href>" in body
            )
            return httpx.Response(207, text=ms.format(inner))
        if method == "PUT" and path.startswith(BOOK):
            exists = path in self.cards
            if request.headers.get("if-none-match") == "*" and exists:
                return httpx.Response(412)
            if request.headers.get("if-match") and (not exists or request.headers["if-match"] != self.etag(path)):
                return httpx.Response(412)
            self.cards[path] = request.content.decode()
            self.ctag += 1
            return httpx.Response(204 if exists else 201, headers={"ETag": self.etag(path)})
        if method == "DELETE" and path in self.cards:
            if request.headers.get("if-match") and request.headers["if-match"] != self.etag(path):
                return httpx.Response(412)
            del self.cards[path]
            self.ctag += 1
            return httpx.Response(204)
        return httpx.Response(404)


def card(uid: str, given: str, note: str = "") -> str:
    return (
        f"BEGIN:VCARD\r\nVERSION:3.0\r\nUID:{uid}\r\nN:;{given};;;\r\nFN:{given}\r\n"
        + (f"NOTE:{note}\r\n" if note else "")
        + "END:VCARD\r\n"
    )


def _connect(client: TestClient, monkeypatch, write: bool = True) -> tuple[FakeSource, str]:
    source = FakeSource()
    source.put("ruth.vcf", card("ruth", "Ruth", "eins"))
    source.put("ben.vcf", card("ben", "Ben"))

    def make(user: str, password: str) -> httpx.Client:
        made = httpx.Client(
            auth=httpx.BasicAuth(user, password),
            transport=httpx.MockTransport(source.handler),
            base_url="https://dav.example.com",
        )
        made.nexfolk_login = (user, password)  # type: ignore[attr-defined]
        return made

    monkeypatch.setattr(sources, "_client", make)
    answer = client.post(
        "/api/sources/read-along",
        json={
            "kind": "carddav",
            "url": "https://dav.example.com/",
            "user": "u",
            "password": "p",
            "books": ["https://dav.example.com/dav/home/card/"],
            "write": write,
        },
    )
    assert answer.status_code == 200, answer.text
    return source, answer.json()["books"][0]["book"]


def _contacts(client: TestClient) -> dict[str, dict]:
    return {c["fields"]["given"]: c for c in client.get("/api/folk").json()["contacts"]}


def _sync(client: TestClient, book: str) -> dict:
    return client.post(f"/api/sources/{book}/sync").json()


def test_a_book_read_along_both_ways(client: TestClient, operator: Account, monkeypatch) -> None:
    source, book = _connect(client, monkeypatch)
    state = client.get("/api/folk").json()
    assert state["books"][0]["source"]["kind"] == "carddav" and state["books"][0]["source"]["write"] is True
    assert set(_contacts(client)) == {"Ruth", "Ben"}
    # Changed at the source: nexfolk takes it.
    source.put("ruth.vcf", card("ruth", "Ruth", "zwei"))
    assert _sync(client, book)["pulled"] == 1
    assert _contacts(client)["Ruth"]["fields"]["note"] == "zwei"
    # Changed, added, deleted in nexfolk: it goes back.
    ruth = _contacts(client)["Ruth"]
    client.patch(f"/api/contacts/{ruth['id']}", json={"fields": {**ruth["fields"], "note": "aus nexfolk"}})
    client.post("/api/contacts", json={"book": book, "fields": {"given": "Ida"}})
    client.post("/api/contacts/delete", json={"ids": [_contacts(client)["Ben"]["id"]]})
    assert _sync(client, book)["pushed"] == 3
    assert "NOTE:aus nexfolk" in source.cards[BOOK + "ruth.vcf"]
    assert BOOK + "ben.vcf" not in source.cards
    assert any("FN:Ida" in text for text in source.cards.values())
    # Nothing new: a sync changes nothing.
    quiet = _sync(client, book)
    assert (quiet["pushed"], quiet["pulled"], quiet["gone"], quiet["error"]) == (0, 0, 0, "")
    # Deleted at the source: into the trash in nexfolk.
    del source.cards[BOOK + "ruth.vcf"]
    source.ctag += 1
    assert _sync(client, book)["gone"] == 1
    assert "Ruth" not in _contacts(client)


def test_a_birthday_without_its_year_goes_back_to_icloud_as_apple_wrote_it(
    client: TestClient, operator: Account, monkeypatch
) -> None:
    """iCloud's ``BDAY;X-APPLE-OMIT-YEAR=1604:1604-02-08`` is a birthday without its year in nexfolk, and a change
    written back leaves the line as Apple wrote it."""
    source, book = _connect(client, monkeypatch)
    apple = "BDAY;X-APPLE-OMIT-YEAR=1604:1604-02-08\r\n"
    source.put("ruth.vcf", card("ruth", "Ruth", "eins").replace("END:VCARD", apple.strip() + "\r\nEND:VCARD"))
    assert _sync(client, book)["pulled"] == 1
    ruth = _contacts(client)["Ruth"]
    assert ruth["fields"]["birthday"] == "--02-08"
    client.patch(f"/api/contacts/{ruth['id']}", json={"fields": {**ruth["fields"], "note": "aus nexfolk"}})
    assert _sync(client, book)["pushed"] == 1
    back = source.cards[BOOK + "ruth.vcf"]
    assert apple in back and back.count("BDAY") == 1 and "NOTE:aus nexfolk" in back
    # The birthday itself changed in nexfolk, still without its year: Apple's form, too.
    ruth = _contacts(client)["Ruth"]
    client.patch(f"/api/contacts/{ruth['id']}", json={"fields": {**ruth["fields"], "birthday": "--02-09"}})
    assert _sync(client, book)["pushed"] == 1
    assert "BDAY;X-APPLE-OMIT-YEAR=1604:1604-02-09\r\n" in source.cards[BOOK + "ruth.vcf"]
    assert _contacts(client)["Ruth"]["fields"]["birthday"] == "--02-09"


def test_the_source_wins_a_conflict(client: TestClient, operator: Account, monkeypatch) -> None:
    source, book = _connect(client, monkeypatch)
    ruth = _contacts(client)["Ruth"]
    client.patch(f"/api/contacts/{ruth['id']}", json={"fields": {**ruth["fields"], "note": "nexfolk"}})
    source.put("ruth.vcf", card("ruth", "Ruth", "Quelle"))
    _sync(client, book)
    assert _contacts(client)["Ruth"]["fields"]["note"] == "Quelle"
    assert "NOTE:Quelle" in source.cards[BOOK + "ruth.vcf"]


def test_without_writing_back_the_book_is_read_only(client: TestClient, operator: Account, monkeypatch) -> None:
    _, book = _connect(client, monkeypatch, write=False)
    ruth = _contacts(client)["Ruth"]
    refused = client.patch(f"/api/contacts/{ruth['id']}", json={"fields": {**ruth["fields"], "note": "x"}})
    assert refused.status_code == 403
    assert client.post("/api/contacts", json={"book": book, "fields": {"given": "Ida"}}).status_code == 403
    # Own things stay allowed: a favourite of one's own.
    assert client.patch(f"/api/contacts/{ruth['id']}", json={"personal": {"favorite": True}}).status_code == 200
    assert client.patch(f"/api/sources/{book}", json={"write": True}).status_code == 204
    assert (
        client.patch(f"/api/contacts/{ruth['id']}", json={"fields": {**ruth["fields"], "note": "x"}}).status_code == 200
    )


def test_a_book_read_along_never_goes_to_phones(client: TestClient, operator: Account, monkeypatch) -> None:
    _connect(client, monkeypatch)
    own = client.post("/api/books", json={"name": "Privat"}).json()["id"]
    books = [b["id"] for b in client.get("/api/devices").json()["books"]]
    assert books == [own]
    with SessionLocal() as db:
        link = db.query(SourceLink).one()
        assert link.password_enc and "p" != link.password_enc
        assert readalong.sync(db, link)["pulled"] == 0


def test_a_book_read_along_handed_on_becomes_the_heirs_own(client: TestClient, operator: Account, monkeypatch) -> None:
    """The owner of a book read along and shared for changing goes for good: the heir gets the book as nexfolk's own,
    on the phones too, and nothing of the old owner's login stays."""
    from sqlalchemy import select

    from app.models_folk import AddressBook, Contact, SourceLink
    from app.services import content, folk

    from .conftest import make_account

    _, book = _connect(client, monkeypatch)
    nora = make_account("nora")
    # Since 0.3.0 a book read along cannot be shared any more (teilen: ``share_not_shareable``, as the page always
    # said); a share from before stays, and the heir rule still holds for it.
    assert client.put(f"/api/books/{book}/shares/{nora.id}", json={"right": "edit"}).status_code == 409
    with SessionLocal() as db:
        folk.grant(db, book, nora.id, "edit")
        db.commit()
    with SessionLocal() as db:
        content.account_purged(db, operator.id)
    with SessionLocal() as db:
        row = db.get(AddressBook, book)
        assert row.owner_id == nora.id
        assert (row.source_kind, row.source_write) == ("", True)
        assert db.scalar(select(SourceLink).where(SourceLink.book_id == book)) is None
        assert all(c.remote_href == "" for c in db.scalars(select(Contact).where(Contact.book_id == book)))
        heir = db.get(Account, nora.id)
        assert book in [b.id for b, _ in folk.books_for_device(db, heir, None)]
