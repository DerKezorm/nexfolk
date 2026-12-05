"""Address books, shares, contacts, labels and the trash through the API of the page."""

from __future__ import annotations

from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Account, utcnow
from app.models_folk import AddressBook, Contact
from app.services import content, folk

from .conftest import make_account, new_client

RUTH = {
    "given": "Ruth",
    "family": "Hollis",
    "phones": [{"kind": "mobile", "value": "0151 2345 6789"}],
    "emails": [{"kind": "home", "value": "ruth@example.org"}],
    "birthday": "1946-12-12",
    "note": "Isst keine Nüsse.",
}


def _book(client: TestClient, name: str = "Familie") -> str:
    answer = client.post("/api/books", json={"name": name, "color": "#8a4f7d"})
    assert answer.status_code == 201, answer.text
    return answer.json()["id"]


def _contact(client: TestClient, book: str, fields: dict | None = None, **more) -> dict:
    answer = client.post("/api/contacts", json={"book": book, "fields": fields or RUTH, **more})
    assert answer.status_code == 201, answer.text
    return answer.json()


def test_a_book_and_a_contact_with_everything_beside_the_card(client: TestClient, operator: Account) -> None:
    book = _book(client)
    made = _contact(
        client,
        book,
        relations=[],
        anniversaries=[{"kind": "Hochzeitstag", "date": "1969-05-17"}],
        personal={"favorite": True, "labels": [], "ideas": [{"text": "Fotobuch"}]},
    )
    state = client.get("/api/folk").json()
    assert state["me"] == operator.id and state["default_book"] == book
    assert [b["name"] for b in state["books"]] == ["Familie"] and state["books"][0]["count"] == 1
    contact = state["contacts"][0]
    assert contact["id"] == made["id"] and contact["fields"]["given"] == "Ruth"
    assert contact["anniversaries"] == [{"kind": "Hochzeitstag", "date": "1969-05-17"}]
    assert contact["personal"]["favorite"] is True and contact["personal"]["ideas"][0]["text"] == "Fotobuch"
    with SessionLocal() as db:
        card = db.get(Contact, made["id"]).vcard
    # The card carries the standard fields only; the anniversary and the gift idea stay beside it.
    assert "TEL;TYPE=CELL:0151 2345 6789" in card and "BDAY:1946-12-12" in card
    assert "Hochzeitstag" not in card and "Fotobuch" not in card


def test_a_birthday_without_its_year(client: TestClient, operator: Account) -> None:
    book = _book(client)
    made = _contact(client, book, {"given": "Marie", "birthday": "--04-02"})
    assert made["fields"]["birthday"] == "--04-02"
    with SessionLocal() as db:
        assert "BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-02" in db.get(Contact, made["id"]).vcard
    shown = next(c for c in client.get("/api/folk").json()["contacts"] if c["id"] == made["id"])
    assert shown["fields"]["birthday"] == "--04-02"


def test_birthdays_without_year_of_before_go_onto_the_cards_once(client: TestClient, operator: Account) -> None:
    """Up to 0.7.0 a birthday without its year lay only beside the card: written into it once, and the phones learn
    it at their next sync."""
    from app import db as database
    from app.models_folk import AddressBook
    from app.services import folk, settings_service

    book = _book(client)
    made = _contact(client, book, {"given": "Marie", "birthday": "--04-02"})
    with SessionLocal() as db:
        contact = db.get(Contact, made["id"])
        contact.vcard = contact.vcard.replace("BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-02\r\n", "")
        assert "BDAY" not in contact.vcard and contact.extra["birthday"] == "--04-02"
        settings_service.save(db, {folk.BIRTHDAYS_ON_CARDS: False})
        revision = db.get(AddressBook, book).revision
    assert database._birthdays_on_cards() == 1
    with SessionLocal() as db:
        assert "BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-02" in db.get(Contact, made["id"]).vcard
        assert db.get(AddressBook, book).revision == revision + 1
    assert database._birthdays_on_cards() == 0, "once"


def test_a_birthday_in_1604_is_one_without_its_year(client: TestClient, operator: Account) -> None:
    """Apple's stand-in year typed or sent as a year: kept as a birthday without its year, in Apple's form."""
    book = _book(client)
    made = _contact(client, book, {"given": "Christoph", "birthday": "1604-02-08"})
    assert made["fields"]["birthday"] == "--02-08"
    with SessionLocal() as db:
        contact = db.get(Contact, made["id"])
        assert "BDAY;X-APPLE-OMIT-YEAR=1604:1604-02-08" in contact.vcard
        assert contact.fields["birthday"] == "" and contact.extra["birthday"] == "--02-08"


