"""After a move: fetch what is new at the source ("Neue holen"), or send the contacts back there ("Zurück nach iCloud").

A moved book remembers where it came from (``MoveOrigin``: kind, address, the account's name, the book there), never
the password; both ways ask for it again and forget it afterwards. A book moved from Google has no password: both ways
take the token of the Google account the owner connected (``services/google``), found by its address.

Fetching what is new never overwrites what nexfolk has: a card unknown to nexfolk is offered as new (into a book of
the owner's choice, or "nicht holen", which is remembered); a card nexfolk knows (by its UID, in any book of the
owner, the trash included) only adds what nexfolk lacks: a telephone number, a mail address, an address or a web
address it does not have yet, a field that is empty in nexfolk. A contact deleted in nexfolk stays deleted.

Sending back writes only what the source lacks (by UID), each card as nexfolk keeps it; nothing at the source is
deleted or overwritten. iCloud has one address book: every book of nexfolk becomes a list there (a group card with
its members, an existing list of the same name is added to). Another CardDAV server gets the book's name as a
category on each card it receives.
"""

from __future__ import annotations

import logging
import re
import uuid
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote, urljoin

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import error
from ..models import Account, utcnow
from ..models_folk import AddressBook, Contact, MoveOrigin
from . import folk, sources, vcard

logger = logging.getLogger("nexfolk.sources")

#: What "ergänzen" may add, by field: lists get entries nexfolk lacks, the others fill an empty field.
LISTS = ("phones", "emails", "addresses", "urls")
SINGLE = ("prefix", "middle", "suffix", "nickname", "org", "department", "title", "birthday", "note")


def remember(db: Session, book: AddressBook, kind: str, url: str, user: str, href: str) -> None:
    db.merge(MoveOrigin(book_id=book.id, kind=kind, url=url, user=user, href=href, skipped=[], moved_at=utcnow()))


def origin_of(db: Session, account: Account, book_id: str) -> tuple[AddressBook, MoveOrigin]:
    book = folk.owned(db, account, book_id)
    origin = db.get(MoveOrigin, book.id)
    if origin is None:
        raise error("not_moved", "This address book was not moved from iCloud or a CardDAV server.", 404)
    return book, origin


# ---- What is new at the source ----


@dataclass
class Remote:
    uid: str
    text: str
    fields: vcard.Fields


@dataclass
class News:
    new: list[Remote] = field(default_factory=list)
    #: (remote card, the contact in nexfolk, the fields it would add)
    supplement: list[tuple[Remote, Contact, list[str]]] = field(default_factory=list)


def _remote_cards(db: Session, account: Account, origin: MoveOrigin, user: str, password: str) -> list[Remote]:
    with sources.client_for(db, account.id, origin.kind, user, password) as client:
        found = {book.url: book for book in sources._find(client, origin.url)}
        if origin.href not in found:
            raise sources.SourceError("source_book_missing", "This address book is not there any more.", 422)
        texts = sources.fetch_cards(client, origin.href)
    out = []
    for text in texts:
        try:
            lines, fields = vcard.parse(text)
        except vcard.VCardError:
            continue
        uid = vcard.uid_of(lines)
        if uid and sources._kind(lines) != "group" and vcard.display_name(fields):
            out.append(Remote(uid, text, fields))
    return out


def _known(db: Session, account: Account) -> dict[str, Contact]:
    """The owner's contacts by UID, in every book it may change, those in the trash too."""
    ids = [book.id for book, right in folk.visible_books(db, account) if right in (folk.OWN, folk.RIGHT_WRITE)]
    out: dict[str, Contact] = {}
    for contact in db.scalars(select(Contact).where(Contact.book_id.in_(ids))) if ids else []:
        out.setdefault(contact.uid, contact)
    return out


def _digits(value: str) -> str:
    return re.sub(r"\D", "", value)


def _same(kind: str, a: dict[str, Any], b: dict[str, Any]) -> bool:
    if kind == "phones":
        return _digits(a["value"])[-9:] == _digits(b["value"])[-9:]
    if kind == "addresses":
        return (a["street"].strip().lower(), a["city"].strip().lower()) == (
            b["street"].strip().lower(),
            b["city"].strip().lower(),
        )
    return a["value"].strip().lower() == b["value"].strip().lower()


