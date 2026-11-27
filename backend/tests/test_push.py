"""Notifications in the browser (Web Push) for birthdays and anniversaries: a browser signs up, the server's key pair,
the reminder of the day encrypted for each browser, the way chosen per account (mail, browser or both), subscriptions
that are gone, the page Notifications (only one's own browsers) and the test notification.

Nothing goes into the network: the push service's name resolves to a fixed public address (``webpush.RESOLVE``) and
the request goes to ``httpx.MockTransport`` (``webpush.TRANSPORT``), through the real sending code of the server.
"""

from __future__ import annotations

import json
import logging
import os
import sqlite3
import zipfile
from collections.abc import Iterator
from datetime import UTC, datetime

import http_ece
import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Account, Setting
from app.models_push import WebPushSubscription
from app.security import decrypt_secret
from app.services import accounts, backup_hooks, backups, birthdays, post_store, webpush

from .conftest import make_account, new_client
from .test_settings import MAIL, FakeSmtp, smtp  # noqa: F401  (the fixture)

#: Where the push service's name resolves to in the tests: public, so the rule lets it through.
PUBLIC = "93.184.216.34"
AT_EIGHT = datetime(2026, 12, 12, 8, 5, tzinfo=UTC)


class PushService:
    """The push services of all browsers: what arrived, answering ``status``."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.status = 201

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        return httpx.Response(self.status)


@pytest.fixture
def service(monkeypatch: pytest.MonkeyPatch) -> PushService:
    found = PushService()
    monkeypatch.setattr(webpush, "RESOLVE", lambda host, port: [PUBLIC])
    monkeypatch.setattr(webpush, "TRANSPORT", httpx.MockTransport(found.handler))
    return found


class Browser:
    """A browser's push subscription: its keys, to read what arrives."""

    count = 0

    def __init__(self) -> None:
        Browser.count += 1
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.auth = os.urandom(16)
        self.endpoint = f"https://push.example.com/send/{Browser.count}"

    def body(self) -> dict:
        point = self.key.public_key().public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
        )
        return {"endpoint": self.endpoint, "keys": {"p256dh": webpush.b64url(point), "auth": webpush.b64url(self.auth)}}

    def read(self, sealed: bytes) -> dict:
        return json.loads(http_ece.decrypt(sealed, private_key=self.key, auth_secret=self.auth, version="aes128gcm"))


CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36"


def allow(client: TestClient, browser: Browser | None = None) -> Browser:
    browser = browser or Browser()
    answer = client.put("/api/notify/webpush", json=browser.body(), headers={"User-Agent": CHROME})
    assert answer.status_code == 204, answer.text
    return browser


def language(account: Account, code: str) -> None:
    with SessionLocal() as db:
        db.get(Account, account.id).language = code
        db.commit()


def ruth(client: TestClient) -> None:
    book = client.post("/api/books", json={"name": "Familie"}).json()["id"]
    answer = client.post(
        "/api/contacts", json={"book": book, "fields": {"given": "Ruth", "family": "Hollis", "birthday": "1946-12-12"}}
    )
    assert answer.status_code in (200, 201), answer.text
    client.post("/api/contacts", json={"book": book, "fields": {"given": "Marie", "birthday": "--12-19"}})


def ways(client: TestClient, *, mail: bool, push: bool) -> dict:
    answer = client.put(
        "/api/folk/reminders",
        json={"day": True, "week": True, "round": True, "anniversaries": True, "hour": "08:00", "mail": mail,
              "push": push},
    )
    assert answer.status_code == 200, answer.text
    return answer.json()


def send(now: datetime = AT_EIGHT) -> int:
    with SessionLocal() as db:
        return birthdays.send_due(db, now)


def rows() -> list[WebPushSubscription]:
    with SessionLocal() as db:
        return list(db.scalars(select(WebPushSubscription)))


# ---- The reminder of the day -------------------------------------------------------------------------------------