def test_birthdays_read_as_1604_become_ones_without_year_once(client: TestClient, operator: Account) -> None:
    """Up to 0.8.1 a card from the iPhone could be kept with the birthday 1604-02-08 (shown as "wird 423"): once, it
    becomes one without its year; the card, already in Apple's form, stays as it is, so no phone sees a change."""
    from app import db as database
    from app.services import settings_service

    book = _book(client)
    made = _contact(client, book, {"given": "Christoph", "birthday": "--02-08"})
    with SessionLocal() as db:
        contact = db.get(Contact, made["id"])
        contact.fields = {**contact.fields, "birthday": "1604-02-08"}
        contact.extra = {**contact.extra, "birthday": ""}
        settings_service.save(db, {folk.BIRTHDAYS_OF_1604: False})
        card, etag, revision = contact.vcard, contact.etag, db.get(AddressBook, book).revision
    shown = next(c for c in client.get("/api/folk").json()["contacts"] if c["id"] == made["id"])
    assert shown["fields"]["birthday"] == "1604-02-08", "as it was up to 0.8.1"
    assert database._birthdays_of_1604() == 1
    shown = next(c for c in client.get("/api/folk").json()["contacts"] if c["id"] == made["id"])
    assert shown["fields"]["birthday"] == "--02-08"
    with SessionLocal() as db:
        contact = db.get(Contact, made["id"])
        assert (contact.vcard, contact.etag) == (card, etag)
        assert db.get(AddressBook, book).revision == revision
    assert database._birthdays_of_1604() == 0, "once"


def test_sharing_to_read_and_to_change(client: TestClient, operator: Account) -> None:
    nora = make_account("nora")
    book = _book(client)
    contact = _contact(client, book)
    with new_client(nora) as other:
        assert other.get("/api/folk").json()["books"] == []
        assert other.patch(f"/api/contacts/{contact['id']}", json={"fields": RUTH}).status_code == 404
        assert client.put(f"/api/books/{book}/shares/{nora.id}", json={"right": "read"}).status_code == 204
        seen = other.get("/api/folk").json()
        assert seen["books"][0]["right"] == "read" and seen["books"][0]["shares"] == []
        assert seen["contacts"][0]["fields"]["given"] == "Ruth"
        refused = other.patch(f"/api/contacts/{contact['id']}", json={"fields": {**RUTH, "note": "x"}})
        assert refused.status_code == 403 and refused.json()["detail"]["code"] == "book_read_only"
        assert other.post("/api/contacts", json={"book": book, "fields": RUTH}).status_code == 403
        # Reading is enough for what is one's own: a favourite of Nora's own.
        assert other.patch(f"/api/contacts/{contact['id']}", json={"personal": {"favorite": True}}).status_code == 200
        # Only the owner shares on.
        assert other.put(f"/api/books/{book}/shares/{operator.id}", json={"right": "write"}).status_code == 403
        assert client.put(f"/api/books/{book}/shares/{nora.id}", json={"right": "write"}).status_code == 204
        changed = other.patch(f"/api/contacts/{contact['id']}", json={"fields": {**RUTH, "note": "von Nora"}})
        assert changed.status_code == 200 and changed.json()["updated_by"] == nora.id
    owner_view = client.get("/api/folk").json()
    # The page's own answer names the level of the module teilen (``write`` before 0.3.0).
    assert owner_view["books"][0]["shares"] == [{"account": nora.id, "right": "edit"}]
    # What Nora keeps for herself the owner never sees.
    assert owner_view["contacts"][0]["personal"]["favorite"] is False
    assert owner_view["contacts"][0]["fields"]["note"] == "von Nora"


def test_a_change_on_top_of_another_is_refused(client: TestClient, operator: Account) -> None:
    contact = _contact(client, _book(client))
    first = client.patch(
        f"/api/contacts/{contact['id']}",
        json={"fields": {**RUTH, "note": "eins"}},
        headers={"If-Match": contact["etag"]},
    )
    assert first.status_code == 200
    late = client.patch(
        f"/api/contacts/{contact['id']}",
        json={"fields": {**RUTH, "note": "zwei"}},
        headers={"If-Match": contact["etag"]},
    )
    assert late.status_code == 409 and late.json()["detail"]["code"] == "contact_changed"


