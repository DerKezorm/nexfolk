"""Google as a source: only the operator enters the project, an account connects its Google account (state checked,
the contacts granted), then moves or reads along with the token instead of a password. A token that ran out is
renewed once on a 401; the client secret and the tokens never stand in an answer, the database or the log."""

from __future__ import annotations

import json
import logging
from urllib.parse import parse_qs, unquote, urlsplit

import httpx
import pytest
from fastapi.testclient import TestClient

from app.db import SessionLocal, engine
from app.models import Account
from app.models_folk import AddressBook, GoogleLogin, MoveOrigin, SourceLink
from app.services import google, readalong

from .conftest import make_account, new_client
from .test_readalong import BOOK, FakeSource, card

CLIENT_ID = "1234-abc.apps.googleusercontent.com"
CLIENT_SECRET = "GOCSPX-client-secret-4711"
REFRESH = "1//refresh-token-of-sam-0815"
MAIL = "sam@example.com"
GBOOK = f"/carddav/v1/principals/{MAIL}/lists/default/"
CALLBACK = "http://testserver/api/google/callback"


class FakeGoogle(FakeSource):
    """Google's token address, its user info and its CardDAV interface (the one book ``lists/default``), on top of
    the CardDAV server of the read-along tests. Only a token it gave counts; ``expire()`` makes them all run out."""

    def __init__(self) -> None:
        super().__init__()
        self.valid: set[str] = set()
        self.given = 0
        self.revoked: list[str] = []
        self.scope = f"openid {google.CARDDAV_SCOPE} https://www.googleapis.com/auth/userinfo.email"
        self.api_off = False
        self.headers: list[str] = []
        self.forms: list[dict[str, list[str]]] = []

    def _token(self) -> str:
        self.given += 1
        token = f"ya29.access-{self.given}"
        self.valid.add(token)
        return token

    def expire(self) -> None:
        self.valid.clear()

    def handler(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == google.TOKEN_URL:
            form = parse_qs(request.content.decode())
            self.forms.append(form)
            if form.get("client_id") != [CLIENT_ID]:
                return httpx.Response(401, json={"error": "invalid_client", "error_description": "The OAuth client was not found."})
            if form.get("client_secret") != [CLIENT_SECRET]:
                return httpx.Response(401, json={"error": "invalid_client", "error_description": "Unauthorized"})
            if form["grant_type"] == ["authorization_code"]:
                if form["code"] != ["good-code"] or not form.get("code_verifier"):
                    return httpx.Response(400, json={"error": "invalid_grant"})
                assert form["redirect_uri"] == [CALLBACK]
                return httpx.Response(
                    200,
                    json={"access_token": self._token(), "refresh_token": REFRESH, "expires_in": 3599,
                          "scope": self.scope, "token_type": "Bearer"},
                )
            if form["grant_type"] == ["refresh_token"]:
                if form["refresh_token"] != [REFRESH] or REFRESH in self.revoked:
                    return httpx.Response(400, json={"error": "invalid_grant"})
                return httpx.Response(200, json={"access_token": self._token(), "expires_in": 3599})
        if url == google.USERINFO_URL:
            if request.headers.get("authorization", "")[7:] not in self.valid:
                return httpx.Response(401)
            return httpx.Response(200, json={"email": MAIL.upper(), "email_verified": True})
        if url == google.REVOKE_URL:
            self.revoked.append(parse_qs(request.content.decode())["token"][0])
            return httpx.Response(200)
        assert request.url.host == "www.googleapis.com", url
        self.headers.append(request.headers.get("authorization", ""))
        if request.headers.get("authorization", "")[7:] not in self.valid:
            return httpx.Response(401, headers={"WWW-Authenticate": 'Bearer realm="https://accounts.google.com/"'})
        if self.api_off:
            return httpx.Response(403, text='{"error": {"status": "PERMISSION_DENIED", "details": [{"reason": "SERVICE_DISABLED"}]}}')
        path = unquote(request.url.path)
        ms = '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">{}</d:multistatus>'
        principal = f"/carddav/v1/principals/{MAIL}/"
        if request.method == "PROPFIND" and path == principal:
            return httpx.Response(207, text=ms.format(
                f"<d:response><d:href>{principal}</d:href><d:propstat><d:prop><card:addressbook-home-set>"
                f"<d:href>{principal}lists/</d:href></card:addressbook-home-set></d:prop></d:propstat></d:response>"))
        if request.method == "PROPFIND" and path == principal + "lists/":
            return httpx.Response(207, text=ms.format(
                f"<d:response><d:href>{GBOOK}</d:href><d:propstat><d:prop><d:resourcetype><d:collection/>"
                "<card:addressbook/></d:resourcetype><d:displayname>default</d:displayname></d:prop></d:propstat>"
                "</d:response>"))
        if path.startswith(GBOOK):
            # The book itself: the read-along tests' server under Google's path.
            inner = httpx.Request(
                request.method,
                "https://dav.example.com" + BOOK + path[len(GBOOK):],
                headers={k: v for k, v in request.headers.items() if k.lower() not in ("content-length", "host")},
                content=request.content.decode().replace(GBOOK, BOOK).encode(),
            )
            answer = super().handler(inner)
            headers = {"ETag": answer.headers["etag"]} if "etag" in answer.headers else {}
            return httpx.Response(answer.status_code, headers=headers, text=answer.text.replace(BOOK, GBOOK))
        return httpx.Response(404)


@pytest.fixture(autouse=True)
def fake(monkeypatch) -> FakeGoogle:
    made = FakeGoogle()
    monkeypatch.setattr(google, "transport", httpx.MockTransport(made.handler))
    google.forget()
    yield made
    google.forget()


def _set_up(client: TestClient) -> None:
    saved = client.put("/api/server/google", json={"client_id": CLIENT_ID, "client_secret": CLIENT_SECRET})
    assert saved.status_code == 200, saved.text


def _connect(client: TestClient) -> int:
    started = client.post("/api/google/start", json={"back": "/settings/move"})
    assert started.status_code == 200, started.text
    state = parse_qs(urlsplit(started.json()["url"]).query)["state"][0]
    back = client.get("/api/google/callback", params={"code": "good-code", "state": state}, follow_redirects=False)
    assert back.status_code == 303
    assert back.headers["location"].startswith("/settings/move?google=")
    return int(back.headers["location"].rsplit("=", 1)[1])


def _contacts(client: TestClient) -> dict[str, dict]:
    return {c["fields"]["given"]: c for c in client.get("/api/folk").json()["contacts"]}


def _database() -> bytes:
    with open(engine.url.database, "rb") as database:
        return database.read()


def test_only_the_operator_enters_the_project_and_the_secret_never_comes_back(
    client: TestClient, operator: Account, fake: FakeGoogle, caplog
) -> None:
    caplog.set_level(logging.DEBUG)
    with new_client(make_account("nora")) as member:
        assert member.get("/api/server/google").status_code == 403
        refused = member.put("/api/server/google", json={"client_id": CLIENT_ID, "client_secret": CLIENT_SECRET})
        assert refused.status_code == 403
        assert member.delete("/api/server/google").status_code == 403
        assert member.get("/api/google").json() == {"ready": False, "logins": []}

    view = client.get("/api/server/google").json()
    assert view["redirect_uri"] == CALLBACK and view["secret_set"] is False and view["ready"] is False
    wrong = client.put("/api/server/google", json={"client_id": CLIENT_ID, "client_secret": "other"})
    assert (wrong.status_code, wrong.json()["detail"]["code"]) == (422, "google_secret_wrong")
    unknown = client.put("/api/server/google", json={"client_id": "1-x.apps.googleusercontent.com", "client_secret": "s"})
    assert unknown.json()["detail"]["code"] == "google_client_id_wrong"
    no_id = client.put("/api/server/google", json={"client_id": "not-a-google-id", "client_secret": "s"})
    assert no_id.json()["detail"]["code"] == "google_client_id_wrong"
    assert fake.forms[-1]["client_id"] == ["1-x.apps.googleusercontent.com"], "the plain wrong one is not even sent"

    saved = client.put("/api/server/google", json={"client_id": f" {CLIENT_ID} ", "client_secret": CLIENT_SECRET})
    assert saved.status_code == 200
    assert saved.json() == {"client_id": CLIENT_ID, "secret_set": True, "redirect_uri": CALLBACK, "ready": True,
                            "members": 0, "redirect_changed": False}
    # Saved again without the secret (the page never has it): the one entered before stays.
    assert client.put("/api/server/google", json={"client_id": CLIENT_ID}).json()["secret_set"] is True
    assert CLIENT_SECRET not in client.get("/api/server/google").text
    assert CLIENT_SECRET not in client.get("/api/settings").text
    assert CLIENT_SECRET.encode() not in _database()
    assert CLIENT_SECRET not in caplog.text


def test_without_a_project_google_stays_closed(client: TestClient, operator: Account) -> None:
    assert client.get("/api/google").json() == {"ready": False, "logins": []}
    refused = client.post("/api/google/start", json={})
    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "google_not_ready")


