"""Address labels as a PDF: what goes on a label, households, sheets, who may print what, and a log without names."""

from __future__ import annotations

import io

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

from app.models import Account
from app.services import address_labels as labels

from .conftest import make_account, new_client

LINDEN = {"kind": "home", "street": "Lindenstraße 4", "postcode": "50667", "city": "Köln", "country": "Deutschland"}
WORK = {"kind": "work", "street": "Hafenweg 1", "postcode": "20457", "city": "Hamburg", "country": ""}


def _book(client: TestClient, name: str = "Familie") -> str:
    answer = client.post("/api/books", json={"name": name, "color": "#8a4f7d"})
    assert answer.status_code == 201, answer.text
    return answer.json()["id"]


def _contact(client: TestClient, book: str, **fields) -> str:
    answer = client.post("/api/contacts", json={"book": book, "fields": fields})
    assert answer.status_code == 201, answer.text
    return answer.json()["id"]


def _preview(client: TestClient, **choice) -> dict:
    answer = client.post("/api/address-labels", json={"language": "de", **choice})
    assert answer.status_code == 200, answer.text
    return answer.json()


def _pdf_text(client: TestClient, **choice) -> tuple[list[str], bytes]:
    answer = client.post("/api/address-labels/pdf", json={"language": "de", **choice})
    assert answer.status_code == 200, answer.text
    assert answer.headers["content-type"] == "application/pdf"
    reader = PdfReader(io.BytesIO(answer.content))
    return [page.extract_text() for page in reader.pages], answer.content


def _family(client: TestClient) -> str:
    book = _book(client)
    _contact(client, book, given="Ruth", family="Hollis", addresses=[LINDEN])
    # The same address written a little differently is the same household.
    _contact(client, book, given="Herbert", family="Hollis",
             addresses=[{**LINDEN, "street": "Lindenstr. 4", "country": "Germany"}])
    _contact(client, book, given="Zoë", family="Łukasiewicz", prefix="Dr.",
             addresses=[{"kind": "home", "street": "Rue de la Paix 2", "postcode": "75002", "city": "Paris",
                         "country": "Frankreich"}])
    _contact(client, book, given="Ohne", family="Adresse")
    return book


def test_a_book_on_labels_with_households_and_foreign_countries(client: TestClient, operator: Account) -> None:
    book = _family(client)
    seen = _preview(client, book=book)
    assert [label["lines"] for label in seen["labels"]] == [
        ["Herbert und Ruth Hollis", "Lindenstr. 4", "50667 Köln"],
        ["Dr. Zoë Łukasiewicz", "Rue de la Paix 2", "75002 Paris", "FRANKREICH"],
    ]
    assert seen["without_address"] == 1 and seen["pages"] == 1 and seen["sheet"] == "3422"
    pages, _ = _pdf_text(client, book=book)
    assert len(pages) == 1
    text = pages[0]
    # Umlauts and letters beyond Latin-1 come out as they are (the font has them).
    for line in ("Herbert und Ruth Hollis", "50667 Köln", "Dr. Zoë Łukasiewicz", "FRANKREICH"):
        assert line in text
    assert "Deutschland" not in text and "Germany" not in text and "Adresse" not in text


def test_without_households_everybody_gets_a_label(client: TestClient, operator: Account) -> None:
    book = _family(client)
    seen = _preview(client, book=book, household=False)
    assert [label["lines"][0] for label in seen["labels"]] == ["Herbert Hollis", "Ruth Hollis", "Dr. Zoë Łukasiewicz"]


def test_household_names() -> None:
    hollis = [{"given": "Ruth", "family": "Hollis"}, {"given": "Herbert", "family": "Hollis"}]
    assert labels.household_name(hollis, "de") == "Ruth und Herbert Hollis"
    assert labels.household_name(hollis, "en") == "Ruth and Herbert Hollis"
    three = [*hollis, {"given": "Ben", "family": "Hollis"}]
    assert labels.household_name(three, "de") == "Familie Hollis"
    assert labels.household_name(three, "en") == "The Hollis family"
    mixed = [{"given": "Ruth", "family": "Hollis"}, {"given": "Ben", "family": "Meyer"}, {"given": "Ida"}]
    assert labels.household_name(mixed, "de") == "Ruth Hollis, Ben Meyer und Ida"
    # A language nexfolk has no words for falls back to English.
    assert labels.household_name(hollis, "fr") == "Ruth and Herbert Hollis"


