"""Address books, their shares, contacts, labels and the trash: who may see and change what.

An address book belongs to its owner, who shares it with other accounts to read or to change. Everybody who sees a
book sees its contacts with everything nexfolk keeps beside the card (relations, anniversaries); what one account
keeps for itself (favourite, labels, gift ideas) nobody else ever sees. Deleted contacts wait 30 days in the trash.

A relation goes both ways (``_mirror``): "Ehefrau – Ruth" on Herbert gives Ruth "Ehemann – Herbert" (the kinds and
their other sides in ``services/relations``); changing or removing it changes or removes the other side. The other
side is only written where the account may change it and never into a book read along. A relation to a contact in
the trash stays stored but is not shown, so it is back with the contact; one to a contact gone for good goes.
"""

from __future__ import annotations

import hashlib
import logging
import re
from dataclasses import fields as dataclass_fields
from datetime import timedelta
from typing import Any

from fastapi import HTTPException
from sqlalchemy import Text, cast, delete, func, select
from sqlalchemy.orm import Session, object_session

from ..db import sort_key
from ..errors import error
from ..models import Account, utcnow
from ..models_folk import (
    LEGACY_WRITE,
    RIGHT_EDIT,
    RIGHTS,
    AddressBook,
    BookShare,
    CardChange,
    Contact,
    ContactPersonal,
    Label,
    RemoteDelete,
    SourceLink,
)
from . import relations, symbols, vcard

logger = logging.getLogger("nexfolk.contacts")

OWN = "own"
TRASH_DAYS = 30
MAX_BOOKS = 200
MAX_LABELS = 200
FIELD_NAMES = tuple(f.name for f in dataclass_fields(vcard.Fields) if f.name not in ("photo", "photo_type"))


# ---- Books and rights ----


def _shares(db: Session, book_ids: list[str]) -> dict[str, list[BookShare]]:
    """The shares of the books as their owner sees them. A share with a deleted account stays for its 30 days, so that
    bringing it back is whole, but nobody sees it (E33); it goes when the account goes for good."""
    out: dict[str, list[BookShare]] = {book_id: [] for book_id in book_ids}
    if book_ids:
        query = (
            select(BookShare)
            .join(Account, Account.id == BookShare.account_id)
            .where(BookShare.book_id.in_(book_ids), Account.deleted_at.is_(None))
            .order_by(BookShare.id)
        )
        for share in db.scalars(query):
            out[share.book_id].append(share)
    return out


def visible_books(db: Session, account: Account) -> list[tuple[AddressBook, str]]:
    """The books an account sees, each with its right: ``own``, ``edit`` or ``read``."""
    own = db.scalars(select(AddressBook).where(AddressBook.owner_id == account.id)).all()
    shared = db.execute(
        select(AddressBook, BookShare.right)
        .join(BookShare, BookShare.book_id == AddressBook.id)
        .join(Account, Account.id == AddressBook.owner_id)
        .where(BookShare.account_id == account.id, Account.deleted_at.is_(None))
    ).all()
    books = [(book, OWN) for book in own] + [(book, right) for book, right in shared]
    return sorted(books, key=lambda pair: (pair[1] != OWN, sort_key(pair[0].name)))


def outside(right: str) -> dict[str, str]:
    """A right as ``/api/v1`` and MCP name it: ``right`` as before 0.3.0 (``own``, ``write``, ``read``), so that a
    program written against it keeps working, and ``level`` in the names of the shared module teilen (``owner``,
    ``edit``, ``read``)."""
    if right == OWN:
        return {"right": OWN, "level": "owner"}
    return {"right": LEGACY_WRITE if right == RIGHT_EDIT else right, "level": right}


def right_of(db: Session, account: Account, book_id: str) -> tuple[AddressBook, str]:
    book = db.get(AddressBook, book_id)
    if book is not None:
        if book.owner_id == account.id:
            return book, OWN
        share = db.scalar(select(BookShare).where(BookShare.book_id == book_id, BookShare.account_id == account.id))
        owner = db.get(Account, book.owner_id)
        if share is not None and owner is not None and owner.deleted_at is None:
            return book, share.right
    raise error("book_not_found", "This address book does not exist or is not shared with you.", 404)


def writable(db: Session, account: Account, book_id: str) -> AddressBook:
    book, right = right_of(db, account, book_id)
    if right not in (OWN, RIGHT_EDIT) or (book.source_kind and not book.source_write):
        raise error("book_read_only", "You may only read this address book.", 403)
    return book


def owned(db: Session, account: Account, book_id: str) -> AddressBook:
    book, right = right_of(db, account, book_id)
    if right != OWN:
        raise error("book_not_yours", "Only the owner may do this.", 403)
    return book


def book_out(
    db: Session, book: AddressBook, right: str, shares: list[BookShare], counts: dict[str, int]
) -> dict[str, Any]:
    return {
        "id": book.id,
        "name": book.name,
        "color": book.color,
        "icon": book.icon,
        "owner": book.owner_id,
        "right": right,
        "origin": book.origin,
        "count": counts.get(book.id, 0),
        # The owner sees with whom the book is shared; the others only who owns it.
        "shares": [{"account": s.account_id, "right": s.right} for s in shares] if right == OWN else [],
        "source": _source_out(db, book) if book.source_kind else None,
        # Where a moved book came from, for its owner only (the name of an Apple ID is the owner's business).
        "moved": _moved_out(db, book) if right == OWN else None,
    }


def _moved_out(db: Session, book: AddressBook) -> dict[str, Any] | None:
    from ..models_folk import MoveOrigin

    origin = db.get(MoveOrigin, book.id)
    if origin is None:
        return None
    return {
        "kind": origin.kind,
        "user": origin.user,
        "url": origin.url,
        "href": origin.href,
        "at": origin.moved_at.isoformat(),
        "pulled_at": origin.pulled_at.isoformat() if origin.pulled_at else None,
        "returned_at": origin.returned_at.isoformat() if origin.returned_at else None,
        # Whether a password is kept (never the password): the page asks for one only without it.
        "password_kept": bool(origin.password_enc),
    }


def _source_out(db: Session, book: AddressBook) -> dict[str, Any]:
    from ..models_folk import SourceLink

    link = db.scalar(select(SourceLink).where(SourceLink.book_id == book.id))
    return {
        "kind": book.source_kind,
        "write": book.source_write,
        "user": link.user if link else "",
        "last_sync_at": link.last_sync_at.isoformat() if link and link.last_sync_at else None,
        "error": link.last_error if link else "",
    }


def books_out(db: Session, account: Account) -> list[dict[str, Any]]:
    books = visible_books(db, account)
    ids = [book.id for book, _ in books]
    shares = _shares(db, ids)
    counts = (
        dict(
            db.execute(
                select(Contact.book_id, func.count())
                .where(Contact.book_id.in_(ids), Contact.deleted_at.is_(None))
                .group_by(Contact.book_id)
            ).all()
        )
        if ids
        else {}
    )
    return [book_out(db, book, right, shares[book.id], counts) for book, right in books]


def _clean_name(name: str, label: bool = False) -> str:
    name = " ".join(name.split())
    if not name:
        if label:
            raise error("label_name_missing", "Enter a name.", 422)
        raise error("book_name_missing", "Enter a name.", 422)
    return name[:100]


def _clean_icon(icon: str) -> str:
    """The symbol of a book: empty (the usual look) or a lucide name of the kit's catalogue (``services.symbols``); a
    short name of before, from a page still open since then, is taken as the lucide name it meant."""
    clean = symbols.clean(icon)
    if clean is None:
        raise error("book_icon_invalid", "This is not the name of a symbol.", 422)
    return clean