def test_the_birthdays_of_the_day_arrive_encrypted_and_signed_once_a_day(
    client: TestClient, operator: Account, service: PushService, caplog: pytest.LogCaptureFixture
) -> None:
    language(operator, "de")
    ruth(client)
    state = client.get("/api/notify/webpush").json()
    assert state["subscribed"] is False and len(webpush.unb64url(state["key"])) == 65
    browser = allow(client)
    assert client.get("/api/notify/webpush").json()["subscribed"] is True
    assert client.get("/api/folk/reminders").json()["browsers"] == 1

    caplog.set_level(logging.INFO)
    # Before the hour nothing; at the hour one notification, the same as the mail, short; then none that day.
    assert send(datetime(2026, 12, 12, 7, 0, tzinfo=UTC)) == 0
    assert send() == 1
    assert send(datetime(2026, 12, 12, 9, 0, tzinfo=UTC)) == 0
    assert len(service.requests) == 1
    request = service.requests[0]
    # To the address checked, under the push service's name; never redirected.
    assert request.url.host == PUBLIC and request.headers["Host"] == "push.example.com"
    assert request.url.path == "/send/" + browser.endpoint.rsplit("/", 1)[1]
    sealed = request.content
    assert b"Ruth" not in sealed and b"Hollis" not in sealed
    assert request.headers["Content-Encoding"] == "aes128gcm" and request.headers["TTL"]
    assert request.headers["Authorization"].startswith("vapid t=")
    assert f"k={state['key']}" in request.headers["Authorization"]
    arrived = browser.read(sealed)
    assert arrived["title"] == "Geburtstage: Ruth Hollis, Marie"
    assert arrived["body"] == "Heute: Ruth Hollis (wird 80)\nIn einer Woche: Marie"
    assert arrived["url"] == "/geburtstage" and arrived["tag"] == "birthdays-2026-12-12"
    # The log names the account and how many, never who has a birthday.
    assert "Ruth" not in caplog.text and "Hollis" not in caplog.text
    assert "Birthday notification sent" in caplog.text

    # Next day: nothing due, nothing sent. On Marie's day, in English: her line alone.
    assert send(datetime(2026, 12, 13, 8, 5, tzinfo=UTC)) == 0
    language(operator, "en")
    assert send(datetime(2026, 12, 19, 8, 5, tzinfo=UTC)) == 1
    arrived = browser.read(service.requests[-1].content)
    assert arrived == {"title": "Birthdays: Marie", "body": "Today: Marie", "url": "/geburtstage",
                       "tag": "birthdays-2026-12-19"}


def test_mail_browser_or_both_per_account(
    client: TestClient, operator: Account, service: PushService, smtp: type[FakeSmtp]  # noqa: F811
) -> None:
    client.put("/api/settings", json=MAIL)
    with SessionLocal() as db:
        db.get(Account, operator.id).email = "tester@example.com"
        db.commit()
    ruth(client)
    allow(client)
    # From the start: in the browser yes, by mail no (as before).
    assert birthdays.reminders_of(operator)["push"] is True
    assert client.get("/api/folk/reminders").json()["reminders"]["push"] is True

    ways(client, mail=False, push=False)
    assert send() == 0 and not service.requests

    ways(client, mail=True, push=False)
    assert send() == 1
    post_store.run_due()
    assert len(smtp.sent) == 1 and not service.requests

    ways(client, mail=False, push=True)
    assert send(datetime(2026, 12, 19, 8, 5, tzinfo=UTC)) == 1
    assert len(service.requests) == 1 and len(smtp.sent) == 1

    ways(client, mail=True, push=True)
    assert send(datetime(2026, 12, 26, 8, 5, tzinfo=UTC)) == 0  # nothing due that day, nothing on either way
    smtp.sent.clear()
    with SessionLocal() as db:
        row = db.get(Account, operator.id)
        prefs = dict(row.preferences or {})
        prefs.pop("reminders_sent", None)
        row.preferences = prefs
        for found in db.scalars(select(WebPushSubscription)):
            found.pushed_day = ""
        db.commit()
    # Both: Ruth's birthday a year later, one mail and one notification.
    assert send(datetime(2027, 12, 12, 8, 5, tzinfo=UTC)) == 2
    post_store.run_due()
    assert len(smtp.sent) == 1 and len(service.requests) == 2


