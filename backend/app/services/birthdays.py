"""Birthdays and anniversaries: the days coming up, the calendar feed (for nextime or any calendar app), and the
reminder by mail and as a notification in the browser (Web Push, ``services/webpush.py``).

The feed is a private address with a random token, like the shared calendars of iCloud: whoever has it reads the
birthdays of the account's books, nothing else. It holds every day of last year, this year and next year as single
all-day events, so the title can carry the age ("Ruth Hollis (80)"); a calendar that keeps polling stays current.
"""

from __future__ import annotations

import html
import json
import logging
import re
import secrets
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Account, utcnow
from ..vendor import nexpost
from . import folk, mailer, webpush
from .post_store import PostStore

logger = logging.getLogger("nexfolk.birthdays")

DEFAULTS: dict[str, Any] = {
    "day": True,
    "week": True,
    "round": True,
    "anniversaries": True,
    "hour": "08:00",
    "mail": False,
    #: In every browser of the account that allowed notifications (on from the start: a browser signs up only when
    #: its person turns notifications on under My account › Notifications).
    "push": True,
}
#: Failed tries a day per browser before that day's notification is given up for it.
PUSH_TRIES = 4
#: Where a tap on the notification leads.
PUSH_URL = "/geburtstage"
#: The longest text of a notification (the browsers cut it anyway).
PUSH_CHARS = 300
ROUND = {18, 30, 40, 50, 60, 70, 75, 80, 85, 90, 95, 100}


@dataclass
class Occasion:
    day: date
    contact_id: str
    name: str
    kind: str
    #: The age (or the years of an anniversary) on that day; ``None`` without a year.
    years: int | None


def _prefs(account: Account) -> dict[str, Any]:
    return account.preferences if isinstance(account.preferences, dict) else {}


def reminders_of(account: Account) -> dict[str, Any]:
    return {**DEFAULTS, **(_prefs(account).get("reminders") or {})}


def _parse(value: str) -> tuple[int | None, int, int] | None:
    try:
        if value.startswith("--"):
            month, day = int(value[2:4]), int(value[5:7])
            return None, month, day
        return int(value[:4]), int(value[5:7]), int(value[8:10])
    except (ValueError, IndexError):
        return None


def _on(year: int, month: int, day: int) -> date:
    try:
        return date(year, month, day)
    except ValueError:  # 29 February in a year without it: the 28th
        return date(year, month, 28)


def occasions(db: Session, account: Account, start: date, end: date, anniversaries: bool = True,
              books_reached: set[str] | None = None) -> list[Occasion]:
    """Birthdays (and anniversaries) between ``start`` and ``end``, both included, of every book the account sees (or
    of those of them in ``books_reached``: a connection with another nex app given some books)."""
    books = [book.id for book, _ in folk.visible_books(db, account)
             if books_reached is None or book.id in books_reached]
    out: list[Occasion] = []
    for contact in folk.contacts_out(db, account, books):
        fields = contact["fields"]
        name = " ".join(p for p in (fields["given"], fields["family"]) if p) or fields["org"] or fields["nickname"]
        dates = [("Geburtstag", fields.get("birthday") or "")]
        if anniversaries:
            dates += [(item["kind"] or "Jahrestag", item["date"]) for item in contact["anniversaries"]]
        for kind, value in dates:
            parsed = _parse(value)
            if parsed is None:
                continue
            born, month, day = parsed
            for year in range(start.year, end.year + 1):
                when = _on(year, month, day)
                if start <= when <= end:
                    years = year - born if born and year >= born else None
                    out.append(Occasion(when, contact["id"], name, kind, years))
    return sorted(out, key=lambda o: (o.day, o.name.casefold()))


# ---- The feed ----


def feed_of(account: Account) -> dict[str, Any]:
    return dict(_prefs(account).get("birthday_feed") or {})