def create_book(db: Session, account: Account, name: str, color: str, icon: str = "") -> AddressBook:
    icon = _clean_icon(icon)
    if db.scalar(select(func.count()).select_from(AddressBook).where(AddressBook.owner_id == account.id)) >= MAX_BOOKS:
        raise error("too_many_books", "You have reached the limit of address books.", 409)
    book = AddressBook(owner_id=account.id, name=_clean_name(name), color=color, icon=icon)
    db.add(book)
    db.commit()
    logger.info("Address book created owner=%s", account.name)
    return book


def update_book(
    db: Session, account: Account, book_id: str, name: str | None, color: str | None, icon: str | None = None
) -> AddressBook:
    book = owned(db, account, book_id)
    if name is not None:
        book.name = _clean_name(name)
    if color is not None:
        book.color = color
    if icon is not None:
        book.icon = _clean_icon(icon)
    db.commit()
    return book


def delete_book(db: Session, account: Account, book_id: str) -> None:
    book = owned(db, account, book_id)
    _forget_relations_to(db, set(db.scalars(select(Contact.id).where(Contact.book_id == book.id))))
    db.delete(book)
    db.commit()
    _forget_default(db, book_id)
    logger.info("Address book deleted owner=%s", account.name)


def grant(db: Session, book_id: str, other_id: int, level: str) -> None:
    """Shares the book with an account at ``level`` (``read``, ``edit``), or changes the level of its share; the
    shared module teilen decided before that the asker may (``services/teilen_store.py``). The caller commits."""
    if level not in RIGHTS:
        raise error("invalid_input", "The input is not valid.", 422)
    share = db.scalar(select(BookShare).where(BookShare.book_id == book_id, BookShare.account_id == other_id))
    if share is None:
        db.add(BookShare(book_id=book_id, account_id=other_id, right=level))
        logger.info("Address book shared with=%s right=%s", other_id, level)
    else:
        share.right = level


def ungrant(db: Session, book_id: str, other_id: int) -> None:
    """Ends a share: taken back by the owner, or left by the person itself. The book stops being the person's
    standard book. The caller commits."""
    db.execute(delete(BookShare).where(BookShare.book_id == book_id, BookShare.account_id == other_id))
    _forget_default(db, book_id, other_id, commit=False)


def people(db: Session) -> list[dict[str, Any]]:
    """The accounts of this server, to share a book with and to name owners: name and display name, nothing more."""
    rows = db.scalars(select(Account).where(Account.deleted_at.is_(None)).order_by(Account.id)).all()
    return [
        {
            "id": a.id,
            "name": a.name,
            "display_name": a.shown_name,
            "has_avatar": a.avatar_at is not None,
            "blocked": a.blocked_at is not None,
        }
        for a in rows
    ]


# ---- The default book ----


def default_book(db: Session, account: Account, books: list[dict[str, Any]] | None = None) -> str:
    prefs = account.preferences if isinstance(account.preferences, dict) else {}
    chosen = str(prefs.get("default_book") or "")
    books = books if books is not None else books_out(db, account)
    writable_ids = [b["id"] for b in books if b["right"] in (OWN, RIGHT_EDIT)]
    if chosen in writable_ids:
        return chosen
    own = [b["id"] for b in books if b["right"] == OWN]
    return own[0] if own else (writable_ids[0] if writable_ids else "")


def set_default_book(db: Session, account: Account, book_id: str) -> None:
    writable(db, account, book_id)
    row = db.get(Account, account.id)
    assert row is not None
    prefs = dict(row.preferences) if isinstance(row.preferences, dict) else {}
    prefs["default_book"] = book_id
    row.preferences = prefs
    db.commit()


def _forget_default(db: Session, book_id: str, account_id: int | None = None, *, commit: bool = True) -> None:
    rows = db.scalars(select(Account)).all() if account_id is None else [db.get(Account, account_id)]
    for row in rows:
        if row is not None and isinstance(row.preferences, dict) and row.preferences.get("default_book") == book_id:
            prefs = dict(row.preferences)
            prefs.pop("default_book", None)
            row.preferences = prefs
    if commit:
        db.commit()


# ---- The view of the list ----

#: The columns the table of contacts may show, as the page names them.
VIEW_COLUMNS = ("org", "department", "title", "phone", "email", "city", "birthday", "book", "labels", "note", "updated")
VIEW_MODES = ("list", "table")
DEFAULT_VIEW: dict[str, Any] = {"mode": "list", "columns": ["org", "phone", "email", "book"]}


def view_of(account: Account) -> dict[str, Any]:
    """How the account last left the list of contacts (a list or a table, and the table's columns)."""
    prefs = account.preferences if isinstance(account.preferences, dict) else {}
    view = prefs.get("view")
    if not isinstance(view, dict) or view.get("mode") not in VIEW_MODES or not isinstance(view.get("columns"), list):
        return {"mode": DEFAULT_VIEW["mode"], "columns": list(DEFAULT_VIEW["columns"])}
    return {"mode": view["mode"], "columns": [c for c in view["columns"] if c in VIEW_COLUMNS]}


def set_view(db: Session, account: Account, mode: str, columns: list[str]) -> None:
    if mode not in VIEW_MODES or any(column not in VIEW_COLUMNS for column in columns):
        raise error("view_invalid", "This view is not known.", 422)
    row = db.get(Account, account.id)
    assert row is not None
    prefs = dict(row.preferences) if isinstance(row.preferences, dict) else {}
    prefs["view"] = {"mode": mode, "columns": list(dict.fromkeys(columns))}
    row.preferences = prefs
    db.commit()


# ---- Contacts ----


def etag_of(card: str) -> str:
    return hashlib.sha256(card.encode("utf-8")).hexdigest()[:32]


def _clean_fields(data: dict[str, Any]) -> vcard.Fields:
    out = vcard.Fields()
    for key in ("prefix", "given", "middle", "family", "suffix", "nickname", "org", "department", "title", "note"):
        setattr(out, key, str(data.get(key) or "").strip() if key != "note" else str(data.get(key) or "").rstrip())
    # One kind of line break, as the card keeps it (``vcard.escape``): "a\r\nb" from a program is "a\nb" in nexfolk too.
    out.note = out.note.replace("\r\n", "\n").replace("\r", "\n")
    out.phones = [
        {"kind": p["kind"], "value": p["value"].strip()} for p in data.get("phones") or [] if p["value"].strip()
    ]
    out.emails = [
        {"kind": e["kind"], "value": e["value"].strip()} for e in data.get("emails") or [] if e["value"].strip()
    ]
    out.urls = [{"kind": u["kind"], "value": u["value"].strip()} for u in data.get("urls") or [] if u["value"].strip()]
    out.addresses = [
        {key: str(a.get(key) or "").strip() for key in ("kind", "street", "postcode", "city", "region", "country")}
        for a in data.get("addresses") or []
    ]
    out.addresses = [a for a in out.addresses if any(a[k] for k in ("street", "postcode", "city", "region", "country"))]
    out.birthday = vcard.without_omitted_year(str(data.get("birthday") or ""))
    return out


def _stored_fields(fields: vcard.Fields) -> dict[str, Any]:
    data = fields.as_dict()
    data.pop("photo", None)
    data.pop("photo_type", None)
    # What is read out of the card: a birthday without its year is not in it (it lies in ``extra``).
    if not str(data.get("birthday") or "")[:4].isdigit():
        data["birthday"] = ""
    return data


def _sort_name(fields: vcard.Fields) -> str:
    if fields.given or fields.family:
        return sort_key(f"{fields.family or fields.given} {fields.given}")
    return sort_key(fields.org or fields.nickname)


def _changed(db: Session, book: AddressBook, resource: str, gone: bool = False, from_source: bool = False) -> None:
    """A card of the book changed (or left it): the book counts up, and the phones learn it at their next sync. In a
    book read along, a change made in nexfolk still has to go back to the source."""
    book.revision = (book.revision or 0) + 1
    db.add(CardChange(book_id=book.id, revision=book.revision, resource=resource, gone=gone))
    if book.source_kind and not from_source:
        db.flush()
        for contact in db.scalars(select(Contact).where(Contact.book_id == book.id, Contact.resource == resource)):
            contact.remote_dirty = True


