"""The address books for phones: devices, the setup link and profile, and the CardDAV server under /dav/."""

from __future__ import annotations

import base64

from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.main import app
from app.models import Account
from app.models_folk import Contact

from .conftest import make_account, new_client

PF = (
    '<d:propfind xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav" xmlns:cs="http://calendarserver.org/ns/">'
    "<d:prop><d:current-user-principal/><card:addressbook-home-set/><d:displayname/><d:resourcetype/>"
    "<cs:getctag/><d:sync-token/><d:current-user-privilege-set/><d:getetag/></d:prop></d:propfind>"
)
SYNC = (
    '<d:sync-collection xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav"><d:sync-token>{}</d:sync-token>'
    "<d:sync-level>1</d:sync-level><d:prop><d:getetag/><card:address-data/></d:prop></d:sync-collection>"
)
# What an iPhone sends for a new contact, with Apple's own lines.
IPHONE_NEW = (
    "BEGIN:VCARD\r\nVERSION:3.0\r\nPRODID:-//Apple Inc.//iOS 27.3//EN\r\nN:Phone;Ida;;;\r\nFN:Ida Phone\r\n"
    "TEL;type=CELL;type=VOICE;type=pref:0170 555 1234\r\nitem1.X-ADDRESSING-GRAMMAR:abc\r\n"
    "BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-02\r\nUID:A1B32251-9435-40C6-93C1-200EA8BBA4F8\r\nEND:VCARD\r\n"
)


def _book(client: TestClient, name: str) -> str:
    return client.post("/api/books", json={"name": name}).json()["id"]


def _device(client: TestClient, books: list[str] | None = None) -> dict:
    answer = client.post("/api/devices", json={"name": "iPhone von Tester", "books": books})
    assert answer.status_code == 201, answer.text
    return answer.json()


def _phone(user: str, password: str) -> TestClient:
    auth = base64.b64encode(f"{user}:{password}".encode()).decode()
    return TestClient(
        app,
        base_url="http://testserver",
        headers={"Authorization": "Basic " + auth, "User-Agent": "iOS/27.3 (24C5037i) dataaccessd/1.0"},
    )


def _dav(phone: TestClient, method: str, path: str, body: str = "", **headers: str):
    return phone.request(method, path, content=body.encode(), headers=headers, follow_redirects=False)


def test_a_phone_finds_its_books_from_the_root(client: TestClient, operator: Account) -> None:
    family, private = _book(client, "Familie"), _book(client, "Privat")
    made = _device(client)
    phone = _phone("tester", made["password"])
    assert _dav(phone, "PROPFIND", "/.well-known/carddav").status_code == 301
    root = _dav(phone, "PROPFIND", "/dav/", PF, Depth="0")
    assert root.status_code == 207 and "/dav/principals/tester/" in root.text
    principal = _dav(phone, "PROPFIND", "/dav/principals/tester/", PF, Depth="0")
    assert "/dav/books/tester/" in principal.text
    home = _dav(phone, "PROPFIND", "/dav/books/tester/", PF, Depth="1")
    assert f"/dav/books/tester/{family}/" in home.text and f"/dav/books/tester/{private}/" in home.text
    assert "Familie" in home.text and "write-content" in home.text
    # Another account's name opens nothing.
    assert _dav(phone, "PROPFIND", "/dav/books/someone/", PF, Depth="1").status_code == 404


def test_one_account_per_book_for_the_iphone(client: TestClient, operator: Account) -> None:
    family, private = _book(client, "Familie"), _book(client, "Privat")
    made = _device(client)
    profile = client.get(f"/api/device-setup/{made['code']}/profile")
    assert profile.headers["content-type"] == "application/x-apple-aspen-config"
    assert profile.text.count("com.apple.carddav.account") == 2
    assert f"tester+{family[:8]}" in profile.text and f"tester+{private[:8]}" in profile.text
    one = _phone(f"tester+{family[:8]}", made["password"])
    root = _dav(one, "PROPFIND", "/dav/", PF, Depth="0")
    assert f"/dav/principals/tester+{family[:8]}/" in root.text
    home = _dav(one, "PROPFIND", f"/dav/books/tester+{family[:8]}/", PF, Depth="1")
    assert family in home.text and private not in home.text


def test_a_device_gets_only_its_books(client: TestClient, operator: Account) -> None:
    family, private = _book(client, "Familie"), _book(client, "Privat")
    made = _device(client, [family])
    phone = _phone("tester", made["password"])
    home = _dav(phone, "PROPFIND", "/dav/books/tester/", PF, Depth="1")
    assert family in home.text and private not in home.text
    assert _dav(phone, "PROPFIND", f"/dav/books/tester/{private}/", PF, Depth="0").status_code == 404