def test_no_mail_server_still_reaches_the_browser(client: TestClient, operator: Account, service: PushService) -> None:
    ruth(client)
    allow(client)
    ways(client, mail=True, push=True)
    assert send() == 1 and len(service.requests) == 1


def test_signing_in_again_on_the_same_browser_brings_no_second_reminder(
    operator: Account, service: PushService
) -> None:
    """Signing out takes the browser's sign-up along; the page signs it up again at the next sign-in. The day's
    reminder came already: it does not come twice, and a browser turned on later that day waits for the next."""
    with new_client(operator) as first:
        ruth(first)
        browser = allow(first)
        assert send() == 1
        assert first.post("/api/auth/logout").status_code in (200, 204)
    assert rows() == []
    with new_client(operator) as again, new_client(operator) as later:
        allow(again, browser)
        allow(later)
    assert send(datetime(2026, 12, 12, 10, 0, tzinfo=UTC)) == 0
    assert len(service.requests) == 1
    # The next birthday reaches both.
    assert send(datetime(2026, 12, 19, 8, 5, tzinfo=UTC)) == 2


# ---- Gone, out of reach, refused -------------------------------------------------------------------------------------


def test_a_subscription_the_push_service_calls_gone_is_removed(
    client: TestClient, operator: Account, service: PushService
) -> None:
    ruth(client)
    for status, year in ((404, 2026), (410, 2027)):
        service.status = status
        allow(client)
        assert len(rows()) == 1
        assert send(datetime(year, 12, 12, 8, 5, tzinfo=UTC)) == 0
        assert len(service.requests) == year - 2025
        assert rows() == [], status


def test_a_push_service_out_of_reach_is_tried_again_and_given_up_for_the_day(
    client: TestClient, operator: Account, service: PushService, caplog: pytest.LogCaptureFixture
) -> None:
    ruth(client)
    allow(client)
    service.status = 503
    caplog.set_level(logging.INFO)
    for _ in range(birthdays.PUSH_TRIES):
        assert send() == 0
    assert len(service.requests) == birthdays.PUSH_TRIES
    assert send() == 0 and len(service.requests) == birthdays.PUSH_TRIES  # given up for today
    assert "given up for today" in caplog.text and "http_503" in caplog.text
    assert "Ruth" not in caplog.text
    # The row stays, and the next day counts afresh.
    assert len(rows()) == 1
    service.status = 201
    assert send(datetime(2027, 12, 12, 8, 5, tzinfo=UTC)) == 1


def test_what_a_browser_brings_is_checked(client: TestClient, operator: Account, service: PushService) -> None:
    good = Browser().body()
    for endpoint in ("http://push.example.com/x", "https://localhost/x", "https://user:pw@push.example.com/x",
                     "https://box.local/x"):
        answer = client.put("/api/notify/webpush", json={**good, "endpoint": endpoint})
        assert answer.status_code == 422, endpoint
        assert answer.json()["detail"]["code"] == "webpush_endpoint"
    answer = client.put("/api/notify/webpush", json={**good, "keys": {"p256dh": "AAAA", "auth": "AAAA"}})
    assert answer.status_code == 422 and answer.json()["detail"]["code"] == "webpush_keys"
    assert rows() == []
    # A token (a device, a program) cannot sign a browser up.
    with new_client() as program:
        program.headers["Authorization"] = "Bearer nf_api_not-a-browser"
        assert program.put("/api/notify/webpush", json=good).status_code in (401, 403)
    assert rows() == []