def _remember_remote(db: Session, contacts: list[Contact]) -> None:
    """Cards that leave a book read along for good (moved out, purged): deleted at the source at the next sync."""
    from ..models_folk import RemoteDelete

    for contact in contacts:
        book = db.get(AddressBook, contact.book_id)
        if book is not None and book.source_kind and contact.remote_href:
            db.add(RemoteDelete(book_id=book.id, href=contact.remote_href, etag=contact.remote_etag))
            contact.remote_href = contact.remote_etag = ""


def _personal(db: Session, account: Account, ids: list[str]) -> dict[str, ContactPersonal]:
    if not ids:
        return {}
    rows = db.scalars(
        select(ContactPersonal).where(ContactPersonal.account_id == account.id, ContactPersonal.contact_id.in_(ids))
    )
    return {row.contact_id: row for row in rows}


def _relations_of(contact: Contact) -> list[dict[str, str]]:
    extra = contact.extra if isinstance(contact.extra, dict) else {}
    return [dict(r) for r in extra.get("relations") or [] if isinstance(r, dict) and r.get("contact")]


def _live(db: Session, ids: set[str]) -> set[str]:
    """Of these contacts the ones that exist and are not in the trash."""
    if not ids:
        return set()
    return set(db.scalars(select(Contact.id).where(Contact.id.in_(ids), Contact.deleted_at.is_(None))))


def _live_for(db: Session, contacts: list[Contact]) -> set[str]:
    return _live(db, {r["contact"] for contact in contacts for r in _relations_of(contact)})


def contact_out(contact: Contact, personal: ContactPersonal | None, live: set[str] | None = None) -> dict[str, Any]:
    """A contact as the page and the API see it. A relation to a contact in the trash (or gone) is left out; ``live``
    names the contacts that are not, when the caller knows them already."""
    extra = contact.extra if isinstance(contact.extra, dict) else {}
    if live is None:
        session = object_session(contact)
        live = _live_for(session, [contact]) if session is not None else None
    fields = dict(contact.fields or {})
    # A birthday without its year stays in nexfolk; the card has none then.
    if not fields.get("birthday") and extra.get("birthday"):
        fields["birthday"] = extra["birthday"]
    return {
        "id": contact.id,
        "book": contact.book_id,
        "fields": fields,
        "has_photo": contact.has_photo,
        "relations": [r for r in _relations_of(contact) if live is None or r["contact"] in live],
        "anniversaries": extra.get("anniversaries") or [],
        "account": extra.get("account"),
        "personal": {
            "favorite": bool(personal and personal.favorite),
            "labels": list(personal.labels or []) if personal else [],
            "ideas": list(personal.ideas or []) if personal else [],
        },
        "etag": contact.etag,
        "updated_at": contact.updated_at.isoformat(),
        "updated_by": contact.updated_by,
        "from_device": contact.from_device,
    }


def contacts_out(db: Session, account: Account, book_ids: list[str]) -> list[dict[str, Any]]:
    rows = (
        db.scalars(
            select(Contact)
            .where(Contact.book_id.in_(book_ids), Contact.deleted_at.is_(None))
            .order_by(Contact.sort_name)
        ).all()
        if book_ids
        else []
    )
    personal = _personal(db, account, [row.id for row in rows])
    live = _live_for(db, list(rows))
    return [contact_out(row, personal.get(row.id), live) for row in rows]


def visible_contact(db: Session, account: Account, contact_id: str, *, deleted: bool = False) -> tuple[Contact, str]:
    contact = db.get(Contact, contact_id)
    if contact is None or (contact.deleted_at is not None) != deleted:
        raise error("contact_not_found", "This contact does not exist.", 404)
    try:
        book, right = right_of(db, account, contact.book_id)
    except Exception as exc:
        raise error("contact_not_found", "This contact does not exist.", 404) from exc
    # A book read along without writing back: its cards only change at the source.
    if book.source_kind and not book.source_write:
        right = "read"
    return contact, right


def _clean_relations(given: list[dict[str, Any]], own_id: str | None) -> list[dict[str, str]]:
    """Relations as stored: the kind without stray spaces, none to the contact itself, none twice."""
    seen: set[tuple[str, str]] = set()
    out = []
    for relation in given:
        kind = " ".join(str(relation["kind"]).split())[:60]
        other = str(relation["contact"])
        if not other or other == own_id or (relations.key(kind), other) in seen:
            continue
        seen.add((relations.key(kind), other))
        out.append({"kind": kind, "contact": other})
    return out[:100]


def _extra(
    data: dict[str, Any], birthday: str, old: dict[str, Any] | None, own_id: str | None = None
) -> dict[str, Any]:
    extra = dict(old or {})
    extra["relations"] = _clean_relations(data.get("relations") or [], own_id)
    extra["anniversaries"] = [
        {"kind": str(t["kind"])[:60], "date": str(t["date"])} for t in data.get("anniversaries") or []
    ]
    extra["account"] = data.get("account")
    extra["birthday"] = birthday if birthday.startswith("--") else ""
    return extra


def _set_personal(db: Session, account: Account, contact_id: str, data: dict[str, Any] | None) -> None:
    if data is None:
        return
    row = db.scalar(
        select(ContactPersonal).where(
            ContactPersonal.contact_id == contact_id, ContactPersonal.account_id == account.id
        )
    )
    if row is None:
        row = ContactPersonal(contact_id=contact_id, account_id=account.id)
        db.add(row)
    own_labels = set(db.scalars(select(Label.id).where(Label.account_id == account.id)))
    row.favorite = bool(data.get("favorite"))
    row.labels = [label for label in dict.fromkeys(data.get("labels") or []) if label in own_labels]
    row.ideas = [
        {"text": str(i["text"])[:500], "done": bool(i.get("done")), "year": i.get("year")}
        for i in data.get("ideas") or []
        if str(i.get("text") or "").strip()
    ][:200]


def create_contact(db: Session, account: Account, book_id: str, data: dict[str, Any]) -> Contact:
    book = writable(db, account, book_id)
    fields = _clean_fields(data.get("fields") or {})
    if not vcard.display_name(fields):
        raise error("contact_name_missing", "Enter a name or a company.", 422)
    uid = vcard.new_uid()
    card = vcard.write(None, None, fields, uid)
    contact = Contact(
        book_id=book.id,
        uid=uid,
        resource=uid + ".vcf",
        vcard=card,
        fields=_stored_fields(fields),
        has_photo=False,
        extra=_extra(data, fields.birthday, None),
        etag=etag_of(card),
        sort_name=_sort_name(fields),
        updated_by=account.id,
    )
    db.add(contact)
    db.flush()
    _set_personal(db, account, contact.id, data.get("personal"))
    _changed(db, book, contact.resource)
    _mirror(db, account, contact, [], _relations_of(contact))
    db.commit()
    return contact


