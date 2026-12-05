"""vCards: the standard fields read out of what phones write, and a change in nexfolk that leaves their own lines."""

from __future__ import annotations

from app.services import vcard

# What an iPhone (iOS 27) sent in the device test, shortened: Apple's own lines beside the standard ones.
IPHONE = (
    "BEGIN:VCARD\r\nVERSION:3.0\r\nPRODID:-//Apple Inc.//iOS 27.3//EN\r\n"
    "N:Feldmann;Konrad;Johann;Prof. Dr.;jun.\r\nFN:Prof. Dr. Konrad Johann Feldmann jun.\r\n"
    "NICKNAME:Konni\r\nitem1.X-ADDRESSING-GRAMMAR:R+ZX5QJqgi8Umtpk\r\nORG:Feldmann Bau GmbH;Planung\r\n"
    "TITLE:Bauleiter\r\nEMAIL;type=INTERNET;type=HOME;type=pref:konni@example.org\r\n"
    "TEL;type=CELL;type=VOICE;type=pref:0170 1000 001\r\nTEL;type=HOME;type=FAX:0561 100 004\r\n"
    "TEL;type=WORK;type=FAX:0561 100 005\r\nTEL;type=PAGER:0561 100 006\r\n"
    "item2.ADR;type=HOME;type=pref:;;Am Weinberg 7;Kassel;Hessen;34128;Deutschland\r\n"
    "item2.X-ABADR:de\r\nNOTE:Zwei Zeilen\\nmit Komma\\, und Semikolon\\;\r\n"
    "URL;type=WORK:https://feldmann-bau.example\r\nBDAY;value=date:1975-04-09\r\n"
    "PHOTO;ENCODING=b;TYPE=JPEG;X-ABCROP-RECTANGLE=ABClipRect_1&0&0&120&120&Xq==:/9j/4AAQ\r\n"
    "REV:2026-11-24T15:38:48Z\r\nUID:nexfolk-versuch-e5b8b86f9774\r\nX-IMAGETYPE:PHOTO\r\nEND:VCARD\r\n"
)


def test_the_standard_fields_of_an_iphone_card() -> None:
    lines, fields = vcard.parse(IPHONE)
    assert (fields.prefix, fields.given, fields.middle, fields.family, fields.suffix) == (
        "Prof. Dr.",
        "Konrad",
        "Johann",
        "Feldmann",
        "jun.",
    )
    assert (fields.nickname, fields.org, fields.department, fields.title) == (
        "Konni",
        "Feldmann Bau GmbH",
        "Planung",
        "Bauleiter",
    )
    assert [p["kind"] for p in fields.phones] == ["mobile", "home_fax", "work_fax", "pager"]
    assert fields.emails == [{"kind": "home", "value": "konni@example.org"}]
    assert fields.addresses[0] == {
        "kind": "home",
        "street": "Am Weinberg 7",
        "city": "Kassel",
        "region": "Hessen",
        "postcode": "34128",
        "country": "Deutschland",
    }
    assert fields.note == "Zwei Zeilen\nmit Komma, und Semikolon;"
    assert fields.birthday == "1975-04-09"
    assert fields.photo and fields.photo_type == "JPEG"
    assert vcard.uid_of(lines) == "nexfolk-versuch-e5b8b86f9774"


def test_a_change_writes_only_its_field_and_keeps_the_phones_own_lines() -> None:
    lines, old = vcard.parse(IPHONE)
    new = vcard.Fields(**old.as_dict())
    new.note = "Neue Notiz"
    card = vcard.write(lines, old, new, "ignored")
    assert "NOTE:Neue Notiz" in card
    # Unchanged fields keep their lines as the phone wrote them, with its own parameters and groups.
    for kept in (
        "TEL;TYPE=CELL;TYPE=VOICE;TYPE=pref:0170 1000 001",
        "item1.X-ADDRESSING-GRAMMAR:",
        "item2.ADR;TYPE=HOME;TYPE=pref:",
        "item2.X-ABADR:de",
        "X-IMAGETYPE:PHOTO",
        "X-ABCROP-RECTANGLE",
    ):
        assert kept in card.replace("\r\n ", ""), kept
    assert card.count("UID:") == 1 and "UID:nexfolk-versuch-e5b8b86f9774" in card
    assert vcard.parse(card)[1].note == "Neue Notiz"


