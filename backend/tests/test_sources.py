"""Contacts from elsewhere: a vCard file in and out, and a move from a CardDAV server like iCloud."""

from __future__ import annotations

import httpx
from fastapi.testclient import TestClient

from app.models import Account
from app.services import sources

CARDS = (
    "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:ruth-1\r\nN:Hollis;Ruth;;;\r\nFN:Ruth Hollis\r\nTEL;TYPE=CELL:0151 1\r\n"
    "X-SOCIALPROFILE;type=twitter:x\r\nEND:VCARD\r\n"
    "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:ben-1\r\nN:Maier;Ben;;;\r\nFN:Ben Maier\r\nEND:VCARD\r\n"
    "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:group-1\r\nX-ADDRESSBOOKSERVER-KIND:group\r\nN:Weihnachtskarten\r\n"
    "FN:Weihnachtskarten\r\nX-ADDRESSBOOKSERVER-MEMBER:urn:uuid:ruth-1\r\nEND:VCARD\r\n"
    "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:empty-1\r\nN:;;;;\r\nFN:\r\nEND:VCARD\r\n"
)


def test_a_vcard_file_into_a_new_book_with_its_groups_as_labels(client: TestClient, operator: Account) -> None:
    answer = client.post("/api/import/vcard?name=Alt", content=CARDS.encode(), headers={"Content-Type": "text/vcard"})
    assert answer.status_code == 200, answer.text
    result = answer.json()
    assert (result["created"], result["updated"], result["skipped"], result["labels"]) == (
        2,
        0,
        1,
        ["Weihnachtskarten"],
    )
    state = client.get("/api/folk").json()
    assert state["books"][0]["origin"].startswith("Aus einer vCard-Datei geladen am ")
    label = state["labels"][0]["id"]
    ruth = next(c for c in state["contacts"] if c["fields"]["given"] == "Ruth")
    assert ruth["personal"]["labels"] == [label] and ruth["from_device"] == ""
    # The same file again: the cards are updated, not doubled.
    again = client.post(f"/api/import/vcard?book={result['book']}", content=CARDS.encode()).json()
    assert (again["created"], again["updated"]) == (0, 2)
    assert len(client.get("/api/folk").json()["contacts"]) == 2
    # Out again as one file, with the writer's own lines kept.
    exported = client.get(f"/api/export.vcf?book={result['book']}")
    assert exported.headers["content-disposition"] == 'attachment; filename="Alt.vcf"'
    assert exported.text.count("BEGIN:VCARD") == 2 and "X-SOCIALPROFILE;type=twitter:x" in exported.text


def test_a_file_without_cards_is_refused(client: TestClient, operator: Account) -> None:
    answer = client.post("/api/import/vcard?name=Leer", content=b"nothing here")
    assert answer.status_code == 422 and answer.json()["detail"]["code"] == "vcard_empty"


