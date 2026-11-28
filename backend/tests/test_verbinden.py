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
from dataclasses import replace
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


CARD = "BEGIN:VCARD\r\nVERSION:3.0\r\nN:Phone;Ida;;;\r\nFN:Ida Phone\r\nUID:ida-1\r\nEND:VCARD\r\n"


def _dav_name(account_id: int) -> str:
    from app.services import devices

    with SessionLocal() as db:
        return devices.dav_name_of(db.get(Account, account_id))


def test_carddav_opens_with_a_connection_as_with_a_device_password(client: TestClient, kim: dict[str, Any]) -> None:
    """V18, V1 8a: nexmail reaches the address books with the token of its connection the same way a device password
    does; only the books it was given, and changing only with ``contacts.write``. The device password stays."""
    with new_client(kim["account"]) as browser:
        device = browser.post("/api/devices", json={"name": "nexmail", "books": [kim["home"]]}).json()
    name = _dav_name(kim["account"].id)
    home = f"/dav/books/{name}/"
    auth = base64.b64encode(f"kim:{device['password']}".encode()).decode()
    by_password = TestClient(app, headers={"Authorization": "Basic " + auth})
    reader = TestClient(app, headers={"Authorization": "Bearer " + _connection(
        kim["account"].id, ("contacts.read",), [kim["home"]], partner="nexdiary")})
    writer = TestClient(app, headers={"Authorization": "Bearer " + _connection(
        kim["account"].id, ("contacts.read", "contacts.write"), [kim["home"]])})
    listed = {}
    for label, dav in (("password", by_password), ("reader", reader), ("writer", writer)):
        answer = dav.request("PROPFIND", home, headers={"Depth": "1"})
        assert answer.status_code == 207, (label, answer.text)
        listed[label] = (kim["home"] in answer.text, kim["work"] in answer.text)
    assert listed == {"password": (True, False), "reader": (True, False), "writer": (True, False)}
    card = f"{home}{kim['home']}/ida.vcf"
    headers = {"Content-Type": "text/vcard", "If-None-Match": "*"}
    assert reader.request("PUT", card, content=CARD.encode(), headers=headers).status_code == 403
    assert writer.request("PUT", card, content=CARD.encode(), headers=headers).status_code == 201
    other = f"{home}{kim['work']}/ida.vcf"
    assert writer.request("PUT", other, content=CARD.encode(), headers=headers).status_code == 404
    birthdays_only = TestClient(app, headers={"Authorization": "Bearer " + _connection(
        kim["account"].id, ("birthdays.read",), None, partner="nextime")})
    assert birthdays_only.request("PROPFIND", home, headers={"Depth": "0"}).status_code == 403
    assert TestClient(app, headers={"Authorization": "Bearer nfv_nothing"}).request(
        "PROPFIND", home, headers={"Depth": "0"}).status_code == 401
    assert by_password.request("PROPFIND", home, headers={"Depth": "1"}).status_code == 207


def test_the_birthday_calendar_opens_with_a_connection_as_with_its_address(client: TestClient,
                                                                         kim: dict[str, Any]) -> None:
    """V18, V1 8a: nextime gets the same calendar with the token of its connection as at the secret address, narrowed
    to the books it was given; without ``birthdays.read`` nothing. The secret address stays."""
    with new_client(kim["account"]) as browser:
        feed = browser.put("/api/folk/feed", json={"on": True, "age": True}).json()
    by_address = TestClient(app).get(feed["url"].split("testserver", 1)[1])
    whole = _connection(kim["account"].id, ("birthdays.read", "contacts.read"), None, partner="nextime")
    by_token = _get(client, "/api/v1/birthdays.ics", whole)
    assert by_address.status_code == by_token.status_code == 200
    assert by_token.headers["content-type"].startswith("text/calendar")
    events = [line for line in by_address.text.splitlines() if line.startswith("SUMMARY:")]
    assert sorted(events) == sorted(line for line in by_token.text.splitlines() if line.startswith("SUMMARY:"))
    assert any("Ada" in line for line in events) and any("Bea" in line for line in events)
    with SessionLocal() as db:
        store = VerbindenStore(db)
        store.remove(store.connection(kim["account"].id, "nextime").id)
        store.commit()
    narrow = _connection(kim["account"].id, ("birthdays.read",), [kim["home"]], partner="nextime")
    some = _get(client, "/api/v1/birthdays.ics", narrow).text
    assert "Ada" in some and "Bea" not in some
    refused = _get(client, "/api/v1/birthdays.ics",
                   _connection(kim["account"].id, ("contacts.read",), None, partner="nexdiary"))
    assert refused.status_code == 403 and refused.json()["detail"]["code"] == "purpose_missing"
    assert TestClient(app).get(feed["url"].split("testserver", 1)[1]).status_code == 200