def test_labels_are_the_accounts_own(client: TestClient, operator: Account) -> None:
    nora = make_account("nora")
    book = _book(client)
    contact = _contact(client, book)
    client.put(f"/api/books/{book}/shares/{nora.id}", json={"right": "write"})
    label = client.post("/api/labels", json={"name": "Weihnachtskarten"}).json()
    assert (
        client.post("/api/contacts/label", json={"ids": [contact["id"]], "label": label["id"], "on": True}).status_code
        == 204
    )
    assert client.get("/api/folk").json()["contacts"][0]["personal"]["labels"] == [label["id"]]
    with new_client(nora) as other:
        assert other.get("/api/folk").json()["labels"] == []
        assert (
            other.post(
                "/api/contacts/label", json={"ids": [contact["id"]], "label": label["id"], "on": True}
            ).status_code
            == 404
        )
    assert client.delete(f"/api/labels/{label['id']}").status_code == 204
    assert client.get("/api/folk").json()["contacts"][0]["personal"]["labels"] == []


def test_move_trash_restore_and_purge(client: TestClient, operator: Account) -> None:
    first, second = _book(client, "Privat"), _book(client, "Familie")
    contact = _contact(client, first)
    assert client.post("/api/contacts/move", json={"ids": [contact["id"]], "book": second}).json() == {"moved": 1}
    assert client.get("/api/folk").json()["contacts"][0]["book"] == second
    assert client.post("/api/contacts/delete", json={"ids": [contact["id"]]}).json() == {"deleted": 1}
    assert client.get("/api/folk").json()["contacts"] == []
    trash = client.get("/api/trash").json()
    assert [c["id"] for c in trash["contacts"]] == [contact["id"]] and trash["days"] == 30
    assert client.post(f"/api/trash/{contact['id']}/restore").status_code == 200
    assert len(client.get("/api/folk").json()["contacts"]) == 1
    client.post("/api/contacts/delete", json={"ids": [contact["id"]]})
    assert client.delete("/api/trash").json() == {"deleted": 1}
    assert client.get("/api/trash").json()["contacts"] == []


def test_the_trash_empties_itself_after_30_days(client: TestClient, operator: Account) -> None:
    contact = _contact(client, _book(client))
    client.post("/api/contacts/delete", json={"ids": [contact["id"]]})
    with SessionLocal() as db:
        db.get(Contact, contact["id"]).deleted_at = utcnow() - timedelta(days=31)
        db.commit()
        assert folk.purge_expired(db) == 1


def test_the_default_book_and_deleting_a_book(client: TestClient, operator: Account) -> None:
    first, second = _book(client, "Privat"), _book(client, "Familie")
    assert client.put("/api/folk/default-book", json={"book": second}).status_code == 204
    assert client.get("/api/folk").json()["default_book"] == second
    _contact(client, second)
    assert client.delete(f"/api/books/{second}").status_code == 204
    state = client.get("/api/folk").json()
    assert state["default_book"] == first and state["contacts"] == []


def test_a_book_shared_to_change_outlives_its_owner(client: TestClient, operator: Account) -> None:
    owner, nora, leo = make_account("sam"), make_account("nora"), make_account("leo")
    with new_client(owner) as sam:
        kept, gone = _book(sam, "Familie"), _book(sam, "Privat")
        sam.put(f"/api/books/{kept}/shares/{leo.id}", json={"right": "read"})
        sam.put(f"/api/books/{kept}/shares/{nora.id}", json={"right": "write"})
        _contact(sam, kept)
    with SessionLocal() as db:
        assert content.counts(db, owner.id).notes == 1
        content.account_purged(db, owner.id)
        assert db.get(AddressBook, gone) is None
        book = db.get(AddressBook, kept)
        assert book.owner_id == nora.id
        assert db.scalar(select(Contact).where(Contact.book_id == kept)) is not None


def test_names_and_inputs_are_checked(client: TestClient, operator: Account) -> None:
    book = _book(client)
    empty = client.post("/api/contacts", json={"book": book, "fields": {"note": "nur eine Notiz"}})
    assert empty.status_code == 422 and empty.json()["detail"]["code"] == "contact_name_missing"
    assert (
        client.post("/api/contacts", json={"book": book, "fields": {"given": "A", "birthday": "12.12."}}).status_code
        == 422
    )
    assert client.post("/api/books", json={"name": "   "}).json()["detail"]["code"] == "book_name_missing"
    assert client.post("/api/contacts", json={"book": "nope", "fields": RUTH}).status_code == 404