def test_connecting_checks_the_state_and_that_the_contacts_were_granted(
    client: TestClient, operator: Account, fake: FakeGoogle
) -> None:
    _set_up(client)
    url = client.post("/api/google/start", json={"back": "https://evil.example/"}).json()["url"]
    query = {key: values[0] for key, values in parse_qs(urlsplit(url).query).items()}
    assert url.startswith(google.AUTH_URL)
    assert query["client_id"] == CLIENT_ID and query["redirect_uri"] == CALLBACK
    assert query["access_type"] == "offline" and google.CARDDAV_SCOPE in query["scope"].split()
    assert query["code_challenge_method"] == "S256" and query["state"]

    def back(**params: str) -> str:
        return client.get("/api/google/callback", params=params, follow_redirects=False).headers["location"]

    # A state nexfolk never gave, or one of another account: nothing happens.
    assert back(code="good-code", state="made-up") == "/settings/books?google=expired"
    with new_client(make_account("nora")) as other:
        assert other.get("/api/google/callback", params={"code": "good-code", "state": query["state"]},
                         follow_redirects=False).headers["location"] == "/settings/books?google=expired"
    # The state was used up by that try; a page of another site is never where the browser goes.
    state = parse_qs(urlsplit(client.post("/api/google/start", json={"back": "//evil.example"}).json()["url"]).query)
    assert back(error="access_denied", state=state["state"][0]) == "/settings/books?google=denied"
    fake.scope = "openid email"
    state = parse_qs(urlsplit(client.post("/api/google/start", json={}).json()["url"]).query)["state"][0]
    assert back(code="good-code", state=state) == "/settings/books?google=denied"
    assert client.get("/api/google").json()["logins"] == []

    fake.scope = f"openid email {google.CARDDAV_SCOPE}"
    login = _connect(client)
    listed = client.get("/api/google").json()
    assert listed["ready"] is True
    assert [(x["id"], x["email"]) for x in listed["logins"]] == [(login, MAIL)]
    assert REFRESH not in json.dumps(listed)
    assert REFRESH.encode() not in _database()
    with SessionLocal() as db:
        assert db.get(GoogleLogin, login).token_enc
    # The same Google account again: still one row.
    assert _connect(client) == login