def update_contact(db: Session, account: Account, contact_id: str, data: dict[str, Any], etag: str | None) -> Contact:
    contact, right = visible_contact(db, account, contact_id)
    shared_changes = any(key in data for key in ("fields", "relations", "anniversaries", "account", "book"))
    if shared_changes:
        if right not in (OWN, RIGHT_EDIT):
            raise error("book_read_only", "You may only read this address book.", 403)
        if etag and etag != contact.etag:
            raise error("contact_changed", "Somebody changed this contact in the meantime.", 409)
    if "fields" in data:
        lines, old = vcard.parse(contact.vcard)
        new = _clean_fields(data["fields"])
        if not vcard.display_name(new):
            raise error("contact_name_missing", "Enter a name or a company.", 422)
        new.photo, new.photo_type = old.photo, old.photo_type
        _rewrite(contact, lines, old, new)
        birthday = new.birthday
    else:
        birthday = (contact.extra or {}).get("birthday", "") if isinstance(contact.extra, dict) else ""
    before = _relations_of(contact)
    if any(key in data for key in ("fields", "relations", "anniversaries", "account")):
        old_extra = contact.extra if isinstance(contact.extra, dict) else {}
        merged = {
            "relations": old_extra.get("relations"),
            "anniversaries": old_extra.get("anniversaries"),
            "account": old_extra.get("account"),
            **{k: data[k] for k in ("relations", "anniversaries", "account") if k in data},
        }
        if "relations" in data:
            # A relation to a contact in the trash is not shown, so it never comes back from the page: it stays.
            hidden = {r["contact"] for r in before} - _live(db, {r["contact"] for r in before})
            in_trash = set(db.scalars(select(Contact.id).where(Contact.id.in_(hidden)))) if hidden else set()
            merged["relations"] = list(data["relations"] or []) + [r for r in before if r["contact"] in in_trash]
        contact.extra = _extra(merged, birthday, old_extra, contact.id)
        if "relations" in data:
            _mirror(db, account, contact, before, _relations_of(contact))
    if "book" in data and data["book"] != contact.book_id:
        _move(db, account, contact, str(data["book"]))
    if shared_changes:
        _touched(db, account, contact)
    if "personal" in data:
        _set_personal(db, account, contact.id, data["personal"])
    db.commit()
    return contact


# ---- Relations both ways ----


def _pointing_at(db: Session, contact_ids: set[str], book_ids: list[str] | None = None) -> list[Contact]:
    """The contacts (not in the trash) with a relation to one of these, in these books (``None``: in any)."""
    if not contact_ids:
        return []
    query = select(Contact).where(Contact.deleted_at.is_(None), cast(Contact.extra, Text).like('%"contact"%'))
    if book_ids is not None:
        query = query.where(Contact.book_id.in_(book_ids))
    return [c for c in db.scalars(query) if any(r["contact"] in contact_ids for r in _relations_of(c))]


def gender_of(db: Session, contact_id: str, book_ids: list[str] | None, prefer: str = "de") -> str | None:
    """A contact's gender, as far as the relations others give it say ("Ehemann", "Mutter"), when they agree; nexfolk
    keeps no gender of its own (the phones' cards carry none)."""
    kinds = [
        r["kind"]
        for other in _pointing_at(db, {contact_id}, book_ids)
        if other.id != contact_id
        for r in _relations_of(other)
        if r["contact"] == contact_id
    ]
    return relations.gender_from(kinds, prefer)


def _may_mirror_into(db: Session, account: Account, other: Contact) -> bool:
    """The other side is written only where the account may change it, never into a book read along (its source
    decides what is in it) and never into a contact in the trash."""
    if other.deleted_at is not None:
        return False
    try:
        book, right = right_of(db, account, other.book_id)
    except HTTPException:
        return False
    return right in (OWN, RIGHT_EDIT) and not book.source_kind


def _kinds_for(given: list[dict[str, str]], other_id: str) -> list[str]:
    return [r["kind"] for r in given if r["contact"] == other_id]


def _mirror(
    db: Session, account: Account, contact: Contact, before: list[dict[str, str]], after: list[dict[str, str]]
) -> None:
    """The other side of every relation of ``contact`` that changed: added, changed or removed on the other person as
    well. A relation that did not change only fills a gap: the other person gets its other side when it has no
    relation to this contact at all (one of before both ways, or one the account could not write then)."""
    prefer = relations.language_of(account)
    gender: list[str | None] = []
    visible = [book.id for book, _ in visible_books(db, account)]
    for other_id in dict.fromkeys(r["contact"] for r in before + after):
        if other_id == contact.id:
            continue
        here = _kinds_for(after, other_id)
        changed = sorted(map(relations.key, here)) != sorted(map(relations.key, _kinds_for(before, other_id)))
        other = db.get(Contact, other_id)
        if other is None or not _may_mirror_into(db, account, other):
            continue
        theirs = _relations_of(other)
        if not changed and (_kinds_for(theirs, contact.id) or not here):
            continue
        if not gender:
            gender.append(gender_of(db, contact.id, visible, prefer))
        mirrored = relations.aligned(theirs, contact.id, here, gender[0], prefer)[:100]
        if mirrored != theirs:
            other.extra = {**(other.extra if isinstance(other.extra, dict) else {}), "relations": mirrored}
            _touched(db, account, other)


def _writers(db: Session, book_id: str) -> set[int]:
    book = db.get(AddressBook, book_id)
    if book is None:
        return set()
    may_change = (RIGHT_EDIT, LEGACY_WRITE)
    shares = db.scalars(
        select(BookShare.account_id).where(BookShare.book_id == book_id, BookShare.right.in_(may_change))
    )
    return {book.owner_id, *shares}


def one_sided_relations(db: Session) -> list[tuple[str, str, list[str]]]:
    """The relations of before 0.3.0 that get their other side once (``db._relations_both_ways``): of a kind that is
    the same either way round, to a contact not in the trash and not in a book read along, which has no relation back
    yet, and which an account that may change the first contact's book may change too. Answers (the other person,
    this contact, the other sides to add), all worked out before anything is written."""
    plan: list[tuple[str, str, list[str]]] = []
    writers: dict[str, set[int]] = {}
    languages: dict[str, str] = {}

    def may(book_id: str) -> set[int]:
        if book_id not in writers:
            writers[book_id] = _writers(db, book_id)
        return writers[book_id]

    def language(book: AddressBook) -> str:
        if book.id not in languages:
            languages[book.id] = relations.language_of(db.get(Account, book.owner_id))
        return languages[book.id]

    with_relations = select(Contact).where(Contact.deleted_at.is_(None), cast(Contact.extra, Text).like('%"contact"%'))
    for contact in db.scalars(with_relations).all():
        mine = _relations_of(contact)
        for other_id in dict.fromkeys(r["contact"] for r in mine):
            other = db.get(Contact, other_id) if other_id != contact.id else None
            book = db.get(AddressBook, other.book_id) if other is not None else None
            if other is None or book is None or other.deleted_at is not None or book.source_kind:
                continue
            if _kinds_for(_relations_of(other), contact.id) or not may(contact.book_id) & may(other.book_id):
                continue
            prefer = language(book)
            kinds = [kind for kind in _kinds_for(mine, other_id) if relations.symmetric(kind, prefer)]
            if not kinds:
                continue
            gender = gender_of(db, contact.id, None, prefer)
            plan.append((other_id, contact.id, [relations.counterpart(kind, gender, prefer) for kind in kinds]))
    return plan


def add_other_sides(db: Session, plan: list[tuple[str, str, list[str]]]) -> int:
    """Writes what ``one_sided_relations`` worked out. Nothing reaches the phones (relations stay in nexfolk), and the
    contact keeps who changed it last."""
    added = 0
    for other_id, contact_id, kinds in plan:
        other = db.get(Contact, other_id)
        if other is None:
            continue
        theirs = _relations_of(other)
        if _kinds_for(theirs, contact_id):
            continue
        new = _clean_relations(theirs + [{"kind": kind, "contact": contact_id} for kind in kinds], other.id)
        added += len(new) - len(theirs)
        other.extra = {**(other.extra if isinstance(other.extra, dict) else {}), "relations": new}
    db.commit()
    return added


def _forget_relations_to(db: Session, gone: set[str]) -> None:
    """Contacts gone for good: the relations others had to them go too (in the trash they only were not shown)."""
    for other in _pointing_at(db, gone):
        if other.id in gone:
            continue
        other.extra = {
            **(other.extra if isinstance(other.extra, dict) else {}),
            "relations": [r for r in _relations_of(other) if r["contact"] not in gone],
        }


def _rewrite(contact: Contact, lines: list[vcard.Line], old: vcard.Fields, new: vcard.Fields) -> None:
    """The card with the new fields (only the lines of what changed written anew), and what is read out of it."""
    card = vcard.write(lines, old, new, contact.uid)
    contact.vcard, contact.fields, contact.etag = card, _stored_fields(new), etag_of(card)
    contact.sort_name = _sort_name(new)


