"""nexfolk's AI tools (MCP, ``services/mcp.py``): the cases the module's contract tests leave to the app.

Each tool sees only what the account sees, and only the address books its key is limited to; a contact elsewhere
answers "Not found." like one that is not there. A key of level ``read`` has no changing tool, and a book shared for
reading takes no change. The tools go through the same services as the pages (the phones learn every change). A
blocked account's connected programs end and its keys rest (E41, E42). The log names the tool, never what was asked.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
from typing import Any
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.models import Account, ApiToken
from app.models_folk import AddressBook, CardChange, Contact
from app.services import accounts, folk, settings_service

from .conftest import make_account, new_client
from .test_settings import smtp  # noqa: F401  (the fixture)

REDIRECT = "http://127.0.0.1:33418/callback"


def _switch_on() -> None:
    with SessionLocal() as db:
        settings_service.save(db, {"mcp_enabled": True})


def _key(browser: TestClient, *, right: str = "write", areas: Any = "all") -> str:
    made = browser.post("/api/connections/keys", json={"kind": "mcp", "name": "Probe", "right": right, "areas": areas})
    assert made.status_code == 201, made.text
    return str(made.json()["secret"])


def _rpc(client: TestClient, secret: str, method: str, params: dict[str, Any] | None = None) -> Any:
    return client.post("/api/mcp", json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}},
                       headers={"Authorization": f"Bearer {secret}"})


def _call(client: TestClient, secret: str, name: str, **args: Any) -> dict[str, Any]:
    answer = _rpc(client, secret, "tools/call", {"name": name, "arguments": args})
    assert answer.status_code == 200, answer.text
    return answer.json()["result"]


def _names(client: TestClient, secret: str) -> set[str]:
    return {tool["name"] for tool in _rpc(client, secret, "tools/list").json()["result"]["tools"]}


@pytest.fixture
def family() -> dict[str, Any]:
    """Kim with two books (Family, Work), each with a contact, and a book Hollis shares with Kim for reading only."""
    _switch_on()
    kim, hollis = make_account("kim"), make_account("hollis")
    with SessionLocal() as db:
        me, other = db.get(Account, kim.id), db.get(Account, hollis.id)
        assert me is not None and other is not None
        home = folk.create_book(db, me, "Family", "#8a4f7d")
        work = folk.create_book(db, me, "Work", "#8a4f7d")
        theirs = folk.create_book(db, other, "Neighbours", "#8a4f7d")
        folk.grant(db, theirs.id, me.id, "read")
        db.commit()
        mum = folk.create_contact(db, me, home.id, {"fields": {
            "given": "Ada", "family": "Example", "birthday": "1960-01-02",
            "emails": [{"kind": "home", "value": "ada@example.com"}]}})
        boss = folk.create_contact(db, me, work.id, {"fields": {"given": "Bea", "family": "Boss"}})
        neighbour = folk.create_contact(db, other, theirs.id, {"fields": {"given": "Cy", "family": "Next"}})
        label = folk.create_label(db, me, "Close", "#8a4f7d")
        return {"kim": kim, "home": home.id, "work": work.id, "theirs": theirs.id, "mum": mum.id, "boss": boss.id,
                "neighbour": neighbour.id, "label": label.id}


def test_a_key_limited_to_a_book_reaches_nothing_else(client: TestClient, family: dict[str, Any]) -> None:
    with new_client(family["kim"]) as browser:
        secret = _key(browser, areas=[family["home"]])
    books = _call(client, secret, "list_address_books")["structuredContent"]["address_books"]
    assert [book["id"] for book in books] == [family["home"]]
    found = _call(client, secret, "search_contacts")["structuredContent"]["contacts"]
    assert [contact["id"] for contact in found] == [family["mum"]]
    assert _call(client, secret, "read_contact", contact_id=family["mum"])["structuredContent"]["name"] == "Ada Example"
    for name, args in (
        ("read_contact", {"contact_id": family["boss"]}),
        ("read_contact", {"contact_id": family["neighbour"]}),
        ("update_contact", {"contact_id": family["boss"], "given": "Bob"}),
        ("set_labels", {"contact_id": family["boss"], "labels": [family["label"]]}),
        ("trash_contact", {"contact_id": family["boss"]}),
        ("merge_contacts", {"keep_id": family["mum"], "drop_id": family["boss"]}),
        ("create_contact", {"book_id": family["work"], "given": "Dee"}),
        ("search_contacts", {"book_id": family["work"]}),
    ):
        answer = _call(client, secret, name, **args)
        assert answer["isError"] and answer["content"][0]["text"] == "Not found.", (name, answer)
    with SessionLocal() as db:
        boss = db.get(Contact, family["boss"])
        assert boss is not None and boss.deleted_at is None and boss.fields["given"] == "Bea"


def test_the_whole_account_but_never_more(client: TestClient, family: dict[str, Any]) -> None:
    with new_client(family["kim"]) as browser:
        secret = _key(browser)
    books = {book["id"]: book for book in _call(client, secret, "list_address_books")["structuredContent"]
             ["address_books"]}
    assert set(books) == {family["home"], family["work"], family["theirs"]}
    assert books[family["theirs"]]["right"] == "read"
    # Since 0.3.0 also in the names of the shared module teilen; ``right`` stays as it was for programs of before.
    assert (books[family["theirs"]]["level"], books[family["home"]]["level"]) == ("read", "owner")
    assert books[family["home"]]["right"] == "own"
    found = {contact["id"] for contact in _call(client, secret, "search_contacts", query="e")["structuredContent"]
             ["contacts"]}
    assert family["neighbour"] in found
    stranger = make_account("stranger")
    with new_client(stranger) as browser:
        other = _key(browser)
    assert _call(client, other, "read_contact", contact_id=family["mum"])["content"][0]["text"] == "Not found."
    assert _call(client, other, "search_contacts")["structuredContent"]["contacts"] == []
    assert _call(client, other, "upcoming_birthdays", days=366)["structuredContent"]["occasions"] == []


def test_a_read_key_has_no_changing_tool_and_a_shared_book_for_reading_takes_no_change(
    client: TestClient, family: dict[str, Any]
) -> None:
    with new_client(family["kim"]) as browser:
        reader, writer = _key(browser, right="read"), _key(browser)
    assert _names(client, reader) == {"list_address_books", "search_contacts", "read_contact", "contact_photo",
                                       "upcoming_birthdays", "list_labels", "request_status"}
    answer = _call(client, reader, "create_contact", given="Eve")
    assert answer["isError"] and answer["content"][0]["text"] == "No tool called 'create_contact'."
    refused = _call(client, writer, "update_contact", contact_id=family["neighbour"], given="Changed")
    assert refused["isError"] and refused["content"][0]["text"] == "You may only read this address book."
    refused = _call(client, writer, "trash_contact", contact_id=family["neighbour"])
    assert refused["isError"]
    with SessionLocal() as db:
        neighbour = db.get(Contact, family["neighbour"])
        assert neighbour is not None and neighbour.deleted_at is None and neighbour.fields["given"] == "Cy"


def test_changes_go_through_the_services_the_phones_learn_them(client: TestClient, family: dict[str, Any]) -> None:
    with new_client(family["kim"]) as browser:
        secret = _key(browser)
    with SessionLocal() as db:
        settings = db.get(Account, family["kim"].id)
        assert settings is not None
        folk.set_default_book(db, settings, family["work"])
    made = _call(client, secret, "create_contact", given="Fay", family="New",
                 phones=[{"kind": "mobile", "value": "+49 30 1234567"}])["structuredContent"]
    assert made["book_id"] == family["work"] and made["fields"]["phones"][0]["value"] == "+49 30 1234567"
    read = _call(client, secret, "read_contact", contact_id=family["mum"])["structuredContent"]
    changed = _call(client, secret, "update_contact", contact_id=family["mum"], etag=read["etag"],
                    title="Dr.")["structuredContent"]
    # Only the field named changes; the rest of the card stays.
    assert changed["fields"]["title"] == "Dr." and changed["fields"]["emails"] == read["fields"]["emails"]
    assert changed["fields"]["birthday"] == "1960-01-02"
    stale = _call(client, secret, "update_contact", contact_id=family["mum"], etag=read["etag"], title="Prof.")
    assert stale["isError"] and stale["content"][0]["text"] == "Somebody changed this contact in the meantime."
    with SessionLocal() as db:
        book = db.get(AddressBook, family["home"])
        assert book is not None and book.revision >= 2
        assert db.query(CardChange).filter_by(book_id=family["home"]).count() >= 2
        mum = db.get(Contact, family["mum"])
        assert mum is not None and "TITLE:Dr." in mum.vcard


def test_labels_trash_and_merge(client: TestClient, family: dict[str, Any]) -> None:
    with new_client(family["kim"]) as browser:
        secret = _key(browser)
    labelled = _call(client, secret, "set_labels", contact_id=family["mum"], labels=[family["label"]])
    assert labelled["structuredContent"]["personal"]["labels"] == [family["label"]]
    found = _call(client, secret, "search_contacts", label_id=family["label"])["structuredContent"]["contacts"]
    assert [contact["id"] for contact in found] == [family["mum"]]
    assert _call(client, secret, "set_labels", contact_id=family["mum"], labels=["no-such-label"])["isError"]
    assert _call(client, secret, "set_labels", contact_id=family["mum"], labels=[])["structuredContent"][
        "personal"]["labels"] == []
    assert _call(client, secret, "list_labels")["structuredContent"]["labels"][0]["name"] == "Close"
    merged = _call(client, secret, "merge_contacts", keep_id=family["mum"], drop_id=family["boss"])
    assert not merged["isError"], merged
    trashed = _call(client, secret, "trash_contact", contact_id=family["mum"])["structuredContent"]
    assert trashed == {"id": family["mum"], "trashed": True, "days": folk.TRASH_DAYS}
    with SessionLocal() as db:
        for contact_id in (family["mum"], family["boss"]):
            gone = db.get(Contact, contact_id)
            assert gone is not None and gone.deleted_at is not None, contact_id


def test_search_pages_past_a_hundred(client: TestClient, family: dict[str, Any]) -> None:
    """search_contacts gives at most 100 at once; 'offset' reads the rest, 'more' and 'total' say how many are left."""
    with SessionLocal() as db:
        me = db.get(Account, family["kim"].id)
        assert me is not None
        for number in range(130):
            folk.create_contact(db, me, family["home"], {"fields": {"given": f"Person {number:03d}"}})
    with new_client(family["kim"]) as browser:
        secret = _key(browser)
    first = _call(client, secret, "search_contacts", book_id=family["home"], limit=100)["structuredContent"]
    assert len(first["contacts"]) == 100 and first["more"] and first["total"] == 131
    rest = _call(client, secret, "search_contacts", book_id=family["home"], limit=100,
                 offset=100)["structuredContent"]
    assert len(rest["contacts"]) == 31 and not rest["more"] and rest["total"] == 131
    seen = {contact["id"] for contact in first["contacts"] + rest["contacts"]}
    assert len(seen) == 131 and family["mum"] in seen


def test_a_photo_comes_as_a_small_square_jpeg_with_its_tag(client: TestClient, family: dict[str, Any]) -> None:
    """contact_photo draws the photo anew at the size asked (256 unless named) with the tag search_contacts names;
    a contact without a photo says so, one out of the key's reach is "Not found."."""
    import io

    from PIL import Image

    out = io.BytesIO()
    Image.new("RGB", (900, 600), (138, 79, 125)).save(out, "JPEG")
    with SessionLocal() as db:
        me = db.get(Account, family["kim"].id)
        assert me is not None
        folk.set_photo(db, me, family["mum"], out.getvalue())
    with new_client(family["kim"]) as browser:
        secret = _key(browser)
        limited = _key(browser, areas=[family["work"]])
    found = _call(client, secret, "search_contacts", query="Ada")["structuredContent"]["contacts"][0]
    boss = _call(client, secret, "search_contacts", query="Bea")["structuredContent"]["contacts"][0]
    assert found["photo"] and boss["photo"] is None
    answer = _call(client, secret, "contact_photo", contact_id=family["mum"], size=96)
    assert not answer["isError"] and answer["structuredContent"]["type"] == "image/jpeg"
    assert answer["structuredContent"]["tag"] == found["photo"]
    with Image.open(io.BytesIO(base64.b64decode(answer["structuredContent"]["data"]))) as picture:
        assert picture.format == "JPEG" and picture.size == (96, 96)
    whole = _call(client, secret, "contact_photo", contact_id=family["mum"])["structuredContent"]
    with Image.open(io.BytesIO(base64.b64decode(whole["data"]))) as picture:
        assert picture.size == (256, 256)
    none = _call(client, secret, "contact_photo", contact_id=family["boss"])
    assert none["isError"] and none["content"][0]["text"] == "This contact has no photo."
    away = _call(client, limited, "contact_photo", contact_id=family["mum"])
    assert away["isError"] and away["content"][0]["text"] == "Not found."


