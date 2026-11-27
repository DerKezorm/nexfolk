"""Which addresses a CardDAV source may have: every request to a source (the first, each redirect, each address an
answer names) is resolved once and checked as the requests to a partner app are (``vendor/nexverbinden/outbound``):
never the server itself, a link-local address or a cloud machine's metadata service, the own network only when the
operator allows it, and an answer read only up to a size.

Nothing goes into the network: names resolve through ``sources.RESOLVE`` and the request goes to
``httpx.MockTransport`` (``sources.TRANSPORT``), through the real checking code.
"""

from __future__ import annotations

import httpx
import pytest
from fastapi.testclient import TestClient

from app.models import Account
from app.services import readalong, sources

PUBLIC = "93.184.216.34"
ADDRESSES = {"dav.example.com": [PUBLIC], "intern.example.com": ["192.168.1.5"], "self.example.com": ["127.0.0.1"]}

MULTI = (
    '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">'
    "{}</d:multistatus>"
)
HOME = MULTI.format(
    "<d:response><d:href>/</d:href><d:propstat><d:prop><card:addressbook-home-set><d:href>/home/</d:href>"
    "</card:addressbook-home-set></d:prop></d:propstat></d:response>"
)
BOOKS = MULTI.format(
    "<d:response><d:href>/home/kontakte/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/>"
    "<card:addressbook/></d:resourcetype><d:displayname>Kontakte</d:displayname></d:prop></d:propstat></d:response>"
)


class Seen:
    def __init__(self, answer=None) -> None:
        self.requests: list[httpx.Request] = []
        self.answer = answer

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.answer is not None:
            return self.answer(request)
        if request.url.path == "/":
            return httpx.Response(207, text=HOME)
        if request.url.path == "/home/":
            return httpx.Response(207, text=BOOKS)
        return httpx.Response(404)


@pytest.fixture
def seen(monkeypatch) -> Seen:
    found = Seen()

    def resolve(host: str, port: int) -> list[str]:
        if host in ADDRESSES:
            return ADDRESSES[host]
        return [host]  # an address typed as it is

    monkeypatch.setattr(sources, "RESOLVE", resolve)
    monkeypatch.setattr(sources, "TRANSPORT", httpx.MockTransport(found.handler))
    return found


def _books(client: TestClient, url: str) -> httpx.Response:
    return client.post("/api/sources/books", json={"kind": "carddav", "url": url, "user": "u", "password": "p"})


@pytest.mark.parametrize(
    "url",
    [
        "http://169.254.169.254/",
        "http://127.0.0.1:8000/",
        "http://self.example.com/",
        "http://[::1]/",
        "http://[::ffff:169.254.169.254]/",
    ],
)
def test_the_server_itself_and_metadata_are_never_asked(
    client: TestClient, account: Account, seen: Seen, monkeypatch, url: str
) -> None:
    monkeypatch.setattr(sources, "local_allowed", lambda: True)
    answer = _books(client, url)
    assert answer.status_code == 422
    assert answer.json()["detail"]["code"] == "source_address_refused"
    assert seen.requests == []


def test_the_own_network_only_when_the_operator_allows_it(client: TestClient, operator: Account, seen: Seen) -> None:
    for url in ("http://10.0.0.1:8123/", "http://intern.example.com/"):
        answer = _books(client, url)
        assert answer.status_code == 422
        assert answer.json()["detail"]["code"] == "source_local_network"
    assert seen.requests == []

    assert client.put("/api/settings", json={"connections_local_network": True}).status_code == 200
    answer = _books(client, "http://intern.example.com/")
    assert answer.status_code == 200, answer.text
    assert answer.json()["books"] == [{"url": "http://intern.example.com/home/kontakte/", "name": "Kontakte"}]


def test_a_public_server_is_asked_at_the_address_checked(client: TestClient, account: Account, seen: Seen) -> None:
    answer = _books(client, "https://dav.example.com/")
    assert answer.status_code == 200, answer.text
    assert answer.json()["books"] == [{"url": "https://dav.example.com/home/kontakte/", "name": "Kontakte"}]
    first = seen.requests[0]
    assert first.url.host == PUBLIC
    assert first.headers["host"] == "dav.example.com"
    assert first.headers["authorization"].startswith("Basic ")


def test_a_redirect_into_the_own_network_is_refused(client: TestClient, account: Account, seen: Seen) -> None:
    seen.answer = lambda request: httpx.Response(301, headers={"Location": "http://intern.example.com/"})
    answer = _books(client, "https://dav.example.com/")
    assert answer.status_code == 422
    assert answer.json()["detail"]["code"] == "source_local_network"
    assert {r.url.host for r in seen.requests} == {PUBLIC}


def test_an_address_an_answer_names_is_checked_too(seen: Seen) -> None:
    """A source that names a card at an inner address (``href``) gets no PUT or DELETE sent there."""
    with sources._client("u", "p") as made, pytest.raises(sources.SourceError) as caught:
        readalong._write(made, "PUT", "http://169.254.169.254/latest", "BEGIN:VCARD", {})
    assert caught.value.code == "source_address_refused"
    assert seen.requests == []


def test_an_answer_too_large_is_not_read(client: TestClient, account: Account, seen: Seen, monkeypatch) -> None:
    monkeypatch.setattr(sources, "MAX_ANSWER_BYTES", 1000)
    seen.answer = lambda request: httpx.Response(207, text=MULTI.format("x" * 5000))
    answer = _books(client, "https://dav.example.com/")
    assert answer.status_code == 502
    assert answer.json()["detail"]["code"] == "source_too_large"