BIRTHDAYS_ON_CARDS = "birthdays_without_year_on_cards"


def birthdays_off_the_cards(db: Session) -> list[Contact]:
    """Contacts whose birthday without its year lies only beside the card (up to 0.7.0 it never went into it)."""
    out = []
    for contact in db.scalars(select(Contact).where(Contact.deleted_at.is_(None))):
        extra = contact.extra if isinstance(contact.extra, dict) else {}
        if not str(extra.get("birthday") or "").startswith("--"):
            continue
        try:
            _, fields = vcard.parse(contact.vcard)
        except vcard.VCardError:
            continue
        if not fields.birthday:
            out.append(contact)
    return out


def birthdays_onto_cards(db: Session) -> int:
    """Each birthday without its year into its card (the way Apple writes it), so that the phones get the day; the
    phones and a source read along learn it like any change. Answers how many cards changed."""
    done = 0
    for contact in birthdays_off_the_cards(db):
        lines, old = vcard.parse(contact.vcard)
        new = vcard.Fields(**old.as_dict())
        new.birthday = str(contact.extra["birthday"])
        _rewrite(contact, lines, old, new)
        contact.updated_at = utcnow()
        book = db.get(AddressBook, contact.book_id)
        if book is not None:
            _changed(db, book, contact.resource)
        done += 1
    db.commit()
    return done


BIRTHDAYS_OF_1604 = "birthdays_of_1604_without_year"


def birthdays_in_1604(db: Session) -> list[Contact]:
    """Contacts whose birthday was read with Apple's stand-in year 1604 as if it were the year (up to 0.8.1)."""
    return [
        contact
        for contact in db.scalars(select(Contact))
        if isinstance(contact.fields, dict)
        and str(contact.fields.get("birthday") or "").startswith(vcard.OMITTED_YEAR + "-")
    ]


def birthdays_of_1604_without_year(db: Session) -> int:
    """Each birthday read as one of 1604 becomes one without its year, the way nexfolk keeps those (beside the card).
    The card stays as it is: it is in Apple's form already, so neither the phones nor a source read along see a change.
    Answers how many contacts changed."""
    done = 0
    for contact in birthdays_in_1604(db):
        fields = dict(contact.fields)
        extra = dict(contact.extra) if isinstance(contact.extra, dict) else {}
        extra["birthday"] = vcard.without_omitted_year(str(fields["birthday"]))
        fields["birthday"] = ""
        contact.fields, contact.extra = fields, extra
        done += 1
    db.commit()
    return done


def _touched(db: Session, account: Account, contact: Contact) -> None:
    """A contact changed by the account: who and when, and the phones (or the source) learn it."""
    contact.updated_at = utcnow()
    contact.updated_by = account.id
    book = db.get(AddressBook, contact.book_id)
    if book is not None:
        _changed(db, book, contact.resource)


def _move(db: Session, account: Account, contact: Contact, target_id: str) -> None:
    source = writable(db, account, contact.book_id)
    target = writable(db, account, target_id)
    old_resource = contact.resource
    _remember_remote(db, [contact])
    if db.scalar(
        select(Contact.id).where(Contact.book_id == target.id, Contact.uid == contact.uid, Contact.id != contact.id)
    ):
        # The same card is in the target already (a copy): the moved one gets a UID of its own.
        lines, fields = vcard.parse(contact.vcard)
        contact.uid = vcard.new_uid()
        lines = [line for line in lines if line.name != "UID"]
        contact.vcard = vcard.write(lines, fields, fields, contact.uid)
        contact.etag = etag_of(contact.vcard)
    contact.book_id = target.id
    contact.resource = contact.uid + ".vcf"
    contact.from_device = ""
    _changed(db, source, old_resource, gone=True)
    _changed(db, target, contact.resource)


def move_contacts(db: Session, account: Account, ids: list[str], target_id: str) -> int:
    moved = 0
    writable(db, account, target_id)
    for contact_id in ids:
        contact, right = visible_contact(db, account, contact_id)
        if right in (OWN, RIGHT_EDIT) and contact.book_id != target_id:
            _move(db, account, contact, target_id)
            contact.updated_at, contact.updated_by = utcnow(), account.id
            moved += 1
    db.commit()
    return moved


def copy_contacts(db: Session, account: Account, ids: list[str], target_id: str) -> list[str]:
    """Copies of contacts into a book the account may change: each a contact of its own (a new UID, the card otherwise
    as it is, the same things beside it), the account's own favourite, labels and ideas with it. Reading the original
    is enough. A contact already in the book is left out. Answers the ids of the copies."""
    target = writable(db, account, target_id)
    wanted = list(dict.fromkeys(ids))
    mine = _personal(db, account, wanted)
    copies: list[str] = []
    for contact_id in wanted:
        contact, _ = visible_contact(db, account, contact_id)
        if contact.book_id == target.id:
            continue
        uid = vcard.new_uid()
        card = vcard.with_uid(contact.vcard, uid)
        copy = Contact(
            book_id=target.id,
            uid=uid,
            resource=uid + ".vcf",
            vcard=card,
            fields=dict(contact.fields or {}),
            has_photo=contact.has_photo,
            extra=dict(contact.extra) if isinstance(contact.extra, dict) else {},
            etag=etag_of(card),
            sort_name=contact.sort_name,
            updated_by=account.id,
        )
        db.add(copy)
        db.flush()
        own = mine.get(contact.id)
        if own is not None:
            db.add(
                ContactPersonal(
                    contact_id=copy.id,
                    account_id=account.id,
                    favorite=own.favorite,
                    labels=list(own.labels or []),
                    ideas=list(own.ideas or []),
                )
            )
        # As a new contact: the phones get it at their next sync, a book read along hands it on to its source.
        _changed(db, target, copy.resource)
        copies.append(copy.id)
    db.commit()
    return copies


#: What a change of many contacts at once may set: the fields of the work.
BULK_FIELDS = ("org", "department", "title")


def bulk_edit(db: Session, account: Account, ids: list[str], values: dict[str, str]) -> tuple[int, int]:
    """Company, department or position of many contacts at once, as a change of each would (only those lines of the
    card new, the phones and the source told). A contact that has these values already stays as it is; one in a book
    the account may only read is skipped. Answers how many changed and how many were skipped."""
    values = {key: str(value).strip() for key, value in values.items() if key in BULK_FIELDS}
    changed = skipped = 0
    for contact_id in dict.fromkeys(ids):
        contact, right = visible_contact(db, account, contact_id)
        if right not in (OWN, RIGHT_EDIT):
            skipped += 1
            continue
        lines, old = vcard.parse(contact.vcard)
        if all(getattr(old, key) == value for key, value in values.items()):
            continue
        new = vcard.Fields(**old.as_dict())
        for key, value in values.items():
            setattr(new, key, value)
        if not vcard.display_name(new):
            # Clearing the company of a contact that has nothing else would leave it without a name.
            skipped += 1
            continue
        _rewrite(contact, lines, old, new)
        _touched(db, account, contact)
        changed += 1
    db.commit()
    return changed, skipped


def export_selection(db: Session, account: Account, ids: list[str]) -> str:
    """The cards of the chosen contacts the account sees, in the order chosen, as one file (as ``export.vcf``)."""
    books = [book.id for book, _ in visible_books(db, account)]
    wanted = list(dict.fromkeys(ids))
    query = select(Contact).where(Contact.id.in_(wanted), Contact.book_id.in_(books), Contact.deleted_at.is_(None))
    rows = {row.id: row for row in db.scalars(query)} if books else {}
    cards = (rows[contact_id].vcard for contact_id in wanted if contact_id in rows)
    return "".join(card if card.endswith("\r\n") else card + "\r\n" for card in cards)