def test_upcoming_birthdays_name_the_age(client: TestClient, family: dict[str, Any]) -> None:
    with new_client(family["kim"]) as browser:
        secret = _key(browser)
    found = _call(client, secret, "upcoming_birthdays", days=366)["structuredContent"]
    ada = [occasion for occasion in found["occasions"] if occasion["contact_id"] == family["mum"]]
    assert len(ada) == 1 and ada[0]["kind"] == "birthday" and ada[0]["years"] >= 66


def test_the_log_names_the_tool_never_what_was_asked(client: TestClient, family: dict[str, Any],
                                                    caplog: pytest.LogCaptureFixture) -> None:
    with new_client(family["kim"]) as browser:
        secret = _key(browser)
    caplog.set_level("DEBUG")
    _call(client, secret, "search_contacts", query="Example")
    _call(client, secret, "create_contact", given="Zelda", family="Secretname")
    logged = caplog.text
    assert "search_contacts" in logged and "create_contact" in logged
    assert "Secretname" not in logged and "Example" not in logged and secret not in logged


def _pkce() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return verifier, base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def _connect(client: TestClient, browser: TestClient) -> str:
    """A program registers, the account agrees, the code is traded: the program's access token."""
    client_id = client.post("/api/oauth/register",
                            json={"client_name": "Probe", "redirect_uris": [REDIRECT]}).json()["client_id"]
    verifier, challenge = _pkce()
    params = {"client_id": client_id, "redirect_uri": REDIRECT, "response_type": "code", "code_challenge": challenge,
              "code_challenge_method": "S256", "state": "s"}
    assert browser.get("/api/oauth/authorize", params=params).status_code == 200
    redirect = browser.post("/api/oauth/authorize", json={**params, "allow": True}).json()["redirect"]
    code = parse_qs(urlsplit(redirect).query)["code"][0]
    traded = client.post("/api/oauth/token", data={"grant_type": "authorization_code", "code": code,
                                                    "redirect_uri": REDIRECT, "client_id": client_id,
                                                    "code_verifier": verifier})
    assert traded.status_code == 200, traded.text
    return str(traded.json()["access_token"])