def additions(have: vcard.Fields, there: vcard.Fields) -> tuple[vcard.Fields, list[str]]:
    """``have`` with what ``there`` adds to it, and the names of the fields that grew."""
    merged = vcard.Fields(**have.as_dict())
    grown: list[str] = []
    for kind in LISTS:
        mine = list(getattr(merged, kind))
        extra = [item for item in getattr(there, kind) if not any(_same(kind, item, own) for own in mine)]
        if extra:
            setattr(merged, kind, mine + extra)
            grown.append(kind)
    for name in SINGLE:
        value = getattr(there, name)
        if name == "birthday" and not re.match(r"^\d{4}-\d{2}-\d{2}$", value or ""):
            continue
        if value and not getattr(merged, name):
            setattr(merged, name, value)
            grown.append(name)
    return merged, grown


def news(db: Session, account: Account, book_id: str, user: str, password: str) -> News:
    _, origin = origin_of(db, account, book_id)
    known = _known(db, account)
    skipped = set(origin.skipped or [])
    out = News()
    for remote in _remote_cards(db, account, origin, user or origin.user, password):
        contact = known.get(remote.uid)
        if contact is None:
            if remote.uid not in skipped:
                out.new.append(remote)
            continue
        if contact.deleted_at is not None:
            continue
        _, have = vcard.parse(contact.vcard)
        _, grown = additions(have, remote.fields)
        if grown:
            out.supplement.append((remote, contact, grown))
    return out


@dataclass
class Pulled:
    created: int = 0
    supplemented: int = 0
    skipped: int = 0


def pull(
    db: Session,
    account: Account,
    book_id: str,
    user: str,
    password: str,
    take: dict[str, str],
    supplement: list[str],
) -> Pulled:
    """``take`` maps a new card's UID to the book it goes into, or "" for "nicht holen"; ``supplement`` the UIDs of
    known contacts to add to. What the source has now counts; whatever changed since the list was shown."""
    book, origin = origin_of(db, account, book_id)
    for target in {t for t in take.values() if t}:
        folk.writable(db, account, target)
    found = news(db, account, book_id, user, password)
    result = Pulled()
    skipped = list(origin.skipped or [])
    for remote in found.new:
        if remote.uid not in take:
            continue
        target = take[remote.uid]
        if not target:
            if remote.uid not in skipped:
                skipped.append(remote.uid)
            result.skipped += 1
            continue
        sources.import_cards(db, account, db.get(AddressBook, target), [remote.text])
        result.created += 1
    wanted = set(supplement)
    for remote, contact, _ in found.supplement:
        if remote.uid not in wanted:
            continue
        _, have = vcard.parse(contact.vcard)
        merged, _ = additions(have, remote.fields)
        folk.update_contact(db, account, contact.id, {"fields": merged.as_dict()}, None)
        result.supplemented += 1
    origin = db.get(MoveOrigin, book.id)
    assert origin is not None
    origin.skipped = skipped
    origin.pulled_at = utcnow()
    db.commit()
    logger.info(
        "Fetched what is new book=%s created=%d supplemented=%d skipped=%d",
        book.id,
        result.created,
        result.supplemented,
        result.skipped,
    )
    return result


# ---- Back to the source ----


@dataclass
class Back:
    sent: int = 0
    there: int = 0
    lists: list[str] = field(default_factory=list)


def _with_category(text: str, name: str) -> str:
    """The card as nexfolk keeps it, with the book's name among its categories (another server's way of a list)."""
    lines = text.replace("\r\n", "\n").split("\n")
    for index, line in enumerate(lines):
        if line.upper().startswith("CATEGORIES:"):
            present = [vcard.unescape(part) for part in re.split(r"(?<!\\),", line.split(":", 1)[1])]
            if name not in present:
                lines[index] = line + "," + vcard.escape(name)
            return "\r\n".join(lines)
    end = max(i for i, line in enumerate(lines) if line.upper().startswith("END:VCARD"))
    lines.insert(end, "CATEGORIES:" + vcard.escape(name))
    return "\r\n".join(lines)


