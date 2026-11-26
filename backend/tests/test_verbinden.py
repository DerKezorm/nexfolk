"""nexfolk's routes for programs and other nex apps under ``/api/v1`` (``routers/v1.py``) and the older ways beside the
connections of the module ``verbinden``.

An API key reads every contact its account sees and changes nothing; a connection opens only what its purposes name
and only the address books it was given. The birthday calendar's secret address and the device passwords for CardDAV
(the ways nextime, nexmail and the phones used before) keep working, with and after a connection of the module.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.main import app
from app.models import Account
from app.services import folk
from app.services.verbinden import VerbindenStore
from app.vendor import nexverbinden

from .conftest import make_account, new_client


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _connection(account_id: int, grants: tuple[str, ...], areas: list[str] | None, partner: str = "nexmail") -> str:
    """A connection as the module leaves it after the consent: the partner's access token, only its hash kept here."""
    token = "nfv_" + secrets.token_urlsafe(32)
    now = datetime.now(UTC)
    with SessionLocal() as db:
        store = VerbindenStore(db)
        store.save(nexverbinden.Connection(
            id=secrets.token_hex(8), account_id=account_id, partner=partner,
            partner_base=f"https://{partner}.example.com", partner_account="kim", uses=(), grants=grants,
            areas_granted=areas, areas_used=None, held=store.seal("{}"), issued_access_hash=_digest(token),
            issued_refresh_hash=_digest(token + "r"), issued_access_expires=now + timedelta(hours=1), created_at=now,
        ))
        store.commit()
    return token


@pytest.fixture
def kim() -> dict[str, Any]:
    owner = make_account("kim")
    with SessionLocal() as db:
        me = db.get(Account, owner.id)
        assert me is not None
        home = folk.create_book(db, me, "Family", "#8a4f7d")
        work = folk.create_book(db, me, "Work", "#8a4f7d")
        mum = folk.create_contact(db, me, home.id, {"fields": {"given": "Ada", "birthday": "1960-01-02"}})
        boss = folk.create_contact(db, me, work.id, {"fields": {"given": "Bea", "birthday": "1970-02-03"}})
    return {"account": owner, "home": home.id, "work": work.id, "mum": mum.id, "boss": boss.id}


def _get(client: TestClient, path: str, token: str) -> Any:
    return client.get(path, headers={"Authorization": f"Bearer {token}"})


def test_an_api_key_reads_every_book_and_changes_nothing(client: TestClient, kim: dict[str, Any]) -> None:
    with new_client(kim["account"]) as browser:
        made = browser.post("/api/connections/keys", json={"kind": "api", "name": "Script", "right": "read"})
        secret = made.json()["secret"]
    books = _get(client, "/api/v1/address-books", secret).json()["address_books"]
    assert {book["id"] for book in books} == {kim["home"], kim["work"]}
    assert _get(client, "/api/v1/contacts", secret).json()["total"] == 2
    assert _get(client, f"/api/v1/contacts/{kim['mum']}", secret).json()["fields"]["given"] == "Ada"
    found = _get(client, "/api/v1/contacts?q=bea", secret).json()["contacts"]
    assert [contact["id"] for contact in found] == [kim["boss"]]
    assert len(_get(client, "/api/v1/birthdays?days=366", secret).json()["occasions"]) == 2
    refused = client.post("/api/v1/contacts", json={"book": kim["home"], "fields": {"given": "Eve"}},
                          headers={"Authorization": f"Bearer {secret}"})
    assert refused.status_code == 401
    assert _get(client, "/api/v1/address-books/writable", secret).status_code == 401
    stranger = make_account("stranger")
    with new_client(stranger) as browser:
        other = browser.post("/api/connections/keys", json={"kind": "api", "name": "Script", "right": "read"})
    assert _get(client, f"/api/v1/contacts/{kim['mum']}", other.json()["secret"]).status_code == 404