def test_moving_from_google_then_fetching_what_is_new_and_sending_back(
    client: TestClient, operator: Account, fake: FakeGoogle, caplog
) -> None:
    caplog.set_level(logging.DEBUG)
    _set_up(client)
    fake.put("ruth.vcf", card("ruth", "Ruth", "eins"))
    fake.put("ben.vcf", card("ben", "Ben"))
    login = _connect(client)
    found = client.post(f"/api/google/logins/{login}/books")
    assert found.status_code == 200, found.text
    assert found.json() == {"books": [{"url": "https://www.googleapis.com" + GBOOK, "name": "Google"}]}

    moved = client.post(f"/api/google/logins/{login}/move", json={"books": ["https://www.googleapis.com" + GBOOK]})
    assert moved.status_code == 200, moved.text
    book = moved.json()["books"][0]
    assert (book["name"], book["created"]) == ("Google", 2)
    state = client.get("/api/folk").json()["books"][0]
    assert state["moved"]["kind"] == "google" and state["moved"]["user"] == MAIL
    assert state["origin"].startswith("Aus Google umgezogen am ")
    assert set(_contacts(client)) == {"Ruth", "Ben"}
    assert all(header.startswith("Bearer ya29.") for header in fake.headers), "a token, never a password"

    # An hour later the token has run out: the first 401 renews it once, then it goes on.
    fake.expire()
    given = fake.given
    fake.put("carla.vcf", card("carla", "Carla"))
    news = client.post(f"/api/google/moved/{book['book']}/news")
    assert news.status_code == 200, news.text
    assert [n["name"] for n in news.json()["new"]] == ["Carla"]
    assert fake.given == given + 1
    pulled = client.post(f"/api/google/moved/{book['book']}/pull", json={"take": {"carla": book["book"]}})
    assert pulled.json() == {"created": 1, "supplemented": 0, "skipped": 0}
    assert "Carla" in _contacts(client)

    # Back: what Google lacks goes there, nothing there is deleted.
    del fake.cards[BOOK + "ben.vcf"]
    counted = client.post(f"/api/google/moved/{book['book']}/back", json={"books": [book["book"]], "dry_run": True})
    assert counted.json() == {"sent": 1, "there": 2, "lists": []}
    sent = client.post(f"/api/google/moved/{book['book']}/back", json={"books": [book["book"]]}).json()
    assert sent["sent"] == 1 and any("FN:Ben" in text for text in fake.cards.values())

    # The way with a password does not apply to a book from Google, and a book from elsewhere has no way here.
    plain = client.post("/api/books", json={"name": "Eigen"}).json()["id"]
    refused = client.post(f"/api/google/moved/{plain}/news")
    assert (refused.status_code, refused.json()["detail"]["code"]) == (404, "not_moved")
    for secret in (REFRESH, CLIENT_SECRET, "ya29.access-"):
        assert secret not in caplog.text