def set_feed(db: Session, account: Account, on: bool, age: bool = True) -> dict[str, Any]:
    row = db.get(Account, account.id)
    assert row is not None
    prefs = dict(_prefs(row))
    if on:
        current = dict(prefs.get("birthday_feed") or {})
        prefs["birthday_feed"] = {"token": current.get("token") or secrets.token_urlsafe(24), "age": age}
    else:
        prefs.pop("birthday_feed", None)
    row.preferences = prefs
    db.commit()
    return feed_of(row)


def renew_feed(db: Session, account: Account) -> dict[str, Any]:
    row = db.get(Account, account.id)
    assert row is not None
    prefs = dict(_prefs(row))
    current = dict(prefs.get("birthday_feed") or {"age": True})
    current["token"] = secrets.token_urlsafe(24)
    prefs["birthday_feed"] = current
    row.preferences = prefs
    db.commit()
    return current


def account_of_feed(db: Session, token: str) -> Account | None:
    # Only what ``secrets.token_urlsafe`` makes: anything else (a character beyond ASCII, which ``compare_digest``
    # refuses for strings) is no feed of anybody's.
    if not token or len(token) < 20 or not re.fullmatch(r"[A-Za-z0-9_-]+", token):
        return None
    for account in reached(db):
        feed = feed_of(account)
        if feed.get("token") and secrets.compare_digest(str(feed["token"]).encode(), token.encode()):
            return account
    return None


def _escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


#: The name a calendar program gives the subscribed calendar, in the account's language (as its mails).
CALENDAR_NAMES = {"de": "Geburtstage", "en": "Birthdays"}


def ics(db: Session, account: Account, today: date, books_reached: set[str] | None = None) -> str:
    """The birthday calendar; ``books_reached`` narrows it to some books (a connection, V1 8a)."""
    feed = feed_of(account)
    with_age = bool(feed.get("age", True))
    start, end = date(today.year - 1, 1, 1), date(today.year + 1, 12, 31)
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//nexfolk//birthdays//EN",
        "CALSCALE:GREGORIAN",
        "X-WR-CALNAME:" + CALENDAR_NAMES.get(mailer.language_for(db, account), "Birthdays"),
        "X-PUBLISHED-TTL:PT6H",
        "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    ]
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    for occasion in occasions(db, account, start, end, books_reached=books_reached):
        title = occasion.name if occasion.kind == "Geburtstag" else f"{occasion.name}: {occasion.kind}"
        if with_age and occasion.years is not None:
            title += f" ({occasion.years})"
        kind = "birthday" if occasion.kind == "Geburtstag" else "anniversary"
        uid = f"{occasion.contact_id}-{kind}-{_escape(occasion.kind)}-{occasion.day.year}@nexfolk"
        lines += [
            "BEGIN:VEVENT",
            f"UID:{uid}",
            f"DTSTAMP:{stamp}",
            f"DTSTART;VALUE=DATE:{occasion.day:%Y%m%d}",
            f"DTEND;VALUE=DATE:{occasion.day + timedelta(days=1):%Y%m%d}",
            f"SUMMARY:{_escape(title)}",
            "TRANSP:TRANSPARENT",
            "END:VEVENT",
        ]
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"


# ---- Reminders by mail ----

WORDS = {
    "de": {
        "subject": "Geburtstage: {names}",
        "today": "Heute",
        "week": "In einer Woche",
        "round": "In zwei Wochen, rund",
        "turns": "wird {years}",
        "footer": (
            "nexfolk erinnert dich, weil du es unter Einstellungen › Mein Konto › Benachrichtigungen so gewählt hast."
        ),
    },
    "en": {
        "subject": "Birthdays: {names}",
        "today": "Today",
        "week": "In a week",
        "round": "In two weeks, a round one",
        "turns": "turns {years}",
        "footer": "nexfolk reminds you because you chose so under Settings › My account › Notifications.",
    },
}


def due(db: Session, account: Account, today: date) -> list[tuple[str, list[Occasion]]]:
    prefs = reminders_of(account)
    groups: list[tuple[str, list[Occasion]]] = []
    anniversaries = bool(prefs["anniversaries"])
    if prefs["day"]:
        groups.append(("today", occasions(db, account, today, today, anniversaries)))
    if prefs["week"]:
        day = today + timedelta(days=7)
        groups.append(("week", occasions(db, account, day, day, anniversaries)))
    if prefs["round"]:
        day = today + timedelta(days=14)
        groups.append(("round", [o for o in occasions(db, account, day, day, False) if o.years in ROUND]))
    return [(key, items) for key, items in groups if items]