def test_never_a_push_into_the_own_network(
    client: TestClient, operator: Account, service: PushService, monkeypatch: pytest.MonkeyPatch
) -> None:
    allow(client)
    for address in ("127.0.0.1", "10.0.0.5", "192.168.1.2", "169.254.169.254", "::1"):
        monkeypatch.setattr(webpush, "RESOLVE", lambda host, port, address=address: [address])
        with SessionLocal() as db:
            row = db.scalar(select(WebPushSubscription))
            with pytest.raises(webpush.Failed) as refused:
                webpush.deliver(db, row, b"{}")
        assert refused.value.code == "refused", address
    assert service.requests == []


def test_the_message_is_encrypted_for_the_browser_only() -> None:
    browser = Browser()
    keys = browser.body()["keys"]
    sealed = webpush.encrypt(b'{"title": "Ruth"}', keys["p256dh"], keys["auth"])
    assert b"Ruth" not in sealed
    assert browser.read(sealed) == {"title": "Ruth"}
    other = Browser()
    with pytest.raises(Exception):  # noqa: B017  (http_ece raises its own error or InvalidTag)
        other.read(sealed)


# ---- The key pair ---------------------------------------------------------------------------------------------------


def test_the_key_pair_is_made_at_the_start_kept_sealed_and_goes_into_the_backup(client: TestClient) -> None:
    with SessionLocal() as db:
        stored = db.get(Setting, webpush.KEY_SETTING)
        assert stored is not None
        value = str(stored.value)
        assert "PRIVATE KEY" not in value
        assert "PRIVATE KEY" in decrypt_secret(value, webpush.KEY_CONTEXT)
        first = webpush.public_key(db)
    # The same pair at the next start.
    with new_client() as again:
        assert again.get("/api/health").status_code in (200, 503)
    with SessionLocal() as db:
        assert webpush.public_key(db) == first
    # In every backup, sealed as in the database.
    archive = backups.create()
    with zipfile.ZipFile(archive) as packed:
        data = packed.read(backup_hooks.DATABASE_ENTRY)
    copy = archive.with_name("check.db")
    copy.write_bytes(data)
    try:
        connection = sqlite3.connect(copy)
        try:
            row = connection.execute("SELECT value FROM settings WHERE key = ?", (webpush.KEY_SETTING,)).fetchone()
        finally:
            connection.close()
    finally:
        copy.unlink(missing_ok=True)
    assert row is not None and json.loads(row[0]) == value


def test_a_key_sealed_under_another_secret_is_replaced_and_the_browsers_sign_up_again(
    client: TestClient, operator: Account
) -> None:
    allow(client)
    with SessionLocal() as db:
        before = webpush.public_key(db)
        db.get(Setting, webpush.KEY_SETTING).value = "not sealed by this server"
        db.commit()
        after = webpush.public_key(db)
    assert after != before
    assert rows() == []


# ---- The page Notifications: only one's own browsers -------------------------------------------------------------


def test_the_page_lists_the_browsers_removes_another_and_sends_a_test(
    operator: Account, service: PushService
) -> None:
    anna = make_account("anna")
    language(anna, "de")
    with new_client(anna) as other:
        allow(other)
    with new_client(anna) as here_client:
        here = allow(here_client)
        listed = here_client.get("/api/notify/devices").json()
        assert listed["apps"] == [] and listed["this_browser"] is True
        mine = [entry for entry in listed["browsers"] if entry["this"]]
        others = [entry for entry in listed["browsers"] if not entry["this"]]
        assert len(mine) == 1 and len(others) == 1
        assert mine[0]["browser"] == "Chrome" and mine[0]["system"] == "Windows"
        assert mine[0]["since"] and mine[0]["last_ok_at"] is None

        answer = here_client.post("/api/notify/webpush/test")
        assert answer.status_code == 204, answer.text
        assert len(service.requests) == 1
        arrived = here.read(service.requests[0].content)
        assert arrived["title"] == "Probemeldung von nexfolk" and arrived["url"] == "/settings/notifications"
        listed = here_client.get("/api/notify/devices").json()["browsers"]
        assert next(entry["last_ok_at"] for entry in listed if entry["this"])

        # Another account neither sees nor removes Anna's browsers.
        with new_client(operator) as stranger:
            assert stranger.get("/api/notify/devices").json()["browsers"] == []
            assert stranger.delete(f"/api/notify/webpush/{others[0]['id']}").status_code == 404
            assert stranger.post("/api/notify/webpush/test").json()["detail"]["code"] == "webpush_off"
        assert here_client.delete(f"/api/notify/webpush/{others[0]['id']}").status_code == 204
        assert [entry["this"] for entry in here_client.get("/api/notify/devices").json()["browsers"]] == [True]

        # A push service that fails: 502; one that says the browser is gone: off, and the row goes.
        service.status = 500
        failed = here_client.post("/api/notify/webpush/test")
        assert failed.status_code == 502 and failed.json()["detail"]["code"] == "webpush_failed"
        service.status = 410
        gone = here_client.post("/api/notify/webpush/test")
        assert gone.status_code == 409 and gone.json()["detail"]["code"] == "webpush_off"
        assert here_client.get("/api/notify/webpush").json()["subscribed"] is False

        # Turning it off in this browser.
        service.status = 201
        allow(here_client)
        assert here_client.delete("/api/notify/webpush").status_code == 204
        assert here_client.get("/api/notify/webpush").json()["subscribed"] is False


