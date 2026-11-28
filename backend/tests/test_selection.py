"""What the page does with a selection of contacts and around it: copying, changing many at once, exporting the
chosen ones; the symbol of a book; the remembered view of the list."""

from __future__ import annotations

import base64

from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.models import Account
from app.models_folk import AddressBook, Contact
from app.services import folk, vcard

from .conftest import make_account, new_client
from .test_dav import SYNC, _dav, _device, _phone
from .test_readalong import BOOK, _connect, _sync

PHOTO = base64.b64encode(b"\xff\xd8\xff\xe0 not really a picture").decode("ascii")
# A card as an iPhone keeps it: Apple's own lines and a photo beside the standard fields.
APPLE = (
    "BEGIN:VCARD\r\nVERSION:3.0\r\nPRODID:-//Apple Inc.//iOS 27.3//EN\r\nN:Hollis;Ruth;;;\r\nFN:Ruth Hollis\r\n"
    "ORG:Hollis & Söhne;Einkauf\r\nTITLE:Leitung\r\nTEL;type=CELL;type=VOICE;type=pref:0170 555 1234\r\n"
    "item1.X-ADDRESSING-GRAMMAR:abc\r\nUID:A1B32251-9435-40C6-93C1-200EA8BBA4F8\r\n"
    f"PHOTO;ENCODING=b;TYPE=JPEG:{PHOTO}\r\nEND:VCARD\r\n"
)


def _book(client: TestClient, name: str = "Familie", **more) -> str:
    answer = client.post("/api/books", json={"name": name, **more})
    assert answer.status_code == 201, answer.text
    return answer.json()["id"]


def _contact(client: TestClient, book: str, given: str = "Ruth", **fields) -> dict:
    answer = client.post("/api/contacts", json={"book": book, "fields": {"given": given, **fields}})
    assert answer.status_code == 201, answer.text
    return answer.json()


def _apple(account: Account, book_id: str) -> str:
    """The iPhone's card in a book, as a phone would have put it there."""
    with SessionLocal() as db:
        book = db.get(AddressBook, book_id)
        contact, _ = folk.put_card(db, account, book, "ruth.vcf", APPLE, "iPhone", mark_new=False)
        return contact.id


def _card(contact_id: str) -> str:
    with SessionLocal() as db:
        return db.get(Contact, contact_id).vcard


def _lines(card: str, *besides: str) -> list[tuple]:
    """The lines of a card without its UID, its REV and the ones named, to compare two cards."""
    left = {"UID", "REV", *besides}
    return [(line.group, line.name, line.params, line.value) for line in vcard.parse(card)[0] if line.name not in left]


def _contacts(client: TestClient) -> dict[str, dict]:
    return {c["id"]: c for c in client.get("/api/folk").json()["contacts"]}


# ---- The symbol of a book ----


def test_a_book_has_a_symbol(client: TestClient, operator: Account) -> None:
    book = _book(client, icon="gift-box")
    plain = _book(client, "Privat")
    books = {b["id"]: b for b in client.get("/api/folk").json()["books"]}
    assert books[book]["icon"] == "gift-box" and books[plain]["icon"] == ""
    assert client.patch(f"/api/books/{plain}", json={"icon": "briefcase2"}).status_code == 204
    # Without the field the symbol stays; an empty one is the usual look again.
    assert client.patch(f"/api/books/{book}", json={"name": "Geschenke"}).status_code == 204
    books = {b["id"]: b for b in client.get("/api/folk").json()["books"]}
    assert books[plain]["icon"] == "briefcase2" and books[book]["icon"] == "gift-box"
    assert client.patch(f"/api/books/{book}", json={"icon": ""}).status_code == 204
    assert {b["id"]: b for b in client.get("/api/folk").json()["books"]}[book]["icon"] == ""


def test_a_symbol_is_a_plain_name(client: TestClient, operator: Account) -> None:
    book = _book(client)
    for wrong in ("Gift", "gift box", "gift--box", "-gift", "gift-", "<svg>", "a" * 41):
        refused = client.patch(f"/api/books/{book}", json={"icon": wrong})
        assert refused.status_code == 422 and refused.json()["detail"]["code"] == "book_icon_invalid", wrong
        made = client.post("/api/books", json={"name": "X", "icon": wrong})
        assert made.status_code == 422 and made.json()["detail"]["code"] == "book_icon_invalid", wrong
    assert client.patch(f"/api/books/{book}", json={"icon": "a" * 40}).status_code == 204


# ---- Copying ----