def test_changes_in_both_directions_with_sync_tokens(client: TestClient, operator: Account) -> None:
    family = _book(client, "Familie")
    contact = client.post(
        "/api/contacts", json={"book": family, "fields": {"given": "Ruth", "family": "Hollis", "note": "eins"}}
    ).json()
    made = _device(client)
    phone = _phone("tester", made["password"])
    base = f"/dav/books/tester/{family}/"
    first = _dav(phone, "REPORT", base, SYNC.format(""))
    assert first.status_code == 207 and first.text.count("BEGIN:VCARD") == 1 and "Ruth" in first.text
    token = first.text.split("<d:sync-token>")[1].split("<")[0]
    # Nothing changed: nothing comes.
    assert "BEGIN:VCARD" not in _dav(phone, "REPORT", base, SYNC.format(token)).text
    # Changed in the browser: the phone gets it.
    client.patch(
        f"/api/contacts/{contact['id']}", json={"fields": {"given": "Ruth", "family": "Hollis", "note": "zwei"}}
    )
    delta = _dav(phone, "REPORT", base, SYNC.format(token))
    assert "NOTE:zwei" in delta.text
    token = delta.text.split("<d:sync-token>")[1].split("<")[0]
    # Made on the phone: it is in nexfolk, marked as new from the phone, with Apple's lines kept.
    made_card = _dav(phone, "PUT", base + "ida.vcf", IPHONE_NEW, **{"If-None-Match": "*", "Content-Type": "text/vcard"})
    assert made_card.status_code == 201 and made_card.headers["etag"]
    state = client.get("/api/folk").json()
    ida = next(c for c in state["contacts"] if c["fields"]["given"] == "Ida")
    assert ida["from_device"] == "iPhone von Tester" and ida["fields"]["birthday"] == "--04-02"
    assert ida["fields"]["phones"] == [{"kind": "mobile", "value": "0170 555 1234"}]
    # A change in nexfolk keeps the phone's own lines.
    client.patch(f"/api/contacts/{ida['id']}", json={"fields": {**ida["fields"], "note": "aus nexfolk"}})
    card = _dav(phone, "GET", base + "ida.vcf")
    assert "item1.X-ADDRESSING-GRAMMAR:abc" in card.text and "NOTE:aus nexfolk" in card.text
    # Deleted in the browser: the phone hears it is gone.
    client.post("/api/contacts/delete", json={"ids": [contact["id"]]})
    delta = _dav(phone, "REPORT", base, SYNC.format(token))
    assert "404 Not Found" in delta.text
    # Deleted on the phone: into the trash.
    etag = card.headers["etag"]
    assert _dav(phone, "DELETE", base + "ida.vcf", **{"If-Match": etag}).status_code == 204
    assert [c["fields"]["given"] for c in client.get("/api/trash").json()["contacts"]] == ["Ida", "Ruth"]


def test_a_stale_change_and_a_broken_card_are_refused(client: TestClient, operator: Account) -> None:
    family = _book(client, "Familie")
    phone = _phone("tester", _device(client)["password"])
    base = f"/dav/books/tester/{family}/"
    assert _dav(phone, "PUT", base + "x.vcf", IPHONE_NEW).status_code == 201
    assert _dav(phone, "PUT", base + "x.vcf", IPHONE_NEW, **{"If-Match": '"old"'}).status_code == 412
    assert _dav(phone, "PUT", base + "x.vcf", IPHONE_NEW, **{"If-None-Match": "*"}).status_code == 412
    assert _dav(phone, "PUT", base + "y.vcf", "not a card").status_code == 415
    assert _dav(phone, "REPORT", base, SYNC.format("urn:x-nexfolk:sync:wrong:1:1")).status_code == 403


def test_a_book_shared_to_read_refuses_writes(client: TestClient, operator: Account) -> None:
    nora = make_account("nora")
    family = _book(client, "Familie")
    client.put(f"/api/books/{family}/shares/{nora.id}", json={"right": "read"})
    with new_client(nora) as other:
        made = other.post("/api/devices", json={"name": "Pixel"}).json()
    phone = _phone("nora", made["password"])
    home = _dav(phone, "PROPFIND", "/dav/books/nora/", PF, Depth="1")
    assert family in home.text
    assert _dav(phone, "PUT", f"/dav/books/nora/{family}/n.vcf", IPHONE_NEW).status_code == 403


def test_passwords_links_and_locking_out(client: TestClient, operator: Account) -> None:
    _book(client, "Familie")
    made = _device(client)
    assert _dav(_phone("tester", "wrong-password"), "PROPFIND", "/dav/", PF).status_code == 401
    assert _dav(_phone("someone", made["password"]), "PROPFIND", "/dav/", PF).status_code == 401
    page = client.get(f"/api/device-setup/{made['code']}").json()
    assert page["device"] == "iPhone von Tester" and page["books"][0]["name"] == "Familie"
    # The first sign-in spends the link.
    assert _dav(_phone("tester", made["password"]), "PROPFIND", "/dav/", PF).status_code == 207
    assert client.get(f"/api/device-setup/{made['code']}").status_code == 410
    listed = client.get("/api/devices").json()["devices"]
    assert listed[0]["client"] == "iPhone"
    assert client.delete(f"/api/devices/{listed[0]['id']}").status_code == 204
    assert _dav(_phone("tester", made["password"]), "PROPFIND", "/dav/", PF).status_code == 401