def test_the_private_address_first_and_the_company_at_work(client: TestClient, operator: Account) -> None:
    book = _book(client)
    _contact(client, book, given="Kim", family="Berg", org="Werft AG",
             addresses=[WORK, {**LINDEN, "street": "Am Ring 9"}])
    _contact(client, book, given="Lea", family="Stein", org="Werft AG", addresses=[WORK])
    _contact(client, book, org="Bäckerei Korn", addresses=[{**WORK, "street": "Markt 3"}])
    seen = _preview(client, book=book)
    assert [label["lines"] for label in seen["labels"]] == [
        ["Bäckerei Korn", "Markt 3", "20457 Hamburg"],
        ["Kim Berg", "Am Ring 9", "50667 Köln"],
        ["Lea Stein", "Werft AG", "Hafenweg 1", "20457 Hamburg"],
    ]
    # Only the name is set in bold, the company under it is not.
    assert [label["name_lines"] for label in seen["labels"]] == [1, 1, 1]


def test_a_label_of_the_own_account_and_chosen_contacts(client: TestClient, operator: Account) -> None:
    _family(client)
    contacts = client.get("/api/folk").json()["contacts"]
    ruth = next(c["id"] for c in contacts if c["fields"]["given"] == "Ruth")
    zoe = next(c["id"] for c in contacts if c["fields"]["given"] == "Zoë")
    label = client.post("/api/labels", json={"name": "Weihnachten", "color": "#8a4f7d"}).json()["id"]
    assert client.post("/api/contacts/label", json={"ids": [zoe], "label": label, "on": True}).status_code == 204
    # Ruth carries another label of the account: she is not on this one's labels.
    other = client.post("/api/labels", json={"name": "Verein", "color": "#8a4f7d"}).json()["id"]
    assert client.post("/api/contacts/label", json={"ids": [ruth], "label": other, "on": True}).status_code == 204
    assert [x["lines"][0] for x in _preview(client, label=label)["labels"]] == ["Dr. Zoë Łukasiewicz"]
    chosen = _preview(client, contacts=[ruth, zoe, ruth])
    assert [x["lines"][0] for x in chosen["labels"]] == ["Ruth Hollis", "Dr. Zoë Łukasiewicz"]


def test_nothing_of_somebody_else(client: TestClient, operator: Account) -> None:
    book = _family(client)
    contact = client.get("/api/folk").json()["contacts"][0]["id"]
    nora = make_account("nora")
    with new_client(nora) as other:
        assert other.post("/api/address-labels", json={"book": book}).status_code == 404
        assert other.post("/api/address-labels/pdf", json={"book": book}).status_code == 404
        assert other.post("/api/address-labels", json={"contacts": [contact]}).status_code == 404
        # Labels are each account's own: another's label answers like one that is not there.
        own = other.post("/api/labels", json={"name": "Mine", "color": "#8a4f7d"}).json()["id"]
        assert other.post("/api/address-labels", json={"label": own}).json()["labels"] == []
    assert client.post("/api/address-labels", json={"label": own}).status_code == 404
    # Shared to read, the book prints.
    assert client.put(f"/api/books/{book}/shares/{nora.id}", json={"right": "read"}).status_code == 204
    with new_client(nora) as other:
        assert len(other.post("/api/address-labels", json={"book": book}).json()["labels"]) == 2


def test_an_empty_choice(client: TestClient, operator: Account) -> None:
    book = _book(client)
    seen = _preview(client, book=book)
    assert seen["labels"] == [] and seen["pages"] == 0
    answer = client.post("/api/address-labels/pdf", json={"book": book})
    assert answer.status_code == 409 and answer.json()["detail"]["code"] == "no_addresses"
    assert client.post("/api/address-labels", json={"contacts": []}).json()["labels"] == []
    # One choice exactly.
    assert client.post("/api/address-labels", json={}).status_code == 422
    assert client.post("/api/address-labels", json={"book": book, "contacts": []}).status_code == 422
    assert client.post("/api/address-labels", json={"book": book, "sheet": "9999"}).status_code == 422