def test_copies_into_an_own_book(client: TestClient, operator: Account) -> None:
    first, second = _book(client, "Privat"), _book(client, "Familie")
    label = client.post("/api/labels", json={"name": "Weihnachtskarten"}).json()["id"]
    ruth = _apple(operator, first)
    client.patch(
        f"/api/contacts/{ruth}",
        json={
            "anniversaries": [{"kind": "Hochzeitstag", "date": "1969-05-17"}],
            "account": operator.id,
            "personal": {"favorite": True, "labels": [label], "ideas": [{"text": "Fotobuch"}]},
        },
    )
    answer = client.post("/api/contacts/copy", json={"ids": [ruth], "book": second})
    assert answer.status_code == 200, answer.text
    body = answer.json()
    assert body["copied"] == 1 and len(body["ids"]) == 1 and body["ids"][0] != ruth
    contacts = _contacts(client)
    original, copy = contacts[ruth], contacts[body["ids"][0]]
    assert original["book"] == first and copy["book"] == second
    assert copy["fields"] == original["fields"] and copy["has_photo"] is True
    assert copy["anniversaries"] == [{"kind": "Hochzeitstag", "date": "1969-05-17"}]
    assert copy["account"] == operator.id and copy["fields"]["birthday"] == ""
    assert copy["personal"] == original["personal"] and copy["personal"]["labels"] == [label]
    assert copy["from_device"] == ""
    # A card of its own: another UID, everything else as it was (Apple's lines, the photo).
    before, after = _card(ruth), _card(copy["id"])
    old_uid, new_uid = (vcard.uid_of(vcard.parse(card)[0]) for card in (before, after))
    assert old_uid == "A1B32251-9435-40C6-93C1-200EA8BBA4F8" and new_uid and new_uid != old_uid
    assert _lines(after) == _lines(before)
    assert "item1.X-ADDRESSING-GRAMMAR:abc" in after and PHOTO in after
    with SessionLocal() as db:
        made = db.get(Contact, copy["id"])
        assert made.uid == new_uid and made.resource == new_uid + ".vcf"
    # Into the book it is in already: left out.
    again = client.post("/api/contacts/copy", json={"ids": [ruth, copy["id"]], "book": second}).json()
    assert again["copied"] == 1 and again["ids"][0] not in (ruth, copy["id"])
    assert client.post("/api/contacts/copy", json={"ids": [ruth], "book": first}).json() == {"copied": 0, "ids": []}


def test_a_birthday_without_its_year_goes_with_the_copy(client: TestClient, operator: Account) -> None:
    first, second = _book(client, "Privat"), _book(client, "Familie")
    marie = _contact(client, first, "Marie", birthday="--04-02")
    copied = client.post("/api/contacts/copy", json={"ids": [marie["id"]], "book": second}).json()["ids"][0]
    assert _contacts(client)[copied]["fields"]["birthday"] == "--04-02"


def test_copies_out_of_a_book_shared_to_read(client: TestClient, operator: Account) -> None:
    nora = make_account("nora")
    own = _book(client, "Privat")
    with new_client(nora) as other:
        theirs = _book(other, "Noras")
        contact = _contact(other, theirs, "Ida")
        other.put(f"/api/books/{theirs}/shares/{operator.id}", json={"right": "read"})
        other.patch(f"/api/contacts/{contact['id']}", json={"personal": {"favorite": True, "ideas": [{"text": "Tee"}]}})
        client.patch(
            f"/api/contacts/{contact['id']}", json={"personal": {"favorite": False, "ideas": [{"text": "Buch"}]}}
        )
        answer = client.post("/api/contacts/copy", json={"ids": [contact["id"]], "book": own})
        assert answer.status_code == 200, answer.text
        copy = _contacts(client)[answer.json()["ids"][0]]
        assert copy["book"] == own and copy["fields"]["given"] == "Ida"
        # Only the acting account's own things go with the copy.
        assert copy["personal"] == {
            "favorite": False,
            "labels": [],
            "ideas": [{"text": "Buch", "done": False, "year": None}],
        }
        client.put(f"/api/books/{own}/shares/{nora.id}", json={"right": "read"})
        seen = _contacts(other)[copy["id"]]
        assert seen["personal"] == {"favorite": False, "labels": [], "ideas": []}
        # Into a book shared to read: refused, as moving is.
        refused = client.post("/api/contacts/copy", json={"ids": [copy["id"]], "book": theirs})
        assert refused.status_code == 403 and refused.json()["detail"]["code"] == "book_read_only"
        # Contacts the account does not see: not found.
        private = _contact(other, _book(other, "Geheim"), "Leo")
        assert client.post("/api/contacts/copy", json={"ids": [private["id"]], "book": own}).status_code == 404