def _group_card(name: str, members: list[str], uid: str | None = None) -> str:
    body = [
        "BEGIN:VCARD",
        "VERSION:3.0",
        "PRODID:-//nexfolk//EN",
        "UID:" + (uid or vcard.new_uid()),
        "N:" + vcard.escape(name),
        "FN:" + vcard.escape(name),
        "X-ADDRESSBOOKSERVER-KIND:group",
        *[f"X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:{member}" for member in members],
        "END:VCARD",
    ]
    return "\r\n".join(vcard.fold(line) for line in body) + "\r\n"


def back(
    db: Session,
    account: Account,
    kind: str,
    url: str,
    user: str,
    password: str,
    href: str,
    book_ids: list[str],
    *,
    dry_run: bool,
) -> Back:
    """The contacts of the owner's books ``book_ids`` into the book ``href`` at the source. ``dry_run`` only counts."""
    from .readalong import _etags, _fetch, _write

    books = [folk.owned(db, account, book_id) for book_id in book_ids]
    if not books:
        raise error("books_missing", "Choose at least one address book.", 422)
    out = Back()
    with sources.client_for(db, account.id, kind, user, password) as client:
        found = {book.url: book for book in sources._find(client, url)}
        if href not in found:
            raise sources.SourceError("source_book_missing", "This address book is not there any more.", 422)
        etags = _etags(client, href)
        remote: dict[str, tuple[str, str, str]] = {}
        groups: dict[str, tuple[str, str, list[vcard.Line]]] = {}
        for card_href, text, etag in _fetch(client, href, list(etags)):
            try:
                lines = vcard.cards(text)[0]
            except (vcard.VCardError, IndexError):
                continue
            uid = vcard.uid_of(lines)
            if sources._kind(lines) == "group":
                name = next((vcard.unescape(line.value) for line in lines if line.name == "FN"), "")
                groups.setdefault(name, (card_href, etag or etags.get(card_href, ""), lines))
            elif uid:
                remote[uid] = (card_href, text, etag)
        for book in books:
            members: list[str] = []
            for contact in db.scalars(
                select(Contact).where(Contact.book_id == book.id, Contact.deleted_at.is_(None)).order_by(Contact.uid)
            ):
                members.append(contact.uid)
                if contact.uid in remote:
                    out.there += 1
                    continue
                out.sent += 1
                if dry_run:
                    continue
                text = contact.vcard if kind == "icloud" else _with_category(contact.vcard, book.name)
                target = urljoin(href, quote(f"{contact.uid}.vcf", safe="@+-._"))
                answer = _write(client, "PUT", target, text, {"If-None-Match": "*"})
                if answer.status_code not in (200, 201, 204, 412):
                    raise sources.SourceError("source_write_failed", "The server did not take a contact.")
                remote[contact.uid] = (target, text, "")
            if kind != "icloud" or not members:
                continue
            out.lists.append(book.name)
            if dry_run:
                continue
            existing = groups.get(book.name)
            if existing is None:
                target = urljoin(href, f"{str(uuid.uuid4()).upper()}.vcf")
                answer = _write(client, "PUT", target, _group_card(book.name, members), {"If-None-Match": "*"})
            else:
                group_href, etag, lines = existing
                present = sources._members(lines)
                card = _group_card(book.name, present + [m for m in members if m not in present], vcard.uid_of(lines))
                answer = _write(client, "PUT", group_href, card, {"If-Match": etag} if etag else {})
            if answer.status_code not in (200, 201, 204):
                raise sources.SourceError("source_write_failed", "The server did not take a list.")
    if not dry_run:
        for book in books:
            origin = db.get(MoveOrigin, book.id)
            if origin is not None:
                origin.returned_at = utcnow()
        db.commit()
        logger.info("Sent back to the source books=%d sent=%d there=%d", len(books), out.sent, out.there)
    return out