def _icloud(digest_only: bool = False):
    """A CardDAV server like iCloud: principal, home, one book "card" with two cards and a group."""
    multistatus = '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">{}</d:multistatus>'

    def handler(request: httpx.Request) -> httpx.Response:
        auth = request.headers.get("authorization", "")
        if digest_only and not auth.startswith("Digest"):
            return httpx.Response(401, headers={"WWW-Authenticate": 'Digest realm="x", nonce="n", qop="auth"'})
        if not auth:
            return httpx.Response(401, headers={"WWW-Authenticate": 'Basic realm="x"'})
        path, body = request.url.path, request.content.decode()
        if request.method == "PROPFIND" and path == "/":
            inner = "<d:response><d:href>/</d:href><d:propstat><d:prop><d:current-user-principal><d:href>/123/principal/</d:href></d:current-user-principal></d:prop></d:propstat></d:response>"
            return httpx.Response(207, text=multistatus.format(inner))
        if request.method == "PROPFIND" and path == "/123/principal/":
            inner = "<d:response><d:href>/123/principal/</d:href><d:propstat><d:prop><card:addressbook-home-set><d:href>/123/carddavhome/</d:href></card:addressbook-home-set></d:prop></d:propstat></d:response>"
            return httpx.Response(207, text=multistatus.format(inner))
        if request.method == "PROPFIND" and path == "/123/carddavhome/":
            inner = (
                "<d:response><d:href>/123/carddavhome/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>"
                "<d:response><d:href>/123/carddavhome/card/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><card:addressbook/></d:resourcetype><d:displayname>card</d:displayname></d:prop></d:propstat></d:response>"
            )
            return httpx.Response(207, text=multistatus.format(inner))
        if request.method == "PROPFIND" and path == "/123/carddavhome/card/":
            inner = "".join(
                f'<d:response><d:href>/123/carddavhome/card/{n}.vcf</d:href><d:propstat><d:prop><d:getetag>"1"</d:getetag></d:prop></d:propstat></d:response>'
                for n in ("ruth-1", "ben-1", "group-1")
            )
            return httpx.Response(207, text=multistatus.format(inner))
        if request.method == "REPORT" and path == "/123/carddavhome/card/" and "addressbook-multiget" in body:
            cards = sources.split_cards(CARDS)[:3]
            inner = "".join(
                f"<d:response><d:href>/123/carddavhome/card/{i}.vcf</d:href><d:propstat><d:prop><card:address-data>{c}</card:address-data></d:prop></d:propstat></d:response>"
                for i, c in enumerate(cards)
            )
            return httpx.Response(207, text=multistatus.format(inner))
        return httpx.Response(404)

    return handler


def _patch(monkeypatch, handler) -> None:
    def client(user: str, password: str) -> httpx.Client:
        made = httpx.Client(
            auth=httpx.BasicAuth(user, password),
            transport=httpx.MockTransport(handler),
            base_url="https://contacts.icloud.com",
        )
        made.nexfolk_login = (user, password)  # type: ignore[attr-defined]
        return made

    monkeypatch.setattr(sources, "_client", client)


def test_a_move_from_icloud(client: TestClient, operator: Account, monkeypatch) -> None:
    _patch(monkeypatch, _icloud())
    login = {"kind": "icloud", "user": "ruth@example.org", "password": "abcd-efgh"}
    found = client.post("/api/sources/books", json=login).json()["books"]
    assert found == [{"url": "https://contacts.icloud.com/123/carddavhome/card/", "name": "card"}]
    moved = client.post("/api/sources/move", json={**login, "books": [found[0]["url"]]}).json()["books"][0]
    assert (moved["name"], moved["created"], moved["labels"]) == ("iCloud", 2, ["Weihnachtskarten"])
    state = client.get("/api/folk").json()
    assert state["books"][0]["origin"].startswith("Aus iCloud umgezogen am ")
    assert sorted(c["fields"]["given"] for c in state["contacts"]) == ["Ben", "Ruth"]


def test_a_server_with_digest_only(client: TestClient, operator: Account, monkeypatch) -> None:
    _patch(monkeypatch, _icloud(digest_only=True))
    found = client.post(
        "/api/sources/books", json={"kind": "carddav", "url": "https://dav.example.com/", "user": "u", "password": "p"}
    )
    assert found.status_code == 200 and found.json()["books"][0]["name"] == "card"


def test_a_wrong_password_and_a_wrong_address(client: TestClient, operator: Account, monkeypatch) -> None:
    _patch(monkeypatch, lambda request: httpx.Response(401, headers={"WWW-Authenticate": 'Basic realm="x"'}))
    refused = client.post("/api/sources/books", json={"kind": "icloud", "user": "u", "password": "p"})
    assert refused.status_code == 422 and refused.json()["detail"]["code"] == "source_refused"
    _patch(monkeypatch, lambda request: httpx.Response(404))
    nothing = client.post(
        "/api/sources/books", json={"kind": "carddav", "url": "https://x.example/", "user": "u", "password": "p"}
    )
    assert nothing.json()["detail"]["code"] == "source_not_carddav"
