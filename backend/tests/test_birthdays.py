"""Birthdays: the days coming up, the calendar feed, the reminder by mail."""

from __future__ import annotations

from datetime import UTC, date, datetime

from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.models import Account
from app.services import birthdays, post_store

from .test_settings import MAIL, FakeSmtp, smtp  # noqa: F401  (the fixture)


def _setup(client: TestClient) -> None:
    book = client.post("/api/books", json={"name": "Familie"}).json()["id"]
    client.post(
        "/api/contacts",
        json={
            "book": book,
            "fields": {"given": "Ruth", "family": "Hollis", "birthday": "1946-12-12"},
            "anniversaries": [{"kind": "Hochzeitstag", "date": "1969-05-17"}],
        },
    )
    client.post("/api/contacts", json={"book": book, "fields": {"given": "Marie", "birthday": "--12-05"}})
    client.post("/api/contacts", json={"book": book, "fields": {"given": "Leo", "birthday": "2016-02-29"}})


def test_the_days_coming_up_with_age(client: TestClient, operator: Account) -> None:
    _setup(client)
    with SessionLocal() as db:
        account = db.get(Account, operator.id)
        found = birthdays.occasions(db, account, date(2026, 12, 1), date(2026, 12, 31))
        assert [(o.name, o.day.isoformat(), o.years) for o in found] == [
            ("Marie", "2026-12-05", None),
            ("Ruth Hollis", "2026-12-12", 80),
        ]
        # 29 February in a year without it: the 28th.
        leo = birthdays.occasions(db, account, date(2027, 2, 1), date(2027, 2, 28))
        assert [(o.name, o.day.isoformat(), o.years) for o in leo] == [("Leo", "2027-02-28", 11)]
        may = birthdays.occasions(db, account, date(2026, 5, 17), date(2026, 5, 17))
        assert [(o.kind, o.years) for o in may] == [("Hochzeitstag", 57)]


def test_a_birthday_from_the_iphone_without_its_year_has_no_age(client: TestClient, operator: Account) -> None:
    """Apple's ``1604`` is no year: no age in the days coming up, the API (``years``) and the calendar feed."""
    book = client.post("/api/books", json={"name": "Familie"}).json()["id"]
    phone = (
        "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:christoph\r\nN:Sonntag;Christoph;;;\r\nFN:Christoph Sonntag\r\n"
        "BDAY;X-APPLE-OMIT-YEAR=1604:1604-02-08\r\nEND:VCARD\r\n"
    )
    plain = "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:ida\r\nN:;Ida;;;\r\nFN:Ida\r\nBDAY:1604-02-09\r\nEND:VCARD\r\n"
    from app.models_folk import AddressBook
    from app.services import folk

    with SessionLocal() as db:
        found, account = db.get(AddressBook, book), db.get(Account, operator.id)
        folk.put_card(db, account, found, "christoph.vcf", phone, "iPhone")
        folk.put_card(db, account, found, "ida.vcf", plain, "iPhone")
        db.commit()
        days = birthdays.occasions(db, account, date(2027, 2, 8), date(2027, 2, 9))
        assert [(o.name, o.day.isoformat(), o.years) for o in days] == [
            ("Christoph Sonntag", "2027-02-08", None),
            ("Ida", "2027-02-09", None),
        ]
    feed = client.put("/api/folk/feed", json={"on": True, "age": True}).json()
    calendar = TestClient(client.app).get(feed["url"].split("testserver", 1)[1]).text
    assert "SUMMARY:Christoph Sonntag\r\n" in calendar and "SUMMARY:Ida\r\n" in calendar
    assert "(4" not in calendar


def test_the_calendar_feed(client: TestClient, operator: Account) -> None:
    _setup(client)
    assert client.get("/api/folk/reminders").json()["feed"]["on"] is False
    feed = client.put("/api/folk/feed", json={"on": True, "age": True}).json()
    assert feed["on"] and feed["url"].endswith(".ics")
    path = feed["url"].split("testserver", 1)[1]
    anonymous = TestClient(client.app)
    calendar = anonymous.get(path)
    assert calendar.status_code == 200 and calendar.headers["content-type"].startswith("text/calendar")
    this_year = datetime.now(UTC).year
    assert f"SUMMARY:Ruth Hollis ({this_year - 1946})" in calendar.text
    assert "SUMMARY:Marie\r\n" in calendar.text and "Hochzeitstag" in calendar.text
    # The calendar program names it in the account's language, as its mails.
    for language, name in (("de", "Geburtstage"), ("en", "Birthdays")):
        with SessionLocal() as db:
            db.get(Account, operator.id).language = language
            db.commit()
        assert f"X-WR-CALNAME:{name}\r\n" in anonymous.get(path).text, language
    renewed = client.post("/api/folk/feed/renew").json()
    assert renewed["url"] != feed["url"] and anonymous.get(path).status_code == 404
    client.put("/api/folk/feed", json={"on": False})
    assert anonymous.get(renewed["url"].split("testserver", 1)[1]).status_code == 404