def test_reading_along_from_google_with_the_token(client: TestClient, operator: Account, fake: FakeGoogle) -> None:
    _set_up(client)
    fake.put("ruth.vcf", card("ruth", "Ruth", "eins"))
    login = _connect(client)
    made = client.post(
        f"/api/google/logins/{login}/read-along", json={"books": ["https://www.googleapis.com" + GBOOK], "write": True}
    )
    assert made.status_code == 200, made.text
    book = made.json()["books"][0]["book"]
    state = client.get("/api/folk").json()["books"][0]
    assert state["source"]["kind"] == "google" and state["source"]["user"] == MAIL
    assert state["origin"].startswith("Aus Google mitgelesen am ")
    with SessionLocal() as db:
        assert db.query(SourceLink).one().password_enc == "", "Google has no password to keep"
    ruth = _contacts(client)["Ruth"]
    client.patch(f"/api/contacts/{ruth['id']}", json={"fields": {**ruth["fields"], "note": "aus nexfolk"}})
    fake.expire()
    done = client.post(f"/api/sources/{book}/sync").json()
    assert (done["pushed"], done["error"]) == (1, "")
    assert "NOTE:aus nexfolk" in fake.cards[BOOK + "ruth.vcf"]
    fake.put("ben.vcf", card("ben", "Ben"))
    assert client.post(f"/api/sources/{book}/sync").json()["pulled"] == 1
    assert not any(header.startswith("Basic") for header in fake.headers)


def test_disconnecting_forgets_the_token_here_and_at_google(
    client: TestClient, operator: Account, fake: FakeGoogle
) -> None:
    _set_up(client)
    fake.put("ruth.vcf", card("ruth", "Ruth"))
    login = _connect(client)
    url = "https://www.googleapis.com" + GBOOK
    moved = client.post(f"/api/google/logins/{login}/move", json={"books": [url]}).json()["books"][0]["book"]
    along = client.post(f"/api/google/logins/{login}/read-along", json={"books": [url]}).json()["books"][0]["book"]
    with new_client(make_account("nora")) as other:
        assert other.delete(f"/api/google/logins/{login}").status_code == 404
        assert other.post(f"/api/google/logins/{login}/books").status_code == 404

    assert client.delete(f"/api/google/logins/{login}").status_code == 204
    assert fake.revoked == [REFRESH]
    with SessionLocal() as db:
        assert db.query(GoogleLogin).count() == 0
        assert db.get(MoveOrigin, moved) is not None, "the moved book stays"
        link = db.query(SourceLink).one()
        readalong.sync(db, link)
        assert link.last_error == "google_not_connected"
    refused = client.post(f"/api/google/moved/{moved}/news")
    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "google_not_connected")
    # Connected again, the book read along goes on by itself.
    _connect(client)
    assert client.post(f"/api/sources/{along}/sync").json()["error"] == ""