def sorted_in(db: Session, account: Account, contact_id: str) -> None:
    contact, right = visible_contact(db, account, contact_id)
    if right not in (OWN, RIGHT_EDIT):
        raise error("book_read_only", "You may only read this address book.", 403)
    contact.from_device = ""
    db.commit()


def photo(db: Session, account: Account, contact_id: str) -> tuple[bytes, str]:
    import base64

    contact, _ = visible_contact(db, account, contact_id)
    fields = vcard.read(vcard.cards(contact.vcard)[0]) if contact.has_photo else None
    if not fields or not fields.photo:
        raise error("not_found", "Not found.", 404)
    return base64.b64decode(fields.photo), "image/png" if fields.photo_type == "PNG" else "image/jpeg"


def photo_source(db: Session, account: Account, contact_id: str) -> tuple[bytes, int, int, Any, bool]:
    """What the square of a contact's photo is chosen in: the picture nexfolk cut the photo from, with the square
    chosen then (``True``), or, where there is none or a phone put another photo into the card since, the card's photo
    itself with all of it chosen (``False``). 404 without a photo."""
    import base64
    import hashlib

    from ..models_immich import ContactPhotoSource
    from . import avatars

    contact, _ = visible_contact(db, account, contact_id)
    fields = vcard.read(vcard.cards(contact.vcard)[0]) if contact.has_photo else None
    if not fields or not fields.photo:
        raise error("not_found", "Not found.", 404)
    photo = base64.b64decode(fields.photo)
    kept = db.get(ContactPhotoSource, contact.id)
    if kept is not None and kept.photo_hash == hashlib.sha256(photo).hexdigest():
        crop = avatars.Crop(kept.x, kept.y, kept.size)
        return kept.picture, kept.width, kept.height, avatars.fitted(crop, kept.width, kept.height), True
    try:
        data, width, height = avatars.photo_source(photo)
    except avatars.AvatarError as exc:
        raise error("not_found", "Not found.", 404) from exc
    return data, width, height, avatars.middle(width, height), False


def set_photo(db: Session, account: Account, contact_id: str, picture: bytes | None,
              source: tuple[bytes, int, int, Any] | None = None) -> Contact:
    """A new photo of a contact (a JPEG ``avatars.contact_photo`` or ``avatars.cut`` made), or none: into the card,
    onto every phone at its next sync, back to the source of a book read along. ``source``: the picture it was cut
    from with its width, height and square (``avatars.Crop``), kept beside the card so that the square can be moved
    again; without it (or without a photo) what was kept goes."""
    import base64
    import hashlib

    from ..models_immich import ContactPhotoSource

    contact, right = visible_contact(db, account, contact_id)
    if right not in (OWN, RIGHT_EDIT):
        raise error("book_read_only", "You may only read this address book.", 403)
    kept = db.get(ContactPhotoSource, contact.id)
    if picture is not None and source is not None:
        data, width, height, crop = source
        if kept is None:
            kept = ContactPhotoSource(contact_id=contact.id)
            db.add(kept)
        kept.picture, kept.width, kept.height = data, width, height
        kept.x, kept.y, kept.size = crop.x, crop.y, crop.size
        kept.photo_hash = hashlib.sha256(picture).hexdigest()
    elif kept is not None:
        db.delete(kept)
    lines, old = vcard.parse(contact.vcard)
    new = vcard.Fields(**old.as_dict())
    new.photo, new.photo_type = (base64.b64encode(picture).decode("ascii"), "JPEG") if picture else ("", "")
    card = vcard.write(lines, old, new, contact.uid)
    contact.vcard, contact.etag, contact.has_photo = card, etag_of(card), bool(picture)
    contact.updated_at, contact.updated_by = utcnow(), account.id
    book = db.get(AddressBook, contact.book_id)
    if book is not None:
        _changed(db, book, contact.resource)
    db.commit()
    return contact


# ---- Labels and personal ----


def labels_out(db: Session, account: Account) -> list[dict[str, Any]]:
    rows = db.scalars(select(Label).where(Label.account_id == account.id).order_by(Label.position, Label.id))
    return [{"id": r.id, "name": r.name, "color": r.color} for r in rows]


def create_label(db: Session, account: Account, name: str, color: str) -> Label:
    count = db.scalar(select(func.count()).select_from(Label).where(Label.account_id == account.id)) or 0
    if count >= MAX_LABELS:
        raise error("too_many_labels", "You have reached the limit of labels.", 409)
    label = Label(account_id=account.id, name=_clean_name(name, label=True)[:60], color=color, position=count)
    db.add(label)
    db.commit()
    return label


def _own_label(db: Session, account: Account, label_id: str) -> Label:
    label = db.get(Label, label_id)
    if label is None or label.account_id != account.id:
        raise error("label_not_found", "This label does not exist.", 404)
    return label


def update_label(db: Session, account: Account, label_id: str, name: str | None, color: str | None) -> Label:
    label = _own_label(db, account, label_id)
    if name is not None:
        label.name = _clean_name(name, label=True)[:60]
    if color is not None:
        label.color = color
    db.commit()
    return label


def delete_label(db: Session, account: Account, label_id: str) -> None:
    label = _own_label(db, account, label_id)
    for row in db.scalars(select(ContactPersonal).where(ContactPersonal.account_id == account.id)):
        if row.labels and label.id in row.labels:
            row.labels = [x for x in row.labels if x != label.id]
    db.delete(label)
    db.commit()


def set_label(db: Session, account: Account, ids: list[str], label_id: str, on: bool) -> None:
    _own_label(db, account, label_id)
    for contact_id in ids:
        contact, _ = visible_contact(db, account, contact_id)
        row = db.scalar(
            select(ContactPersonal).where(
                ContactPersonal.contact_id == contact.id, ContactPersonal.account_id == account.id
            )
        )
        if row is None:
            row = ContactPersonal(contact_id=contact.id, account_id=account.id, labels=[], ideas=[])
            db.add(row)
        current = list(row.labels or [])
        row.labels = list(dict.fromkeys([*current, label_id])) if on else [x for x in current if x != label_id]
    db.commit()


# ---- Trash ----


def delete_contacts(db: Session, account: Account, ids: list[str]) -> int:
    gone = 0
    now = utcnow()
    for contact_id in ids:
        contact, right = visible_contact(db, account, contact_id)
        if right not in (OWN, RIGHT_EDIT):
            continue
        contact.deleted_at, contact.deleted_by = now, account.id
        book = db.get(AddressBook, contact.book_id)
        if book is not None:
            _changed(db, book, contact.resource, gone=True)
        gone += 1
    db.commit()
    return gone


def trash_out(db: Session, account: Account) -> list[dict[str, Any]]:
    ids = [book.id for book, right in visible_books(db, account) if right in (OWN, RIGHT_EDIT)]
    rows = (
        db.scalars(
            select(Contact)
            .where(Contact.book_id.in_(ids), Contact.deleted_at.is_not(None))
            .order_by(Contact.deleted_at.desc())
        ).all()
        if ids
        else []
    )
    personal = _personal(db, account, [row.id for row in rows])
    live = _live_for(db, list(rows))
    out = []
    for row in rows:
        item = contact_out(row, personal.get(row.id), live)
        assert row.deleted_at is not None
        item["deleted_at"] = row.deleted_at.isoformat()
        item["deleted_by"] = row.deleted_by
        item["purge_at"] = (row.deleted_at + timedelta(days=TRASH_DAYS)).isoformat()
        out.append(item)
    return out


def restore(db: Session, account: Account, contact_id: str) -> Contact:
    contact, right = visible_contact(db, account, contact_id, deleted=True)
    if right not in (OWN, RIGHT_EDIT):
        raise error("book_read_only", "You may only read this address book.", 403)
    contact.deleted_at = contact.deleted_by = None
    book = db.get(AddressBook, contact.book_id)
    if book is not None:
        _changed(db, book, contact.resource)
    db.commit()
    return contact