def test_blocking_ends_the_programs_and_lets_the_keys_rest(client: TestClient, family: dict[str, Any]) -> None:
    """E41, E42: the MCP key made by hand rests while the account is blocked and works again after; the program that
    connected by OAuth ends with the sessions and devices and has to connect anew."""
    kim = family["kim"]
    with new_client(kim) as browser:
        secret = _key(browser)
        program = _connect(client, browser)
    assert _rpc(client, secret, "ping").status_code == 200 and _rpc(client, program, "ping").status_code == 200
    with SessionLocal() as db:
        accounts.block(db, db.get(Account, kim.id))
    assert _rpc(client, secret, "ping").status_code == 401 and _rpc(client, program, "ping").status_code == 401
    with SessionLocal() as db:
        accounts.unblock(db, db.get(Account, kim.id))
        programs = db.query(ApiToken).filter(ApiToken.account_id == kim.id, ApiToken.client_id.is_not(None)).count()
    assert _rpc(client, secret, "ping").status_code == 200
    assert _rpc(client, program, "ping").status_code == 401 and programs == 0


def test_mcp_is_off_until_the_operator_switches_it_on(client: TestClient, operator: Account) -> None:
    """Decision 5 for an app new to MCP: off, and then the endpoint is not there (404) and no MCP key is made."""
    with SessionLocal() as db:
        assert settings_service.get(db, "mcp_enabled") is False
    answer = client.post("/api/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "ping"},
                         headers={"Authorization": "Bearer nf_mcp_x"})
    assert answer.status_code == 404
    refused = client.post("/api/connections/keys", json={"kind": "mcp", "name": "Probe"})
    assert refused.status_code == 403 and refused.json()["detail"]["code"] == "mcp_off"
    assert client.put("/api/connections/interfaces", json={"mcp": True}).json()["mcp"] is True
    assert client.post("/api/connections/keys", json={"kind": "mcp", "name": "Probe"}).status_code == 201


