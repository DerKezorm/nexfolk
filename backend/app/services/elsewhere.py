"""In den anderen Apps: what the connected nex apps have about the contact the account looks at (verbinden 0.1.13,
decisions V49 to V53).

nexfolk uses one narrow purpose at each of four partners (catalog: ``CATALOG.uses("nexfolk", partner)`` with
``person=True``): nextime ``events.about`` (the next event with the person), nextasks ``tasks.about`` (open tasks
about the person), nexmail ``mails.about`` (how many mails and when the last came, never a title) and nexpaper
``documents.about`` (documents from the person). It asks when a contact is opened, only partners the account is
connected with; disconnecting ends it, as the question goes through the connection.

What goes out (V53, the card and the consent page say so): the contact's name (given and family name, else the
organisation or nickname), up to ten mail addresses and up to ten telephone numbers, as the account sees them. Nothing
else of the card. The answers are kept a short while per account, contact and partner (``KEEP``), so that going back
and forth between contacts does not ask every time; a changed name, address or number asks anew. A partner that does
not answer, refuses, rests or has nothing (``count`` 0) is left out without a word.
"""

from __future__ import annotations

import logging
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.orm import Session

from ..db import SessionLocal
from ..models import Account
from ..vendor import nexverbinden
from . import folk, vcard
from .verbinden import CONFIG, VerbindenStore

logger = logging.getLogger("nexfolk.verbinden")

#: Seconds an answer is kept per account, contact and partner.
KEEP = 120
#: At most this many answers kept at once; the oldest go first.
MOST_KEPT = 2000
_PHONE = re.compile(r"[0-9+()./ \-]+")

_kept: dict[tuple[int, str, str], tuple[float, tuple[Any, ...], dict[str, Any] | None]] = {}
_lock = threading.Lock()


def person_of(fields: vcard.Fields) -> nexverbinden.Person:
    """What nexfolk sends about a contact: the name, mail addresses and numbers the module takes (at most ten each)."""
    name = " ".join(part for part in (fields.given, fields.family) if part.strip()) or fields.org or fields.nickname
    name = re.sub(r"\s+", " ", name).strip()[: nexverbinden.persons.MAX_NAME]
    mails: list[str] = []
    for entry in fields.emails:
        value = entry["value"].strip().lower()
        if "@" in value and 3 <= len(value) <= nexverbinden.persons.MAX_MAIL and value not in mails:
            mails.append(value)
    phones: list[str] = []
    for entry in fields.phones:
        value = re.sub(r"\s+", " ", entry["value"]).strip()
        if value and len(value) <= nexverbinden.persons.MAX_PHONE and _PHONE.fullmatch(value) and value not in phones:
            phones.append(value)
    most = nexverbinden.persons.MOST
    return nexverbinden.Person(name=name, mails=tuple(mails[:most]), phones=tuple(phones[:most]))


def partners_asked(db: Session, account_id: int) -> list[tuple[str, str]]:
    """``(partner, purpose)`` for every partner the account is connected with and asks about a person there, in the
    catalog's order."""
    connected = {connection.partner for connection in VerbindenStore(db).connections(account_id)}
    found: list[tuple[str, str]] = []
    for partner in CONFIG.catalog.partners(CONFIG.app_name):
        if partner not in connected:
            continue
        for purpose in CONFIG.catalog.uses(CONFIG.app_name, partner):
            if CONFIG.catalog.purpose(partner, purpose).person:
                found.append((partner, purpose))
    return found


def _ask(account_id: int, partner: str, purpose: str, person: nexverbinden.Person) -> dict[str, Any] | None:
    """One partner, in its own session (the module keeps the connection's state as it goes)."""
    with SessionLocal() as db:
        try:
            store = VerbindenStore(db)
            return nexverbinden.about(store, CONFIG, account_id, partner, purpose, person, datetime.now(UTC))
        except nexverbinden.Refused as refusal:
            logger.info(
                "Asked about a person, no answer partner=%s purpose=%s code=%s", partner, purpose, refusal.code
            )
            return None
        except Exception:
            logger.exception("Asked about a person, failed partner=%s purpose=%s", partner, purpose)
            return None


def _keep(key: tuple[int, str, str], question: tuple[Any, ...], found: dict[str, Any] | None) -> None:
    with _lock:
        if len(_kept) >= MOST_KEPT:
            for old in sorted(_kept, key=lambda k: _kept[k][0])[: MOST_KEPT // 4]:
                del _kept[old]
        _kept[key] = (time.monotonic() + KEEP, question, found)


def _kept_answer(key: tuple[int, str, str], question: tuple[Any, ...]) -> tuple[bool, dict[str, Any] | None]:
    with _lock:
        held = _kept.get(key)
    if held is None or held[0] < time.monotonic() or held[1] != question:
        return False, None
    return True, held[2]


def forget(account_id: Any, partner: str | None = None) -> None:
    """Drop what is kept for the account (for one partner, after "Trennen")."""
    with _lock:
        for key in [k for k in _kept if k[0] == int(account_id) and (partner is None or k[2] == partner)]:
            del _kept[key]


def about_contact(db: Session, account: Account, contact_id: str) -> list[dict[str, Any]]:
    """What the connected apps have about one contact the account sees: ``[{"app", "purpose", "count", "next",
    "last", "open"}]`` in the catalog's order, only those with something to show."""
    contact, _right = folk.visible_contact(db, account, contact_id)
    asked = partners_asked(db, account.id)
    if not asked:
        return []
    _, fields = vcard.parse(contact.vcard)
    person = person_of(fields)
    if not (person.name or person.mails or person.phones):
        return []
    question = (person.name, person.mails, person.phones)
    answers: dict[str, dict[str, Any] | None] = {}
    missing: list[tuple[str, str]] = []
    for partner, purpose in asked:
        held, found = _kept_answer((account.id, contact.id, partner), question)
        if held:
            answers[partner] = found
        else:
            missing.append((partner, purpose))
    if missing:
        with ThreadPoolExecutor(max_workers=len(missing)) as pool:
            futures = {
                partner: pool.submit(_ask, account.id, partner, purpose, person) for partner, purpose in missing
            }
        for partner, future in futures.items():
            answers[partner] = future.result()
            _keep((account.id, contact.id, partner), question, answers[partner])
    out = []
    for partner, purpose in asked:
        found = answers.get(partner)
        if not found or not found.get("count"):
            continue
        out.append({"app": partner, "purpose": purpose, **found})
    return out