def reached(db: Session) -> list[Account]:
    """The accounts the reminder may reach: neither blocked nor deleted (konten 1.1.0, E38: nothing goes out to an
    account that is out; its choices stay for when it is back)."""
    return list(db.scalars(select(Account).where(Account.deleted_at.is_(None), Account.blocked_at.is_(None))))


def _lines(words: dict[str, str], groups: list[tuple[str, list[Occasion]]]) -> list[tuple[str, list[str]]]:
    """Per group its heading and one line per occasion ("Ruth Hollis (wird 80)"), the same in the mail and the
    notification."""
    out: list[tuple[str, list[str]]] = []
    for key, items in groups:
        lines: list[str] = []
        for o in items:
            turns = f" ({words['turns'].format(years=o.years)})" if o.years is not None else ""
            what = "" if o.kind == "Geburtstag" else f", {o.kind}"
            lines.append(f"{o.name}{what}{turns}")
        out.append((words[key], lines))
    return out


def _names(groups: list[tuple[str, list[Occasion]]]) -> str:
    return ", ".join(dict.fromkeys(o.name for _, items in groups for o in items))


def send_due(db: Session, now: datetime) -> int:
    """The reminders whose hour has come: by mail (``send_mails``) and in the browser (``send_pushes``), each once a
    day. Returns how many mails and browser notifications went out."""
    return send_mails(db, now) + send_pushes(db, now)


def send_mails(db: Session, now: datetime) -> int:
    """Every account whose hour has come and that wants mail gets one mail with what is due today. Once a day. Only to
    an address that counts (``email_confirmed``, the shared account module): an address waiting for its confirmation
    link gets nothing. The mail is a letter of the shared post module (its frame with nexfolk's logo, in the account's
    language) and goes into its outbox, which sends it and tries again; its key (``birthdays:<account>:<day>``) lets
    the outbox take it only once a day, beside ``reminders_sent``."""
    if not mailer.configured(db):
        return 0
    sent = 0
    today = now.date()
    for account in db.scalars(select(Account).where(Account.deleted_at.is_(None), Account.blocked_at.is_(None))):
        prefs = reminders_of(account)
        if (
            not prefs["mail"]
            or not account.email
            or not account.email_confirmed
            or _prefs(account).get("reminders_sent") == today.isoformat()
        ):
            continue
        if now.strftime("%H:%M") < str(prefs["hour"]):
            continue
        groups = due(db, account, today)
        language = mailer.language_for(db, account)
        words = WORDS.get(language, WORDS["en"])
        if groups:
            body: list[str] = []
            blocks: list[str] = []
            for heading, lines in _lines(words, groups):
                body.append(heading)
                body += [f"  {line}" for line in lines]
                body.append("")
                blocks.append(
                    f'<p style="margin:0 0 14px 0"><strong>{html.escape(heading)}</strong><br>'
                    + "<br>".join(html.escape(line) for line in lines) + "</p>"
                )
            body.append(words["footer"])
            names = _names(groups)
            try:
                letter = nexpost.app_letters.write(
                    account.email, kind="birthdays", language=language,
                    subject=words["subject"].format(names=names), text="\n".join(body), body_html="".join(blocks),
                    paragraphs=(), footer=words["footer"], key=f"birthdays:{account.id}:{today.isoformat()}",
                )
                nexpost.outbox.queue(PostStore(db), letter)
                sent += 1
            except nexpost.MailError as exc:
                logger.warning("Birthday mail not queued account_id=%s code=%s", account.id, exc.code)
                continue
        row = db.get(Account, account.id)
        if row is not None:
            prefs_all = dict(_prefs(row))
            prefs_all["reminders_sent"] = today.isoformat()
            row.preferences = prefs_all
            db.commit()
    return sent