def test_sheets_and_pages(client: TestClient, operator: Account) -> None:
    book = _book(client)
    for number in range(15):
        _contact(client, book, given=f"Person{number:02d}", family="Muster",
                 addresses=[{**LINDEN, "street": f"Weg {number}"}])
    pages, _ = _pdf_text(client, book=book, sheet="L7163")
    assert len(pages) == 2 and "Person14" in pages[1] and "Person13" not in pages[1]
    pages, _ = _pdf_text(client, book=book, sheet="3474")
    assert len(pages) == 1
    sheets = {s["id"]: s for s in _preview(client, book=book)["sheets"]}
    assert set(sheets) == {"3422", "3474", "L7160", "L7163"}
    assert sheets["L7163"]["per_sheet"] == 14 and sheets["3422"]["per_sheet"] == 24


def test_a_sheet_begun_before_starts_at_its_first_free_label(client: TestClient, operator: Account) -> None:
    book = _book(client)
    for number in range(3):
        _contact(client, book, given=f"Person{number:02d}", family="Muster",
                 addresses=[{**LINDEN, "street": f"Weg {number}"}])
    # L7163 holds 14: from place 13 on, two fit on the first sheet and the third goes onto a second.
    preview = _preview(client, book=book, sheet="L7163", start=13)
    assert (preview["pages"], preview["start"]) == (2, 13)
    pages, _ = _pdf_text(client, book=book, sheet="L7163", start=13)
    assert len(pages) == 2 and "Person01" in pages[0] and "Person02" in pages[1] and "Person02" not in pages[0]
    # The first label lies where place 13 is: the left column of the seventh row.
    sheet = labels.SHEETS["L7163"]
    assert labels.place(sheet, 12) == (0, sheet.left, sheet.top + 6 * sheet.down)
    assert _preview(client, book=book, sheet="L7163", start=1)["pages"] == 1
    for wrong in (0, 15):
        refused = client.post("/api/address-labels", json={"book": book, "sheet": "L7163", "start": wrong})
        assert refused.status_code == 422, wrong


def test_every_label_lies_on_the_page() -> None:
    for sheet in labels.SHEETS.values():
        assert sheet.columns * sheet.across - (sheet.across - sheet.width) + 2 * sheet.left <= 210.01
        assert sheet.rows * sheet.down - (sheet.down - sheet.height) + sheet.top <= 297.01
        page, left, top = labels.place(sheet, sheet.per_sheet - 1)
        assert page == 0 and left + sheet.width <= 210.01 and top + sheet.height <= 297.01
        assert labels.place(sheet, sheet.per_sheet) == (1, sheet.left, sheet.top)
        assert labels.pages_for(sheet, sheet.per_sheet + 1) == 2 and labels.pages_for(sheet, 0) == 0


def test_a_long_label_gets_smaller_and_wraps() -> None:
    sheet = labels.SHEETS["3422"]
    width, height = (sheet.width - 2 * labels.PAD_X) * labels.MM, (sheet.height - 2 * labels.PAD_Y) * labels.MM
    short = labels.Label(["Ruth Hollis", "Lindenstraße 4", "50667 Köln"])
    assert labels.fit(short, width, height)[0] == labels.SIZES[0]
    long = labels.Label(["Prof. Dr. Maximiliane Alexandra von Hohenzollern-Sigmaringen", "c/o Werft AG",
                         "Hafenweg 1", "Hinterhaus, dritter Stock links", "20457 Hamburg", "FRANKREICH"])
    size, lines = labels.fit(long, width, height)
    assert size < labels.SIZES[0] and len(lines) > len(long.lines)
    assert len(lines) * size * labels.LEADING <= height
    assert lines[0][1] is True and lines[-1] == ("FRANKREICH", False)


def test_the_log_names_no_one(client: TestClient, operator: Account, caplog: pytest.LogCaptureFixture) -> None:
    book = _family(client)
    caplog.set_level("INFO")
    _pdf_text(client, book=book)
    logged = caplog.text
    assert "Address labels made sheet=3422 labels=2 pages=1 without_address=1" in logged
    for secret in ("Hollis", "Linden", "Köln", "Paris", "Łukasiewicz", book):
        assert secret not in logged


def test_the_pdf_carries_no_name_in_its_description(client: TestClient, operator: Account) -> None:
    book = _family(client)
    _, body = _pdf_text(client, book=book)
    meta = PdfReader(io.BytesIO(body)).metadata
    assert meta is not None and meta.title == "Address labels" and "Hollis" not in str(dict(meta))