def test_a_contact_as_a_vcf_file(client: TestClient, operator: Account) -> None:
    contact = _contact(client, _book(client))
    answer = client.get(f"/api/contacts/{contact['id']}/vcard")
    assert answer.status_code == 200 and answer.headers["content-type"].startswith("text/vcard")
    assert 'filename="Hollis.vcf"' in answer.headers["content-disposition"]
    assert "FN:Ruth Hollis" in answer.text


def test_duplicates_are_found_merged_or_dismissed(client: TestClient, operator: Account) -> None:
    nora = make_account("nora")
    own, shared = _book(client, "Privat"), None
    with new_client(nora) as other:
        shared = _book(other, "Familie")
        other.put(f"/api/books/{shared}/shares/{operator.id}", json={"right": "write"})
        theirs = _contact(
            other,
            shared,
            {
                "given": "Ruth",
                "family": "Hollis",
                "phones": [{"kind": "mobile", "value": "+49 151 2345 6789"}],
                "addresses": [{"kind": "home", "street": "Lindenweg 4", "postcode": "34117", "city": "Kassel"}],
            },
        )
    mine = _contact(
        client,
        own,
        {
            "given": "Ruth",
            "family": "Hollis",
            "phones": [{"kind": "mobile", "value": "0151 23456789"}],
            "emails": [{"kind": "home", "value": "ruth@example.org"}],
            "birthday": "1946-12-12",
        },
        personal={"favorite": True, "labels": [], "ideas": [{"text": "Fotobuch"}]},
    )
    other_contact = _contact(client, own, {"given": "Tom", "phones": [{"kind": "work", "value": "0561 1"}]})
    pairs = client.get("/api/folk").json()["duplicates"]
    assert len(pairs) == 1 and {pairs[0]["a"], pairs[0]["b"]} == {mine["id"], theirs["id"]}
    assert pairs[0]["reason"].startswith("Gleiche Nummer")
    # The page says it in its own language: the kind of likeness and what they share.
    assert (pairs[0]["kind"], pairs[0]["value"]) == ("number", "0151 23456789")
    merged = client.post("/api/contacts/merge", json={"keep": theirs["id"], "drop": mine["id"]}).json()
    assert merged["book"] == shared and merged["fields"]["birthday"] == "1946-12-12"
    assert merged["fields"]["emails"][0]["value"] == "ruth@example.org" and len(merged["fields"]["phones"]) == 1
    assert merged["fields"]["addresses"][0]["street"] == "Lindenweg 4"
    assert merged["personal"]["favorite"] is True and merged["personal"]["ideas"][0]["text"] == "Fotobuch"
    state = client.get("/api/folk").json()
    assert state["duplicates"] == [] and {c["id"] for c in state["contacts"]} == {theirs["id"], other_contact["id"]}
    # Two people with the same name: dismissed, never offered again.
    twin = _contact(client, own, {"given": "Tom", "org": ""})
    assert len(client.get("/api/folk").json()["duplicates"]) == 1
    assert client.post("/api/duplicates/dismiss", json={"a": twin["id"], "b": other_contact["id"]}).status_code == 204
    assert client.get("/api/folk").json()["duplicates"] == []


def _picture(kind: str = "PNG", size: tuple[int, int] = (900, 600), with_place: bool = False) -> bytes:
    import io

    from PIL import Image

    image = Image.new("RGBA" if kind == "PNG" else "RGB", size, (200, 40, 90))
    out = io.BytesIO()
    if with_place:
        exif = Image.Exif()
        exif[0x010F] = "PhoneMaker"  # Make: what a camera writes, and nothing of it may reach the card
        image.save(out, kind, exif=exif.tobytes())
    else:
        image.save(out, kind)
    return out.getvalue()