def push_message(words: dict[str, str], groups: list[tuple[str, list[Occasion]]], day: date) -> dict[str, str]:
    """The notification: the mail's subject as its title, one short line per group ("Heute: Ruth Hollis (wird 80)"),
    a tap opens the birthdays."""
    text = "\n".join(f"{heading}: {', '.join(lines)}" for heading, lines in _lines(words, groups))
    if len(text) > PUSH_CHARS:
        text = text[: PUSH_CHARS - 1].rstrip() + "…"
    return {
        "title": words["subject"].format(names=_names(groups))[:120],
        "body": text,
        "url": PUSH_URL,
        "tag": f"birthdays-{day.isoformat()}",
    }


def pushed_day(account: Account) -> str:
    """The day (``YYYY-MM-DD``) whose reminder went to the account's browsers; a browser signing up later that day
    waits for the next."""
    return str(_prefs(account).get("reminders_pushed") or "")


def _mark_pushed(db: Session, account: Account, stamp: str) -> None:
    row = db.get(Account, account.id)
    if row is not None and _prefs(row).get("reminders_pushed") != stamp:
        prefs = dict(_prefs(row))
        prefs["reminders_pushed"] = stamp
        row.preferences = prefs
        db.commit()


def send_pushes(db: Session, now: datetime) -> int:
    """Every account whose hour has come and that wants it in the browser gets one notification per browser with
    what is due today, the same as the mail, short. Once a day: per browser (``pushed_day``), and a browser that signs
    up later that day (again after a new sign-in, or a new one) starts with the account's day (``pushed_day()``). A
    browser its push service calls gone is removed; one out of reach is tried again at the next round,
    ``PUSH_TRIES`` times a day. Nothing goes to a blocked or deleted account (``reached``).
    The log names the account and the outcome, never a name or a day."""
    day = now.date()
    stamp = day.isoformat()
    sent = 0
    for account in reached(db):
        prefs = reminders_of(account)
        if not prefs["push"] or now.strftime("%H:%M") < str(prefs["hour"]):
            continue
        rows = [row for row in webpush.subscriptions(db, account.id) if row.pushed_day != stamp]
        if not rows:
            continue
        groups = due(db, account, day)
        if not groups:
            for row in rows:
                row.pushed_day = stamp
            db.commit()
            _mark_pushed(db, account, stamp)
            continue
        words = WORDS.get(mailer.language_for(db, account), WORDS["en"])
        payload = json.dumps(push_message(words, groups, day), ensure_ascii=False).encode("utf-8")
        reached_now = 0
        for row in rows:
            try:
                webpush.deliver(db, row, payload, topic=f"birthdays-{stamp}")
            except webpush.Gone:
                db.delete(row)
                logger.info("A browser's push subscription is gone; removing it account_id=%s", account.id)
            except webpush.Failed as exc:
                row.fails = row.fails + 1 if row.failed_day == stamp else 1
                row.failed_day = stamp
                if row.fails >= PUSH_TRIES:
                    row.pushed_day = stamp
                    logger.warning(
                        "Birthday notification given up for today account_id=%s tries=%s reason=%s",
                        account.id, row.fails, exc.code,
                    )
                else:
                    logger.warning(
                        "Birthday notification not delivered, tried again later account_id=%s try=%s reason=%s",
                        account.id, row.fails, exc.code,
                    )
            else:
                row.pushed_day = stamp
                row.last_ok_at = utcnow()
                reached_now += 1
            db.commit()
        _mark_pushed(db, account, stamp)
        if reached_now:
            logger.info("Birthday notification sent account_id=%s browsers=%s", account.id, reached_now)
        sent += reached_now
    return sent


def install() -> None:
    from . import cleanup

    def job() -> None:
        from ..db import SessionLocal

        with SessionLocal() as db:
            now = datetime.now().astimezone()
            mails = send_mails(db, now)
            pushes = send_pushes(db, now)
        if mails:
            logger.info("Birthday mails sent count=%s", mails)
        if pushes:
            logger.info("Birthday notifications sent count=%s", pushes)

    cleanup.register("birthday-mails", job, every=900)