def purge(db: Session, account: Account, contact_id: str | None) -> int:
    """One contact from the trash for good, or (``None``) every contact of the trash the account may change."""
    if contact_id is not None:
        contact, right = visible_contact(db, account, contact_id, deleted=True)
        if right not in (OWN, RIGHT_EDIT):
            raise error("book_read_only", "You may only read this address book.", 403)
        _remember_remote(db, [contact])
        _forget_relations_to(db, {contact.id})
        db.delete(contact)
        db.commit()
        return 1
    ids = [book.id for book, right in visible_books(db, account) if right in (OWN, RIGHT_EDIT)]
    gone = list(db.scalars(select(Contact).where(Contact.book_id.in_(ids), Contact.deleted_at.is_not(None))))
    _remember_remote(db, gone)
    _forget_relations_to(db, {contact.id for contact in gone})
    result = db.execute(delete(Contact).where(Contact.book_id.in_(ids), Contact.deleted_at.is_not(None)))
    db.commit()
    return int(result.rowcount or 0)  # type: ignore[attr-defined]


def purge_expired(db: Session) -> int:
    before = utcnow() - timedelta(days=TRASH_DAYS)
    gone = list(db.scalars(select(Contact).where(Contact.deleted_at.is_not(None), Contact.deleted_at < before)))
    _remember_remote(db, gone)
    _forget_relations_to(db, {contact.id for contact in gone})
    result = db.execute(delete(Contact).where(Contact.deleted_at.is_not(None), Contact.deleted_at < before))
    db.commit()
    return int(result.rowcount or 0)  # type: ignore[attr-defined]


# ---- Accounts that go ----


def count_owned(db: Session, account_id: int) -> tuple[int, int, int, int]:
    """Contacts in the account's own books, how many of them sit in books shared with others, the own books, and how
    many of those are shared (the question before the operator deletes the account: numbers only)."""
    books = db.scalars(select(AddressBook.id).where(AddressBook.owner_id == account_id)).all()
    if not books:
        return 0, 0, 0, 0
    total = (
        db.scalar(
            select(func.count()).select_from(Contact).where(Contact.book_id.in_(books), Contact.deleted_at.is_(None))
        )
        or 0
    )
    shared_books = set(db.scalars(select(BookShare.book_id).where(BookShare.book_id.in_(books))))
    shared = (
        db.scalar(
            select(func.count())
            .select_from(Contact)
            .where(Contact.book_id.in_(shared_books), Contact.deleted_at.is_(None))
        )
        or 0
    )
    return int(total), int(shared), len(books), len(shared_books)


def hand_on(db: Session, account_id: int) -> None:
    """An account goes for good: a book it shared for changing goes to the first who may change it, instead of
    disappearing; every other book of it goes with it. A book it read along from iCloud, Google or a CardDAV server
    becomes nexfolk's own on the way (``_keep_as_own``): the login there was the old owner's and goes with the
    account."""
    for book in db.scalars(select(AddressBook).where(AddressBook.owner_id == account_id)).all():
        heir = db.scalar(
            select(BookShare)
            .join(Account, Account.id == BookShare.account_id)
            .where(BookShare.book_id == book.id, BookShare.right == RIGHT_EDIT, Account.deleted_at.is_(None))
            .order_by(BookShare.id)
        )
        if heir is None:
            _forget_relations_to(db, set(db.scalars(select(Contact.id).where(Contact.book_id == book.id))))
            db.delete(book)
            continue
        book.owner_id = heir.account_id
        db.delete(heir)
        if book.source_kind:
            _keep_as_own(db, book)
        logger.info("Address book handed on to account id=%s", heir.account_id)
    db.commit()


def _keep_as_own(db: Session, book: AddressBook) -> None:
    """A book read along becomes nexfolk's own: its contacts stay as they are, nothing goes to the source any more,
    and from now on it reaches phones like any other book (as ``google._keep_as_own`` does on "Trennen")."""
    from . import sources

    for link in db.scalars(select(SourceLink).where(SourceLink.book_id == book.id)):
        db.delete(link)
    for gone in db.scalars(select(RemoteDelete).where(RemoteDelete.book_id == book.id)):
        db.delete(gone)
    for contact in db.scalars(select(Contact).where(Contact.book_id == book.id)):
        contact.remote_href, contact.remote_etag, contact.remote_dirty = "", "", False
    book.source_kind = ""
    book.source_write = True
    book.origin = sources.stamp("Mitgelesen, eigenes Adressbuch seit")


def install() -> None:
    """The contacts report to the frame: what an account owns, and what happens when it goes for good."""
    from . import cleanup, content

    def counter(db: Session, account_id: int) -> content.Counts:
        total, shared, books, shared_books = count_owned(db, account_id)
        return content.Counts(notes=total, shared=shared, books=books, shared_books=shared_books)

    def purged(db: Session, account_id: int) -> None:
        hand_on(db, account_id)

    def expired() -> None:
        from ..db import SessionLocal

        with SessionLocal() as db:
            gone = purge_expired(db)
        if gone:
            logger.info("Trash emptied of contacts older than %s days count=%s", TRASH_DAYS, gone)

    content.register_counter(counter)
    content.on_purged(purged)
    cleanup.register("contacts-trash", expired)

    def setups() -> None:
        from ..db import SessionLocal
        from . import devices

        with SessionLocal() as db:
            devices.forget_expired(db)

    cleanup.register("device-setups", setups)


# ---- What phones write (CardDAV) ----

MAX_CARD_BYTES = 1024 * 1024


def books_for_device(db: Session, account: Account, chosen: list[str] | None) -> list[tuple[AddressBook, str]]:
    """The books a device gets: those the account sees, narrowed to the device's choice when it made one."""
    # A book read along goes to the phone from its source, never through nexfolk too (it would stand there twice).
    books = [(book, right) for book, right in visible_books(db, account) if not book.source_kind]
    if chosen is None:
        return books
    wanted = set(chosen)
    return [(book, right) for book, right in books if book.id in wanted]


def card_of(db: Session, book_id: str, resource: str) -> Contact | None:
    return db.scalar(
        select(Contact).where(Contact.book_id == book_id, Contact.resource == resource, Contact.deleted_at.is_(None))
    )


def put_card(
    db: Session,
    account: Account | None,
    book: AddressBook,
    resource: str,
    text: str,
    device: str,
    mark_new: bool = True,
    from_source: bool = False,
) -> tuple[Contact, bool]:
    """A card as a phone sends it: kept as it is, the standard fields read out of it. Answers the contact and whether
    it is new. A new card counts as made on that phone until somebody sorts it in ("Neu vom Handy")."""
    lines, fields = vcard.parse(text)
    birthday = fields.birthday
    contact = card_of(db, book.id, resource)
    created = contact is None
    if contact is None:
        uid = vcard.uid_of(lines)
        if not uid:
            uid = vcard.new_uid()
            text = vcard.write(lines, fields, fields, uid)
        contact = Contact(
            book_id=book.id, uid=uid[:255], resource=resource, from_device=device[:100] if mark_new else "", extra={}
        )
        db.add(contact)
    old_extra = contact.extra if isinstance(contact.extra, dict) else {}
    extra = dict(old_extra)
    # A birthday without its year from the phone (Apple's way) lies beside the card; one with its year replaces it.
    if birthday.startswith("--"):
        extra["birthday"] = birthday
    elif birthday:
        extra["birthday"] = ""
    contact.extra = extra
    contact.vcard = text
    contact.fields = _stored_fields(fields)
    contact.has_photo = bool(fields.photo)
    contact.etag = etag_of(text)
    contact.sort_name = _sort_name(fields)
    contact.updated_at = utcnow()
    contact.updated_by = account.id if account is not None else None
    db.flush()
    _changed(db, book, resource, from_source=from_source)
    db.commit()
    return contact, created