def test_a_request_waiting_for_the_yes_goes_to_the_account_by_mail(client: TestClient, operator: Account,
                                                                   family: dict[str, Any], smtp: Any) -> None:  # noqa: F811
    """MCP 14: nexfolk has no bell, so "Ein Programm wartet auf dein Ja" comes by mail (the shared module post), in the
    account's language, with the program, the tool's line (as the bell and the request page show it) and the request's
    page; never the arguments themselves."""
    from app.services import post_store

    from .test_settings import MAIL

    assert client.put("/api/settings", json={**MAIL, "public_url": "https://folk.example.com"}).status_code == 200
    with SessionLocal() as db:
        row = db.get(Account, family["kim"].id)
        assert row is not None
        row.email, row.email_confirmed, row.language = "kim@example.com", True, "en"
        db.commit()
    with new_client(family["kim"]) as browser:
        made = browser.post("/api/connections/keys", json={"kind": "mcp", "name": "Notebook", "right": "write"})
        key = made.json()
        rights = browser.put(f"/api/connections/mcp/keys/{key['key']['id']}/rights", json={"rights": {"create_contact": "ask"}})
        assert rights.status_code == 200, rights.text
    waiting = _call(client, key["secret"], "create_contact", given="Zelda", family="Secretname")["structuredContent"]
    assert waiting["status"] == "waiting"
    post_store.run_due()
    message = smtp.sent[-1]
    assert message["To"] == "kim@example.com" and message["Subject"] == "A program is waiting for your yes"
    body = message.get_body(("plain",)).get_content() if message.is_multipart() else message.get_content()
    assert "Notebook" in body and f"https://folk.example.com/mcp/requests/{waiting['request']}" in body
    assert "Add the contact “Zelda Secretname”" in body and '"family"' not in body