def test_only_over_https(client: TestClient, operator: Account, monkeypatch) -> None:
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "dav_allow_http", False)
    refused = client.post("/api/devices", json={"name": "iPhone"})
    assert refused.status_code == 409 and refused.json()["detail"]["code"] == "https_required"
    assert _dav(_phone("tester", "x"), "PROPFIND", "/dav/", PF).status_code == 403


def test_cards_made_on_a_phone_are_sorted_in(client: TestClient, operator: Account) -> None:
    family = _book(client, "Familie")
    phone = _phone("tester", _device(client)["password"])
    _dav(phone, "PUT", f"/dav/books/tester/{family}/ida.vcf", IPHONE_NEW)
    ida = client.get("/api/folk").json()["contacts"][0]
    assert client.post(f"/api/contacts/{ida['id']}/sorted").status_code == 204
    assert client.get("/api/folk").json()["contacts"][0]["from_device"] == ""
    with SessionLocal() as db:
        assert db.get(Contact, ida["id"]).resource == "ida.vcf"


def _certificate(tmp_path) -> tuple[str, str]:
    """A made-up CA and a server certificate signed by it, as fullchain.pem and privkey.pem."""
    from datetime import UTC, datetime, timedelta

    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID

    now = datetime.now(UTC)
    ca_key, key = ec.generate_private_key(ec.SECP256R1()), ec.generate_private_key(ec.SECP256R1())
    ca_name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Test CA")])
    ca = (
        x509.CertificateBuilder()
        .subject_name(ca_name)
        .issuer_name(ca_name)
        .public_key(ca_key.public_key())
        .serial_number(1)
        .not_valid_before(now)
        .not_valid_after(now + timedelta(days=1))
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(ca_key, hashes.SHA256())
    )
    leaf = (
        x509.CertificateBuilder()
        .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "contacts.example")]))
        .issuer_name(ca_name)
        .public_key(key.public_key())
        .serial_number(2)
        .not_valid_before(now)
        .not_valid_after(now + timedelta(days=1))
        .sign(ca_key, hashes.SHA256())
    )
    cert_file, key_file = tmp_path / "fullchain.pem", tmp_path / "privkey.pem"
    cert_file.write_bytes(leaf.public_bytes(serialization.Encoding.PEM) + ca.public_bytes(serialization.Encoding.PEM))
    key_file.write_bytes(
        key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    )
    return str(cert_file), str(key_file)


def test_the_profile_is_signed_with_the_operators_certificate(
    client: TestClient, operator: Account, monkeypatch, tmp_path
) -> None:
    from cryptography.hazmat.primitives.serialization import pkcs7

    from app.config import get_settings

    _book(client, "Familie")
    cert_file, key_file = _certificate(tmp_path)
    monkeypatch.setattr(get_settings(), "profile_cert_file", cert_file)
    monkeypatch.setattr(get_settings(), "profile_key_file", key_file)
    signed = client.get(f"/api/device-setup/{_device(client)['code']}/profile").content
    assert signed[:1] == b"\x30" and b"com.apple.carddav.account" in signed
    names = [c.subject.rfc4514_string() for c in pkcs7.load_der_pkcs7_certificates(signed)]
    assert "CN=contacts.example" in names and "CN=Test CA" in names
    # A certificate that cannot be read: the profile goes out unsigned, the setup does not break.
    monkeypatch.setattr(get_settings(), "profile_key_file", str(tmp_path / "missing.pem"))
    plain = client.get(f"/api/device-setup/{_device(client)['code']}/profile").content
    assert plain.startswith(b"<?xml")


def test_a_restored_backup_refuses_every_sync_token_of_before(tmp_path, client: TestClient, operator: Account) -> None:
    """The revisions start again from the backup's: a phone's token of before must not count, or it would miss
    whatever came after the restore up to its number."""
    import sqlite3
    from contextlib import closing

    from app.config import get_settings
    from app.models_folk import AddressBook
    from app.routers import dav
    from app.services import backup_hooks

    book = client.post("/api/books", json={"name": "Familie", "color": "#8a4f7d"}).json()["id"]
    with SessionLocal() as db:
        row = db.get(AddressBook, book)
        before = dav.sync_token(db, row)
        assert dav.read_token(db, row, before) == 0

    copy = tmp_path / "restored.db"
    with closing(sqlite3.connect(get_settings().database_path)) as source, closing(sqlite3.connect(copy)) as target:
        source.backup(target)
    backup_hooks._end_restored_sessions(copy)
    with closing(sqlite3.connect(copy)) as restored:
        assert restored.execute("SELECT value FROM settings WHERE key = 'sync_epoch'").fetchone() is None
    with closing(sqlite3.connect(get_settings().database_path)) as live:  # the restored database is the live one now
        live.execute("DELETE FROM settings WHERE key = 'sync_epoch'")
        live.commit()
    with SessionLocal() as db:
        row = db.get(AddressBook, book)
        assert dav.read_token(db, row, before) is None
        assert dav.sync_token(db, row) != before