@pytest.mark.parametrize("choice", ["keep", "remove"])
def test_disconnecting_asks_what_becomes_of_the_books_read_along(
    client: TestClient, operator: Account, fake: FakeGoogle, choice: str
) -> None:
    """"Trennen" names the books read along through the Google account; kept, they become nexfolk's own (contacts
    stay, nothing goes back to Google, phones get them like any other book); removed, they leave nexfolk (at Google
    they stay). A book moved from it stays either way."""
    _set_up(client)
    fake.put("ruth.vcf", card("ruth", "Ruth"))
    login = _connect(client)
    url = "https://www.googleapis.com" + GBOOK
    moved = client.post(f"/api/google/logins/{login}/move", json={"books": [url]}).json()["books"][0]["book"]
    along = client.post(f"/api/google/logins/{login}/read-along", json={"books": [url]}).json()["books"][0]["book"]
    # A book read along through another Google account of the same person is not this one's to decide.
    second = client.post("/api/books", json={"name": "Firma", "color": "#4a6491"}).json()["id"]
    with SessionLocal() as db:
        db.get(AddressBook, second).source_kind = "google"
        db.add(SourceLink(book_id=second, account_id=operator.id, kind="google", url=url, user="work@example.com",
                          password_enc=""))
        db.commit()
    listed = client.get("/api/google").json()["logins"][0]["read_along"]
    assert [entry["id"] for entry in listed] == [along]

    assert client.delete(f"/api/google/logins/{login}", params={"books": choice}).status_code == 204
    books = {book["id"]: book for book in client.get("/api/folk").json()["books"]}
    assert moved in books
    before = len(fake.cards)
    if choice == "keep":
        assert books[along]["source"] is None and books[along]["origin"].startswith("Aus Google mitgelesen, eigenes")
        with SessionLocal() as db:
            assert db.query(SourceLink).filter(SourceLink.book_id == along).count() == 0
        ruth = next(c for c in client.get("/api/folk").json()["contacts"] if c["book"] == along)
        changed = client.patch(f"/api/contacts/{ruth['id']}", json={"fields": {**ruth["fields"], "note": "eigen"}})
        assert changed.status_code == 200, "nexfolk's own now: it may be changed"
        assert len(fake.cards) == before and "eigen" not in str(fake.cards), "nothing goes back to Google"
    else:
        assert along not in books
        assert len(fake.cards) == before, "at Google nothing is deleted"
    with SessionLocal() as db:
        assert db.get(AddressBook, second) is not None and db.get(AddressBook, second).source_kind == "google"
    assert client.delete("/api/google/logins/999", params={"books": "remove"}).status_code == 404
    assert client.delete(f"/api/google/logins/{login}", params={"books": "everything"}).status_code in (404, 422)


def test_a_google_project_without_the_carddav_api_says_so(
    client: TestClient, operator: Account, fake: FakeGoogle
) -> None:
    _set_up(client)
    login = _connect(client)
    fake.api_off = True
    refused = client.post(f"/api/google/logins/{login}/books")
    assert (refused.status_code, refused.json()["detail"]["code"]) == (422, "google_api_off")


def test_a_token_google_took_back_asks_to_connect_again(
    client: TestClient, operator: Account, fake: FakeGoogle
) -> None:
    _set_up(client)
    login = _connect(client)
    fake.expire()
    fake.revoked.append(REFRESH)
    google.forget()
    refused = client.post(f"/api/google/logins/{login}/books")
    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "google_expired")


def test_another_project_needs_a_yes_and_every_account_connects_again(
    client: TestClient, operator: Account, fake: FakeGoogle
) -> None:
    _set_up(client)
    _connect(client)
    assert client.get("/api/server/google").json()["members"] == 1
    other = "9999-other.apps.googleusercontent.com"
    asked = client.put("/api/server/google", json={"client_id": other, "client_secret": CLIENT_SECRET})
    assert asked.status_code == 409
    assert asked.json()["detail"]["code"] == "google_change_needs_confirm" and asked.json()["detail"]["count"] == 1
    refused = client.delete("/api/server/google")
    assert refused.status_code == 409
    removed = client.delete("/api/server/google", params={"confirm": True})
    assert removed.status_code == 200 and removed.json()["ready"] is False and removed.json()["members"] == 0
    assert client.get("/api/google").json() == {"ready": False, "logins": []}