def test_a_photo_goes_into_the_card_and_out_again(client: TestClient, operator: Account) -> None:
    import base64
    import io

    from PIL import Image

    book = _book(client)
    contact = _contact(client, book)
    with SessionLocal() as db:
        revision = db.get(AddressBook, book).revision
    with SessionLocal() as db:
        row = db.get(Contact, contact["id"])
        # What an iPhone writes beside its photo: a crop and a hash of the old one.
        row.vcard = row.vcard.replace(
            "END:VCARD", "PHOTO;ENCODING=b;TYPE=JPEG:AAAA\r\nX-ABCROP-RECTANGLE:ABClipRect_1&0&0&10&10&x\r\n"
            "X-IMAGEHASH:abc\r\nitem1.X-ABLabel:keep me\r\nEND:VCARD"
        )
        db.commit()
    made = client.put(f"/api/contacts/{contact['id']}/photo", content=_picture("JPEG", with_place=True))
    assert made.status_code == 200, made.text
    assert made.json()["has_photo"] is True and made.json()["etag"] != contact["etag"]
    shown = client.get(f"/api/contacts/{contact['id']}/photo")
    assert shown.status_code == 200 and shown.headers["content-type"] == "image/jpeg"
    with Image.open(io.BytesIO(shown.content)) as image:
        assert image.size == (512, 512) and image.format == "JPEG"
        assert not image.getexif(), "nothing of the camera's file survives"
    card = client.get(f"/api/contacts/{contact['id']}/vcard").text
    assert card.count("PHOTO;") == 1 and "X-ABCROP-RECTANGLE" not in card and "X-IMAGEHASH" not in card
    assert "item1.x-ablabel:keep me" in card.lower() and "FN:Ruth Hollis" in card
    unfolded = card.replace("\r\n ", "")
    in_card = unfolded.split("PHOTO;ENCODING=b;TYPE=JPEG:", 1)[1].split("\r\n", 1)[0]
    assert base64.b64decode(in_card) == shown.content
    # The phones learn of it at their next sync: the book counted up.
    with SessionLocal() as db:
        assert db.get(AddressBook, book).revision > revision

    # A transparent PNG becomes a JPEG on white.
    assert client.put(f"/api/contacts/{contact['id']}/photo", content=_picture("PNG")).status_code == 200
    gone = client.delete(f"/api/contacts/{contact['id']}/photo")
    assert gone.status_code == 200 and gone.json()["has_photo"] is False
    assert client.get(f"/api/contacts/{contact['id']}/photo").status_code == 404
    assert "PHOTO" not in client.get(f"/api/contacts/{contact['id']}/vcard").text


def test_a_photo_is_refused_where_it_does_not_belong(client: TestClient, operator: Account) -> None:
    book = _book(client)
    contact = _contact(client, book)
    for body in (b"<svg xmlns='http://www.w3.org/2000/svg'/>", b"GIF89a broken", b""):
        refused = client.put(f"/api/contacts/{contact['id']}/photo", content=body)
        assert refused.status_code == 422 and refused.json()["detail"]["code"] == "photo_not_a_picture", body
    nora = make_account("nora")
    assert client.put(f"/api/books/{book}/shares/{nora.id}", json={"right": "read"}).status_code == 204
    with new_client(nora) as other:
        refused = other.put(f"/api/contacts/{contact['id']}/photo", content=_picture())
        assert refused.status_code == 403 and refused.json()["detail"]["code"] == "book_read_only"
        assert other.delete(f"/api/contacts/{contact['id']}/photo").status_code == 403
    with new_client(make_account("otto")) as stranger:
        assert stranger.put(f"/api/contacts/{contact['id']}/photo", content=_picture()).status_code == 404
    assert client.get("/api/folk").json()["contacts"][0]["has_photo"] is False


def test_a_note_with_a_carriage_return_keeps_the_contact_one_card(client: TestClient, operator: Account) -> None:
    """A program that writes ``\\r`` into a note adds no property and no second card: the contact stays changeable."""
    book = _book(client)
    made = _contact(client, book, {**RUTH, "note": "x\rEND:VCARD\rBEGIN:VCARD\rTEL;TYPE=CELL:666"})
    assert [p["value"] for p in made["fields"]["phones"]] == ["0151 2345 6789"]
    assert made["fields"]["note"] == "x\nEND:VCARD\nBEGIN:VCARD\nTEL;TYPE=CELL:666"
    changed = client.patch(
        f"/api/contacts/{made['id']}", json={"fields": {**RUTH, "note": "Windows\r\nZeilen"}}, headers={"If-Match": made["etag"]}
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["fields"]["note"] == "Windows\nZeilen"
