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