def test_a_connection_opens_its_purposes_and_its_books_only(client: TestClient, kim: dict[str, Any]) -> None:
    token = _connection(kim["account"].id, ("contacts.read",), [kim["home"]], partner="nexdiary")
    shown = _get(client, "/api/v1/contacts", token).json()["contacts"]
    assert [contact["id"] for contact in shown] == [kim["mum"]]
    assert _get(client, f"/api/v1/contacts/{kim['boss']}", token).status_code == 404
    assert _get(client, f"/api/v1/contacts?book={kim['work']}", token).status_code == 404
    for path in ("/api/v1/birthdays", "/api/v1/address-books/writable"):
        refused = _get(client, path, token)
        assert refused.status_code == 403 and refused.json()["detail"]["code"] == "purpose_missing", path
    refused = client.post("/api/v1/contacts", json={"book": kim["home"], "fields": {"given": "Eve"}},
                          headers={"Authorization": f"Bearer {token}"})
    assert refused.status_code == 403


def test_a_connection_that_may_change_adds_and_changes_in_its_books(client: TestClient, kim: dict[str, Any]) -> None:
    token = _connection(kim["account"].id, ("contacts.read", "contacts.write"), [kim["home"]])
    headers = {"Authorization": f"Bearer {token}"}
    assert [book["id"] for book in _get(client, "/api/v1/address-books/writable", token).json()["address_books"]] == [
        kim["home"]]
    made = client.post("/api/v1/contacts", json={"book": kim["home"], "fields": {"given": "Eve"}}, headers=headers)
    assert made.status_code == 201 and made.json()["book"] == kim["home"]
    elsewhere = client.post("/api/v1/contacts", json={"book": kim["work"], "fields": {"given": "Fay"}}, headers=headers)
    assert elsewhere.status_code == 404
    read = _get(client, f"/api/v1/contacts/{kim['mum']}", token).json()
    changed = client.patch(f"/api/v1/contacts/{kim['mum']}", headers=headers,
                           json={"fields": {**read["fields"], "title": "Dr."}, "etag": read["etag"]})
    assert changed.status_code == 200 and changed.json()["fields"]["title"] == "Dr."
    stale = client.patch(f"/api/v1/contacts/{kim['mum']}", headers=headers,
                         json={"fields": read["fields"], "etag": read["etag"]})
    assert stale.status_code == 409
    assert client.patch(f"/api/v1/contacts/{kim['boss']}", headers=headers,
                        json={"fields": {"given": "Changed"}}).status_code == 404


def test_the_older_ways_keep_working_beside_a_connection(client: TestClient, kim: dict[str, Any]) -> None:
    """V1 8a, "Bestehendes läuft weiter": the birthday calendar's secret address (nextime's subscription) and a device
    password (nexmail's CardDAV, every phone) work with a connection of the module and after it ended."""
    with new_client(kim["account"]) as browser:
        feed = browser.put("/api/folk/feed", json={"on": True, "age": True}).json()
        device = browser.post("/api/devices", json={"name": "nexmail"}).json()
    path = feed["url"].split("testserver", 1)[1]
    auth = base64.b64encode(f"kim:{device['password']}".encode()).decode()
    phone = TestClient(app, base_url="http://testserver", headers={"Authorization": "Basic " + auth})

    def older_ways() -> tuple[int, int]:
        return (TestClient(app).get(path).status_code,
                phone.request("PROPFIND", "/dav/", headers={"Depth": "0"}).status_code)

    assert older_ways() == (200, 207)
    token = _connection(kim["account"].id, ("birthdays.read", "contacts.read"), None, partner="nextime")
    assert _get(client, "/api/v1/birthdays?days=366", token).status_code == 200
    assert older_ways() == (200, 207)
    with SessionLocal() as db:
        store = VerbindenStore(db)
        connection = store.connection(kim["account"].id, "nextime")
        assert connection is not None
        store.remove(connection.id)
        store.commit()
    assert _get(client, "/api/v1/birthdays", token).status_code == 401
    assert older_ways() == (200, 207)