def test_browsers_end_with_sign_out_block_and_delete(operator: Account, service: PushService) -> None:
    anna = make_account("anna")
    lena = make_account("lena")

    def count(account_id: int) -> int:
        return len([row for row in rows() if row.account_id == account_id])

    with new_client(anna) as first, new_client(anna) as second, new_client(lena) as third:
        allow(first)
        allow(second)
        allow(third)
        assert count(anna.id) == 2
        # Signing out takes that browser along, not the other.
        assert second.post("/api/auth/logout").status_code in (200, 204)
        assert count(anna.id) == 1
    with SessionLocal() as db:
        accounts.block(db, db.get(Account, anna.id))
    assert count(anna.id) == 0
    with SessionLocal() as db:
        accounts.delete_account(db, db.get(Account, lena.id))
    assert count(lena.id) == 0


@pytest.fixture(autouse=True)
def _fresh_browsers() -> Iterator[None]:
    Browser.count = 0
    yield


def test_a_waiting_request_of_a_program_comes_to_the_browsers(
    client: TestClient, operator: Account, service: PushService, monkeypatch: pytest.MonkeyPatch
) -> None:
    """As in nexnotes: "Ein Programm wartet auf dein Ja" comes as a notification too, a tap opens the request; never
    the arguments. A blocked account gets nothing."""
    import threading
    import types

    from app.services import mcp

    browser = allow(client)
    language(operator, "en")
    assert mcp.push_waiting_now(42, operator.id, "Notebook", "Add the contact “Zelda”") == 1
    told = browser.read(service.requests[-1].content)
    assert told == {
        "title": "A program is waiting for your yes",
        "body": "Notebook would like to do in nexfolk: Add the contact “Zelda”.",
        "url": "/mcp/requests/42",
        "tag": "mcp-request-42",
    }
    # The module's hook starts it off the request's thread, with the tool's line and the key's name.
    heard: list[tuple] = []
    done = threading.Event()
    monkeypatch.setattr(mcp, "PUSH_WAITING", lambda *args: (heard.append(args), done.set()))
    request = types.SimpleNamespace(id=7, account_id=str(operator.id), tool="create_contact", key_name="Notebook",
                                    summary="Add the contact “Ada”")
    mcp.notify("waiting", request)  # type: ignore[arg-type]
    assert done.wait(5) and heard == [(7, operator.id, "Notebook", "Add the contact “Ada”")]
    heard.clear()
    mcp.notify("allowed", request)  # type: ignore[arg-type]
    assert heard == []
    with SessionLocal() as db:
        db.get(Account, operator.id).blocked_at = datetime.now(UTC)
        db.commit()
    before = len(service.requests)
    assert mcp.push_waiting_now(43, operator.id, "Notebook", "x") == 0 and len(service.requests) == before