def delete_card(db: Session, account: Account, book: AddressBook, contact: Contact) -> None:
    """Deleted on a phone: into the trash like any other, for 30 days."""
    contact.deleted_at, contact.deleted_by = utcnow(), account.id
    _changed(db, book, contact.resource, gone=True)
    db.commit()


def changes_since(db: Session, book: AddressBook, since: int) -> list[tuple[str, bool]]:
    """The cards changed after revision ``since``, each once with its last state: gone or there."""
    rows = db.execute(
        select(CardChange.resource, CardChange.gone, CardChange.revision)
        .where(CardChange.book_id == book.id, CardChange.revision > since)
        .order_by(CardChange.revision)
    ).all()
    last: dict[str, bool] = {}
    for resource, gone, _ in rows:
        last[resource] = gone
    present = (
        set(
            db.scalars(
                select(Contact.resource).where(
                    Contact.book_id == book.id, Contact.deleted_at.is_(None), Contact.resource.in_(list(last))
                )
            )
        )
        if last
        else set()
    )
    return [(resource, resource not in present) for resource in last]


# ---- Duplicates ----


def _phone_key(number: str) -> str:
    """A number as digits a reader would call the same: ``+49 561 1``, ``0049 5611`` and ``0561 1`` meet."""
    digits = re.sub(r"\D", "", number)
    if number.strip().startswith("+"):
        digits = "00" + digits
    if digits.startswith("0049"):
        digits = "0" + digits[4:]
    return digits if len(digits) >= 6 else ""


def _pair(a: str, b: str) -> tuple[str, str]:
    return (a, b) if a < b else (b, a)


def duplicates(db: Session, account: Account, contacts: list[dict[str, Any]]) -> list[dict[str, str]]:
    """Pairs among the contacts the account sees that look like the same person: the same number, the same mail
    address, or the same name with the same company. Pairs the account called two people stay out."""
    from ..models_folk import DuplicateDismissal

    dismissed = {
        (row.first_id, row.second_id)
        for row in db.scalars(select(DuplicateDismissal).where(DuplicateDismissal.account_id == account.id))
    }
    seen: dict[str, str] = {}
    pairs: dict[tuple[str, str], tuple[str, str, str]] = {}

    def meet(key: str, contact_id: str, reason: str, kind: str, value: str = "") -> None:
        if not key:
            return
        other = seen.setdefault(key, contact_id)
        if other != contact_id:
            pair = _pair(other, contact_id)
            if pair not in dismissed:
                pairs.setdefault(pair, (reason, kind, value))

    for contact in contacts:
        fields = contact["fields"]
        for phone in fields.get("phones") or []:
            value = phone["value"]
            meet("tel:" + _phone_key(value), contact["id"], f"Gleiche Nummer {value}", "number", value)
        for mail in fields.get("emails") or []:
            meet(
                "mail:" + mail["value"].strip().casefold(),
                contact["id"],
                f"Gleiche Mailadresse {mail['value']}",
                "mail",
                mail["value"],
            )
        name = f"{fields.get('given', '')} {fields.get('family', '')}".strip().casefold()
        if name:
            meet(f"name:{name}|{(fields.get('org') or '').strip().casefold()}", contact["id"], "Gleicher Name", "name")
    # ``reason`` is the German sentence of before (kept for whoever reads it); ``kind`` and ``value`` let a page say it
    # in its own language: "number", "mail" or "name", and the number or address they share.
    return [
        {"a": a, "b": b, "reason": reason, "kind": kind, "value": value}
        for (a, b), (reason, kind, value) in pairs.items()
    ]


def dismiss(db: Session, account: Account, first: str, second: str) -> None:
    from ..models_folk import DuplicateDismissal

    for contact_id in (first, second):
        visible_contact(db, account, contact_id)
    a, b = _pair(first, second)
    exists = db.scalar(
        select(DuplicateDismissal).where(
            DuplicateDismissal.account_id == account.id,
            DuplicateDismissal.first_id == a,
            DuplicateDismissal.second_id == b,
        )
    )
    if exists is None:
        db.add(DuplicateDismissal(account_id=account.id, first_id=a, second_id=b))
        db.commit()


def _union(first: list[dict[str, Any]], second: list[dict[str, Any]], key: Any) -> list[dict[str, Any]]:
    keys = {key(item) for item in first}
    return first + [item for item in second if key(item) not in keys]


def merge(db: Session, account: Account, keep_id: str, drop_id: str) -> Contact:
    """``drop`` into ``keep``: what ``keep`` lacks comes from ``drop`` (numbers, addresses, birthday, empty fields,
    relations, anniversaries, the account's own labels and ideas); then ``drop`` goes into the trash when the account
    may change its book, else it stays where it is."""
    keep, keep_right = visible_contact(db, account, keep_id)
    drop, drop_right = visible_contact(db, account, drop_id)
    if keep_right not in (OWN, RIGHT_EDIT):
        raise error("book_read_only", "You may only read this address book.", 403)
    mine = _personal(db, account, [keep.id, drop.id])
    a, b = contact_out(keep, mine.get(keep.id)), contact_out(drop, mine.get(drop.id))
    _repoint(db, account, drop.id, keep.id)
    fields = dict(a["fields"])
    other = b["fields"]
    for name in ("prefix", "given", "middle", "family", "suffix", "nickname", "org", "department", "title", "birthday"):
        if not fields.get(name) and other.get(name):
            fields[name] = other[name]
    if other.get("note") and other["note"] not in (fields.get("note") or ""):
        fields["note"] = (fields.get("note") + "\n" if fields.get("note") else "") + other["note"]
    fields["phones"] = _union(fields["phones"], other["phones"], lambda p: _phone_key(p["value"]) or p["value"])
    fields["emails"] = _union(fields["emails"], other["emails"], lambda m: m["value"].casefold())
    fields["urls"] = _union(fields["urls"], other["urls"], lambda u: u["value"].casefold())
    fields["addresses"] = _union(
        fields["addresses"], other["addresses"], lambda x: (x["street"].casefold(), x["postcode"], x["city"].casefold())
    )
    data = {
        "fields": fields,
        "relations": [
            r
            for r in _union(a["relations"], b["relations"], lambda r: (r["kind"], r["contact"]))
            if r["contact"] not in (keep.id, drop.id)
        ],
        "anniversaries": _union(a["anniversaries"], b["anniversaries"], lambda t: (t["kind"], t["date"])),
        "account": a["account"] or b["account"],
        "personal": {
            "favorite": a["personal"]["favorite"] or b["personal"]["favorite"],
            "labels": list(dict.fromkeys(a["personal"]["labels"] + b["personal"]["labels"])),
            "ideas": a["personal"]["ideas"] + [i for i in b["personal"]["ideas"] if i not in a["personal"]["ideas"]],
        },
    }
    update_contact(db, account, keep.id, data, None)
    if drop_right in (OWN, RIGHT_EDIT):
        delete_contacts(db, account, [drop.id])
    else:
        dismiss(db, account, keep.id, drop.id)
    return keep


def _repoint(db: Session, account: Account, drop_id: str, keep_id: str) -> None:
    """Merging: what others say about the contact that goes, they now say about the one that stays (where the
    account may change them), not twice."""
    for other in _pointing_at(db, {drop_id}):
        if other.id in (drop_id, keep_id) or not _may_mirror_into(db, account, other):
            continue
        theirs = _relations_of(other)
        known = {relations.key(r["kind"]) for r in theirs if r["contact"] == keep_id}
        moved = []
        for relation in theirs:
            if relation["contact"] == drop_id:
                if relations.key(relation["kind"]) in known:
                    continue
                known.add(relations.key(relation["kind"]))
                relation = {"kind": relation["kind"], "contact": keep_id}
            moved.append(relation)
        other.extra = {**(other.extra if isinstance(other.extra, dict) else {}), "relations": moved}
        _touched(db, account, other)