@pytest.mark.parametrize("partner", ["nextime", "nexdiary"])
def test_partners_find_people_in_the_contacts(client: TestClient, kim: dict[str, Any], partner: str) -> None:
    """V19, Teil B: nextime finds participants for an event and nexdiary people for an entry in the contacts
    (``contacts.read``, only the books given): by name or mail address, with what they need (names, mail addresses);
    neither may change a contact or read the birthdays through it."""
    with SessionLocal() as db:
        me = db.get(Account, kim["account"].id)
        assert me is not None
        folk.create_contact(db, me, kim["home"], {"fields": {
            "given": "Cleo", "family": "Example", "emails": [{"kind": "home", "value": "cleo@example.com"}]}})
    grants = ("birthdays.read", "contacts.read") if partner == "nextime" else ("contacts.read",)
    token = _connection(kim["account"].id, grants, [kim["home"]], partner=partner)
    for words in ("cleo", "cleo@example"):
        found = _get(client, f"/api/v1/contacts?q={words}", token).json()["contacts"]
        assert [(c["fields"]["given"], [m["value"] for m in c["fields"]["emails"]]) for c in found] == [
            ("Cleo", ["cleo@example.com"])], words
    assert _get(client, "/api/v1/contacts?q=bea", token).json()["contacts"] == []
    refused = client.post("/api/v1/contacts", json={"book": kim["home"], "fields": {"given": "Eve"}},
                          headers={"Authorization": f"Bearer {token}"})
    assert refused.status_code == 403 and refused.json()["detail"]["code"] == "purpose_missing"


@pytest.mark.parametrize("partner", ["nextime", "nexdiary"])
def test_people_give_only_id_name_and_mail_addresses(client: TestClient, kim: dict[str, Any], partner: str) -> None:
    """V29, verbinden 0.1.3: ``people.read`` for participants and people: only id, name and mail addresses, only the
    books given; it opens nothing more of the contacts; a connection without a reading purpose gets 403."""
    with SessionLocal() as db:
        me = db.get(Account, kim["account"].id)
        assert me is not None
        cleo = folk.create_contact(db, me, kim["home"], {"fields": {
            "given": "Cleo", "family": "Example", "note": "private", "birthday": "1990-05-06",
            "emails": [{"kind": "home", "value": "cleo@example.com"}],
            "phones": [{"kind": "mobile", "value": "+49 30 1234567"}]}})
    token = _connection(kim["account"].id, ("people.read",), [kim["home"]], partner=partner)
    older = _connection(kim["account"].id, ("contacts.read",), [kim["home"]],
                        partner="nexmail")  # as a connection made before verbinden 0.1.3 (contacts.read) goes on
    assert _get(client, "/api/v1/people?q=cleo", older).json()["people"][0]["id"] == cleo.id
    assert _get(client, "/api/v1/contacts", token).status_code == 403
    for words in ("cleo", "CLEO@EXAMPLE"):
        answer = _get(client, f"/api/v1/people?q={words}", token).json()
        assert answer == {"people": [{"id": cleo.id, "name": "Cleo Example", "emails": ["cleo@example.com"]}],
                          "more": False}, words
    assert _get(client, "/api/v1/people?q=bea", token).json()["people"] == []
    assert _get(client, "/api/v1/people?q=", token).status_code == 422
    other = _connection(kim["account"].id, ("birthdays.read",), None, partner="nextime" if partner == "nexdiary"
                        else "nexdiary")
    refused = _get(client, "/api/v1/people?q=cleo", other)
    assert refused.status_code == 403 and refused.json()["detail"]["code"] == "purpose_missing"


def test_the_contacts_page_hears_whether_nextime_takes_the_birthdays(client: TestClient, kim: dict[str, Any]) -> None:
    """N10: ``GET /api/folk`` says whether a connection with nextime reads the birthdays here (as the card "nextime"
    shows it), and whether the calendar's titles carry the age."""
    with new_client(kim["account"]) as browser:
        assert browser.get("/api/folk").json()["nextime"] == {"connected": False, "age": True}
        _connection(kim["account"].id, ("birthdays.read",), None, partner="nexdiary")
        assert browser.get("/api/folk").json()["nextime"]["connected"] is False
        _connection(kim["account"].id, ("people.read",), None, partner="nextime")
        assert browser.get("/api/folk").json()["nextime"]["connected"] is False
        with SessionLocal() as db:
            store = VerbindenStore(db)
            store.remove(store.connection(kim["account"].id, "nextime").id)
            store.commit()
        _connection(kim["account"].id, ("birthdays.read", "people.read"), [kim["home"]], partner="nextime")
        assert browser.get("/api/folk").json()["nextime"] == {"connected": True, "age": True}
        assert browser.put("/api/folk/feed", json={"on": True, "age": False}).status_code == 200
        assert browser.get("/api/folk").json()["nextime"] == {"connected": True, "age": False}
        with SessionLocal() as db:
            store = VerbindenStore(db)
            connection = store.connection(kim["account"].id, "nextime")
            for state, standing in (("unreachable", True), ("refused", False), ("off", False)):
                store.save(replace(connection, state=state))
                store.commit()
                assert browser.get("/api/folk").json()["nextime"]["connected"] is standing, state


def test_the_box_in_the_card_and_the_older_setting_are_one_value(client: TestClient, operator: Account) -> None:
    """verbinden 0.1.4 (V36): "Verbindungen ins eigene Netz" in the card "Andere nex-Apps" writes the setting that
    ``PUT /api/settings`` (``connections_local_network``) wrote before; both ways show the same value."""
    assert client.get("/api/connect/admin").json()["local"] is False
    assert client.get("/api/settings").json()["connections_local_network"] is False
    assert client.put("/api/connect/admin", json={"local": True}).json()["local"] is True
    assert client.get("/api/settings").json()["connections_local_network"] is True
    with SessionLocal() as db:
        assert VerbindenStore(db).local_allowed() is True
    assert client.put("/api/settings", json={"connections_local_network": False}).status_code == 200
    assert client.get("/api/connect/admin").json()["local"] is False