def test_a_changed_address_takes_its_label_with_it() -> None:
    lines, old = vcard.parse(IPHONE)
    new = vcard.Fields(**old.as_dict())
    new.addresses = [
        {"kind": "work", "street": "Hafen 1", "postcode": "1", "city": "Kiel", "region": "", "country": ""}
    ]
    card = vcard.write(lines, old, new, "x")
    assert "item2.X-ABADR" not in card and "Am Weinberg" not in card
    assert "ADR;TYPE=WORK:;;Hafen 1;Kiel;;1;" in card


def test_a_birthday_without_a_year_goes_into_the_card_the_way_apple_writes_it() -> None:
    """Befund 4: without its year the day still reaches the phone; Apple's stand-in year names it as left out."""
    fields = vcard.Fields(given="Marie", birthday="--04-02")
    card = vcard.write(None, None, fields, "abc")
    assert "BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-02" in card
    assert "UID:abc" in card and "FN:Marie" in card and "N:;Marie;;;" in card
    lines, read = vcard.parse(card)
    assert read.birthday == "--04-02"
    # The year learnt later replaces it; no birthday at all takes the line out.
    with_year = vcard.Fields(**read.as_dict())
    with_year.birthday = "1990-04-02"
    changed = vcard.write(lines, read, with_year, "abc")
    assert "BDAY:1990-04-02" in changed and "OMIT-YEAR" not in changed
    none = vcard.Fields(**read.as_dict())
    none.birthday = ""
    assert "BDAY" not in vcard.write(lines, read, none, "abc")


def test_birthdays_of_other_writers() -> None:
    for raw, expected in (
        ("BDAY:19461212", "1946-12-12"),
        ("BDAY:--1212", "--12-12"),
        ("BDAY:--12-12", "--12-12"),
        ("BDAY;X-APPLE-OMIT-YEAR=1604:1604-12-12", "--12-12"),
        # Apple's stand-in year where the card does not name it as left out: still no year (nobody born in 1604).
        ("BDAY:1604-12-12", "--12-12"),
        ("BDAY;VALUE=date:16041212", "--12-12"),
        ("BDAY:1605-12-12", "1605-12-12"),
        ("BDAY:1946-12-12T00:00:00Z", "1946-12-12"),
    ):
        card = f"BEGIN:VCARD\r\nVERSION:3.0\r\nFN:X\r\n{raw}\r\nEND:VCARD\r\n"
        assert vcard.parse(card)[1].birthday == expected, raw


def test_the_year_1604_is_no_year() -> None:
    assert vcard.without_omitted_year("1604-02-08") == "--02-08"
    for kept in ("--02-08", "1946-02-08", "", "1604"):
        assert vcard.without_omitted_year(kept) == kept


def test_folded_and_quoted_printable_lines() -> None:
    card = (
        "BEGIN:VCARD\r\nVERSION:2.1\r\nN:M=C3=BCller;J=C3=BCrgen\r\n"
        "NOTE;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:Gr=C3=BC=\r\n=C3=9Fe\r\n"
        "FN:J\r\n  =\r\nEND:VCARD\r\n"
    )
    fields = vcard.parse(card)[1]
    assert fields.note == "Grüße"
    long = "NOTE:" + "ä" * 80
    folded = vcard.fold(long)
    assert all(len(part.encode()) <= 75 for part in folded.split("\r\n"))
    assert vcard.unfold(folded)[0] == long


def test_a_lone_carriage_return_adds_no_line_to_the_card() -> None:
    """``\\r`` ends a line for every reader of a card: a value with one stays one value, never a property or a card of
    its own."""
    for note in ("line1\rTEL;TYPE=CELL:666", "x\rEND:VCARD\rBEGIN:VCARD\rUID:fremd", "Zeile1\r\nZeile2"):
        fields = vcard.Fields(given="Ruth", note=note)
        fields.emails = [{"kind": "home", "value": "ruth@example.org\rTEL:667"}]
        fields.urls = [{"kind": "home", "value": "https://example.org/\r\nTEL:668"}]
        card = vcard.write(None, None, fields, "ruth-1")
        assert len(vcard.cards(card)) == 1
        lines, back = vcard.parse(card)
        assert back.phones == []
        assert [line.value for line in lines if line.name == "UID"] == ["ruth-1"]
        assert back.note == note.replace("\r\n", "\n").replace("\r", "\n")
        # The mail address keeps its text, only without the line break.
        assert len(back.emails) == 1 and back.emails[0]["value"] == fields.emails[0]["value"].replace(chr(13), "")
        assert back.urls[0]["value"] == "https://example.org/TEL:668"