def test_a_reminder_mail_once_a_day(client: TestClient, operator: Account, smtp: type[FakeSmtp]) -> None:  # noqa: F811
    client.put("/api/settings", json=MAIL)
    _setup(client)
    client.put(
        "/api/folk/reminders",
        json={"day": True, "week": True, "round": True, "anniversaries": True, "hour": "08:00", "mail": True},
    )
    with SessionLocal() as db:
        db.get(Account, operator.id).email = "tester@example.com"
        db.commit()
        # Before the hour: nothing.
        assert birthdays.send_due(db, datetime(2026, 12, 12, 7, 0, tzinfo=UTC)) == 0
        assert birthdays.send_due(db, datetime(2026, 12, 12, 8, 5, tzinfo=UTC)) == 1
        assert birthdays.send_due(db, datetime(2026, 12, 12, 9, 0, tzinfo=UTC)) == 0
    # The outbox of the shared post module sends it (the minute loop of the server).
    post_store.run_due()
    message = smtp.sent[0]
    assert message["To"] == "tester@example.com" and "Ruth Hollis" in message["Subject"]
    body = message.get_body(("plain",)).get_content() if message.is_multipart() else message.get_content()
    assert "Ruth Hollis (turns 80)" in body and "Marie" not in body


def test_no_reminder_to_an_address_waiting_for_its_link(client: TestClient, operator: Account,
                                                       smtp: type[FakeSmtp]) -> None:  # noqa: F811
    client.put("/api/settings", json=MAIL)
    _setup(client)
    client.put(
        "/api/folk/reminders",
        json={"day": True, "week": True, "round": True, "anniversaries": True, "hour": "08:00", "mail": True},
    )
    with SessionLocal() as db:
        row = db.get(Account, operator.id)
        row.email, row.email_confirmed = "tester@example.com", False
        db.commit()
        assert birthdays.send_due(db, datetime(2026, 12, 12, 8, 5, tzinfo=UTC)) == 0


def test_the_reminder_is_a_letter_of_the_post_module_taken_once_a_day(
    client: TestClient, operator: Account, smtp: type[FakeSmtp]  # noqa: F811
) -> None:
    """post 1.1.0: the reminder comes in the module's frame (nexfolk's logo, the account's language named) and its key
    lets the outbox take it only once a day, even when ``reminders_sent`` were lost."""
    client.put("/api/settings", json=MAIL)
    _setup(client)
    client.put(
        "/api/folk/reminders",
        json={"day": True, "week": True, "round": True, "anniversaries": True, "hour": "08:00", "mail": True},
    )
    with SessionLocal() as db:
        row = db.get(Account, operator.id)
        row.email, row.language = "tester@example.com", "de"
        db.commit()
        assert birthdays.send_due(db, datetime(2026, 12, 12, 8, 5, tzinfo=UTC)) == 1
        row = db.get(Account, operator.id)
        row.preferences = {key: value for key, value in (row.preferences or {}).items() if key != "reminders_sent"}
        db.commit()
        birthdays.send_due(db, datetime(2026, 12, 12, 8, 30, tzinfo=UTC))
    post_store.run_due()
    assert len(smtp.sent) == 1, "one mail a day, whatever happened to reminders_sent"
    message = smtp.sent[0]
    assert message["Content-Language"] == "de" and message["Subject"].startswith("Geburtstage: ")
    html = message.get_body(("html",)).get_content()
    assert 'src="cid:logo"' in html and "<strong>Heute</strong>" in html
    assert "Einstellungen › Mein Konto › Benachrichtigungen" in message.get_body(("plain",)).get_content()


def test_a_mail_the_outbox_of_before_holds_goes_out(smtp: type[FakeSmtp]) -> None:  # noqa: F811
    """A letter the outbox of konten 1.0.0 stored (``Letter.__dict__`` as JSON, without headers and key) goes out
    after the update as it was."""
    import json

    from app.models import utcnow
    from app.models_accounts import MailOutbox
    from app.services import settings_service

    with SessionLocal() as db:
        settings_service.save(db, {"smtp_host": "smtp.example.com", "smtp_from": "folk@example.com"})
        old = {"to": "kim@example.com", "subject": "Birthdays: Ruth", "text": "Today\n  Ruth\n", "html": "",
               "kind": "birthdays"}
        db.add(MailOutbox(letter=json.dumps(old), created_at=utcnow(), next_at=utcnow()))
        db.commit()
    assert post_store.run_due() == 1
    (message,) = smtp.sent
    assert message["To"] == "kim@example.com" and message["Subject"] == "Birthdays: Ruth"


def test_a_feed_address_beyond_ascii_is_not_found(client: TestClient, operator: Account) -> None:
    """Without signing in, an address with characters beyond ASCII is one more address that is no feed: 404, no
    error of the server."""
    assert client.put("/api/folk/feed", json={"on": True, "age": True}).status_code == 200
    anonymous = TestClient(client.app, raise_server_exceptions=False)
    assert anonymous.get("/api/birthdays/" + "ä" * 24 + ".ics").status_code == 404
    assert anonymous.get("/api/birthdays/" + "a" * 23 + "ä.ics").status_code == 404