def test_a_phone_gets_the_copy_at_its_next_sync(client: TestClient, operator: Account) -> None:
    first, second = _book(client, "Privat"), _book(client, "Familie")
    contact = _contact(client, first, family="Hollis", note="eins")
    phone = _phone("tester", _device(client)["password"])
    base = f"/dav/books/tester/{second}/"
    start = _dav(phone, "REPORT", base, SYNC.format(""))
    assert start.status_code == 207 and "BEGIN:VCARD" not in start.text
    token = start.text.split("<d:sync-token>")[1].split("<")[0]
    copied = client.post("/api/contacts/copy", json={"ids": [contact["id"]], "book": second}).json()["ids"][0]
    delta = _dav(phone, "REPORT", base, SYNC.format(token))
    with SessionLocal() as db:
        resource = db.get(Contact, copied).resource
    assert delta.status_code == 207 and delta.text.count("BEGIN:VCARD") == 1
    assert resource in delta.text and "NOTE:eins" in delta.text


def test_a_copy_into_a_book_read_along_goes_to_the_source(client: TestClient, operator: Account, monkeypatch) -> None:
    source, book = _connect(client, monkeypatch)
    own = _book(client, "Privat")
    contact = _contact(client, own, "Ida")
    copied = client.post("/api/contacts/copy", json={"ids": [contact["id"]], "book": book}).json()["ids"][0]
    assert _sync(client, book)["pushed"] == 1
    with SessionLocal() as db:
        made = db.get(Contact, copied)
        assert made.remote_href.endswith(BOOK + made.resource) and not made.remote_dirty
    assert any("FN:Ida" in text for text in source.cards.values())


# ---- Changing many at once ----


def test_company_department_and_position_of_many(client: TestClient, operator: Account) -> None:
    book = _book(client)
    ruth = _contact(client, book, family="Hollis", org="Alt GmbH", title="Einkauf", note="bleibt")
    ida = _contact(client, book, "Ida")
    apple = _apple(operator, book)
    before, before_card = _contacts(client), _card(apple)
    answer = client.post(
        "/api/contacts/bulk", json={"ids": [ruth["id"], ida["id"], apple], "org": "Neu AG", "department": "Vertrieb"}
    )
    assert answer.status_code == 200, answer.text
    assert answer.json() == {"changed": 3, "skipped": 0}
    after = _contacts(client)
    for contact_id in (ruth["id"], ida["id"], apple):
        fields = after[contact_id]["fields"]
        assert (fields["org"], fields["department"]) == ("Neu AG", "Vertrieb")
        assert after[contact_id]["etag"] != before[contact_id]["etag"]
        assert after[contact_id]["updated_by"] == operator.id
    # What was not named stays.
    assert after[ruth["id"]]["fields"]["title"] == "Einkauf" and after[ruth["id"]]["fields"]["note"] == "bleibt"
    assert after[apple]["fields"]["title"] == "Leitung" and after[apple]["fields"]["given"] == "Ruth"
    # Only the lines of the work are new; the phone's own lines and the photo stay.
    card = _card(apple)
    assert "ORG:Neu AG;Vertrieb" in card and "TITLE:Leitung" in card and "Hollis & Söhne" not in card
    assert "item1.X-ADDRESSING-GRAMMAR:abc" in card and PHOTO in card
    assert _lines(card, "ORG", "TITLE") == _lines(before_card, "ORG", "TITLE")
    # The same once more: nothing changes, nothing is written.
    again = client.post("/api/contacts/bulk", json={"ids": [ruth["id"], apple], "org": "Neu AG"}).json()
    assert again == {"changed": 0, "skipped": 0}
    assert _contacts(client)[apple]["etag"] == after[apple]["etag"]
    # An empty text clears the field; null and absent leave it.
    cleared = client.post("/api/contacts/bulk", json={"ids": [ruth["id"]], "title": "", "org": None}).json()
    assert cleared == {"changed": 1, "skipped": 0}
    fields = _contacts(client)[ruth["id"]]["fields"]
    assert fields["title"] == "" and fields["org"] == "Neu AG" and "TITLE" not in _card(ruth["id"])