@pytest.mark.parametrize(("language", "lines"), [
    ("de", ("Kontakt „Ada Example“ ändern", "Kontakt „Ada Example“ in den Papierkorb legen",
            "Kontakt „Bea Boss“ mit „Ada Example“ zusammenführen", "Kontakt „Fay New“ in „Work“ anlegen",
            "Etiketten von „Ada Example“ setzen")),
    ("en", ("Change the contact “Ada Example”", "Move the contact “Ada Example” into the trash",
            "Merge the contact “Bea Boss” into “Ada Example”", "Add the contact “Fay New” to “Work”",
            "Set the labels of “Ada Example”")),
])
def test_a_request_says_what_it_asks_in_the_accounts_words(client: TestClient, family: dict[str, Any], language: str,
                                                           lines: tuple[str, ...]) -> None:
    """The line of a request (request page, "Wartende Rückfragen", mail) in the account's language and with the names
    of the contacts and the address book, never their ids."""
    with SessionLocal() as db:
        row = db.get(Account, family["kim"].id)
        assert row is not None
        row.language = language
        db.commit()
    with new_client(family["kim"]) as browser:
        made = browser.post("/api/connections/keys", json={"kind": "mcp", "name": "Notebook", "right": "write"}).json()
        names = ("update_contact", "trash_contact", "merge_contacts", "create_contact", "set_labels")
        assert browser.put(f"/api/connections/mcp/keys/{made['key']['id']}/rights",
                           json={"rights": dict.fromkeys(names, "ask")}).status_code == 200
        calls = (
            ("update_contact", {"contact_id": family["mum"], "title": "Dr."}),
            ("trash_contact", {"contact_id": family["mum"]}),
            ("merge_contacts", {"keep_id": family["mum"], "drop_id": family["boss"]}),
            ("create_contact", {"given": "Fay", "family": "New", "book_id": family["work"]}),
            ("set_labels", {"contact_id": family["mum"], "labels": []}),
        )
        for name, args in calls:
            assert _call(client, made["secret"], name, **args)["structuredContent"]["status"] == "waiting"
        waiting = browser.get("/api/connections/mcp/requests", params={"status": "waiting"}).json()
    summaries = {entry["tool"]: entry["summary"] for entry in waiting}
    assert tuple(summaries[name] for name, _ in calls) == lines
    for summary in summaries.values():
        assert family["mum"] not in summary and family["boss"] not in summary