def test_many_at_once_skips_what_may_only_be_read(client: TestClient, operator: Account) -> None:
    nora = make_account("nora")
    own = _book(client, "Privat")
    mine = _contact(client, own, "Ruth")
    with new_client(nora) as other:
        read, write = _book(other, "Lesen"), _book(other, "Schreiben")
        other.put(f"/api/books/{read}/shares/{operator.id}", json={"right": "read"})
        other.put(f"/api/books/{write}/shares/{operator.id}", json={"right": "write"})
        only_read = _contact(other, read, "Ida")
        shared = _contact(other, write, "Leo")
    phone = _phone("tester", _device(client)["password"])
    base = f"/dav/books/tester/{own}/"
    token = _dav(phone, "REPORT", base, SYNC.format("")).text.split("<d:sync-token>")[1].split("<")[0]
    answer = client.post(
        "/api/contacts/bulk", json={"ids": [mine["id"], only_read["id"], shared["id"]], "title": "Chefin"}
    )
    assert answer.json() == {"changed": 2, "skipped": 1}
    contacts = _contacts(client)
    assert contacts[mine["id"]]["fields"]["title"] == "Chefin" and contacts[shared["id"]]["fields"]["title"] == "Chefin"
    assert contacts[only_read["id"]]["fields"]["title"] == ""
    # The phones hear of the change.
    assert "TITLE:Chefin" in _dav(phone, "REPORT", base, SYNC.format(token)).text
    # A company is the only name of a contact: clearing it would leave none, so it is skipped.
    company = client.post("/api/contacts", json={"book": own, "fields": {"org": "Bäckerei"}}).json()
    assert client.post("/api/contacts/bulk", json={"ids": [company["id"]], "org": ""}).json() == {
        "changed": 0,
        "skipped": 1,
    }
    assert client.post("/api/contacts/bulk", json={"ids": ["x" * 37]}).status_code == 422


def test_many_at_once_goes_back_to_the_source(client: TestClient, operator: Account, monkeypatch) -> None:
    source, book = _connect(client, monkeypatch)
    ruth = next(c for c in client.get("/api/folk").json()["contacts"] if c["fields"]["given"] == "Ruth")
    assert client.post("/api/contacts/bulk", json={"ids": [ruth["id"]], "org": "Neu AG"}).json()["changed"] == 1
    assert _sync(client, book)["pushed"] == 1
    assert "ORG:Neu AG" in source.cards[BOOK + "ruth.vcf"] and "NOTE:eins" in source.cards[BOOK + "ruth.vcf"]


# ---- Exporting the chosen ones ----


def test_the_chosen_contacts_as_one_file(client: TestClient, operator: Account) -> None:
    nora = make_account("nora")
    book = _book(client)
    ruth, ida = _contact(client, book, "Ruth"), _contact(client, book, "Ida")
    apple = _apple(operator, book)
    gone = _contact(client, book, "Ben")
    client.post("/api/contacts/delete", json={"ids": [gone["id"]]})
    with new_client(nora) as other:
        hidden = _contact(other, _book(other, "Geheim"), "Leo")
    answer = client.post(
        "/api/contacts/export", json={"ids": [ida["id"], hidden["id"], apple, gone["id"], ruth["id"], ida["id"]]}
    )
    assert answer.status_code == 200
    assert answer.headers["content-type"].startswith("text/vcard")
    assert answer.headers["content-disposition"] == 'attachment; filename="contacts.vcf"'
    text = answer.text
    assert text == _card(ida["id"]) + _card(apple) + _card(ruth["id"])
    assert "Leo" not in text and "Ben" not in text and "item1.X-ADDRESSING-GRAMMAR:abc" in text
    assert client.post("/api/contacts/export", json={"ids": []}).status_code == 422


# ---- The view of the list ----


def test_the_view_is_remembered_per_account(client: TestClient, operator: Account) -> None:
    nora = make_account("nora")
    assert client.get("/api/folk").json()["view"] == {"mode": "list", "columns": ["org", "phone", "email", "book"]}
    stored = client.put("/api/folk/view", json={"mode": "table", "columns": ["updated", "city", "labels", "city"]})
    assert stored.status_code == 204
    assert client.get("/api/folk").json()["view"] == {"mode": "table", "columns": ["updated", "city", "labels"]}
    with new_client(nora) as other:
        assert other.get("/api/folk").json()["view"]["mode"] == "list"
        assert other.put("/api/folk/view", json={"mode": "list", "columns": []}).status_code == 204
        assert other.get("/api/folk").json()["view"] == {"mode": "list", "columns": []}
    assert client.get("/api/folk").json()["view"]["mode"] == "table"
    for wrong in ({"mode": "grid", "columns": []}, {"mode": "table", "columns": ["org", "password"]}):
        refused = client.put("/api/folk/view", json=wrong)
        assert refused.status_code == 422 and refused.json()["detail"]["code"] == "view_invalid", wrong
    assert client.get("/api/folk").json()["view"] == {"mode": "table", "columns": ["updated", "city", "labels"]}
    every = list(folk.VIEW_COLUMNS)
    assert client.put("/api/folk/view", json={"mode": "table", "columns": every}).status_code == 204
    assert client.get("/api/folk").json()["view"]["columns"] == every
