"""Reading along: a book that keeps in step with its source (iCloud, Google or a CardDAV server), every 15 minutes.

Google has no password: its links keep none (``password_enc`` empty) and take the token of the Google account the
owner connected (``services/google``), found by its address; disconnected, the book stands still until it is back.

The source stays the source. With "zurückschreiben" on, what is changed, added or deleted in nexfolk goes back there
at the next sync; off, the book is read only in nexfolk. When both sides changed the same card, the source wins:
nexfolk takes its version (the phone shows that one too, since it gets the book from the source).

A book read along never goes to phones through nexfolk (``folk.books_for_device``), so nothing stands there twice.
"""

from __future__ import annotations

import html
import logging
from typing import Any
from urllib.parse import unquote, urljoin, urlsplit

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import error
from ..models import Account, utcnow
from ..models_folk import AddressBook, Contact, RemoteDelete, SourceLink
from ..security import decrypt_secret, encrypt_secret
from . import folk, sources, vcard

logger = logging.getLogger("nexfolk.readalong")

EVERY_SECONDS = 15 * 60
D, CARD, CS = sources.D, sources.CARD, sources.CS
_CTAG = (
    '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/">'
    "<d:prop><cs:getctag/></d:prop></d:propfind>"
)


def connect(
    db: Session,
    account: Account,
    kind: str,
    base: str,
    user: str,
    password: str,
    remote: sources.RemoteBook,
    write: bool,
) -> AddressBook:
    """A new book of the account that reads ``remote`` along, filled by a first sync."""
    name = "iCloud" if kind == "icloud" and remote.name.lower() in ("card", "contacts", "") else remote.name
    book = folk.create_book(db, account, name, "#4a6491")
    book.source_kind, book.source_write = kind, write
    book.origin = sources.stamp(
        {"icloud": "Aus iCloud mitgelesen", "google": "Aus Google mitgelesen"}.get(
            kind, "Von einem CardDAV-Server mitgelesen"
        )
    )
    link = SourceLink(book_id=book.id, account_id=account.id, kind=kind, url=remote.url, user=user, password_enc="")
    db.add(link)
    db.flush()
    link.password_enc = encrypt_secret(password, f"source:{link.id}")
    db.commit()
    sync(db, link)
    return book


def link_of(db: Session, account: Account, book_id: str) -> SourceLink:
    book, right = folk.right_of(db, account, book_id)
    link = db.scalar(select(SourceLink).where(SourceLink.book_id == book.id))
    if link is None or right != folk.OWN:
        raise error("book_not_yours", "Only the owner may do this.", 403)
    return link


def set_write(db: Session, account: Account, book_id: str, write: bool) -> None:
    link = link_of(db, account, book_id)
    book = db.get(AddressBook, link.book_id)
    assert book is not None
    book.source_write = write
    db.commit()


# ---- Talking to the source ----


def _etags(client: httpx.Client, book_url: str) -> dict[str, str]:
    tree = sources._request(client, "PROPFIND", book_url, sources._ETAGS, "1")
    out = {}
    for answer in tree.findall(f"{{{D}}}response"):
        href = sources._text(answer.find(f"{{{D}}}href"))
        kind = answer.find(f".//{{{D}}}resourcetype")
        if href and (kind is None or kind.find(f"{{{D}}}collection") is None):
            out[urljoin(book_url, href)] = sources._text(answer.find(f".//{{{D}}}getetag"))
    return out


def _ctag(client: httpx.Client, book_url: str) -> str:
    tree = sources._request(client, "PROPFIND", book_url, _CTAG, "0")
    return sources._text(tree.find(f".//{{{CS}}}getctag"))


def _fetch(client: httpx.Client, book_url: str, urls: list[str]) -> list[tuple[str, str, str]]:
    out: list[tuple[str, str, str]] = []
    for start in range(0, len(urls), sources.BATCH):
        part = urls[start : start + sources.BATCH]
        body = (
            '<?xml version="1.0" encoding="utf-8"?><card:addressbook-multiget xmlns:d="DAV:" '
            'xmlns:card="urn:ietf:params:xml:ns:carddav"><d:prop><d:getetag/><card:address-data/></d:prop>'
            + "".join(f"<d:href>{html.escape(urlsplit(u).path)}</d:href>" for u in part)
            + "</card:addressbook-multiget>"
        )
        tree = sources._request(client, "REPORT", book_url, body, "1")
        for answer in tree.findall(f"{{{D}}}response"):
            href = urljoin(book_url, sources._text(answer.find(f"{{{D}}}href")))
            data = answer.find(f".//{{{CARD}}}address-data")
            if data is not None and data.text and "BEGIN:VCARD" in data.text.upper():
                cards = sources.split_cards(data.text)
                if cards:
                    out.append((href, cards[0], sources._text(answer.find(f".//{{{D}}}getetag"))))
    return out


def _write(client: httpx.Client, method: str, url: str, text: str | None, headers: dict[str, str]) -> httpx.Response:
    try:
        return client.request(
            method,
            url,
            content=text.encode("utf-8") if text is not None else None,
            headers={**headers, **({"Content-Type": "text/vcard; charset=utf-8"} if text is not None else {})},
        )
    except httpx.HTTPError as exc:
        raise sources.SourceError("source_unreachable", "The server could not be reached.") from exc


# ---- One sync ----


def _resource_for(db: Session, book: AddressBook, href: str) -> str:
    name = unquote(urlsplit(href).path.rstrip("/").rsplit("/", 1)[-1]) or vcard.new_uid() + ".vcf"
    if db.scalar(select(Contact.id).where(Contact.book_id == book.id, Contact.resource == name)):
        name = f"{vcard.new_uid()}-{name}"
    return name[:255]


def sync(db: Session, link: SourceLink) -> dict[str, int]:
    """Push what changed in nexfolk (when writing back), then take what changed at the source."""
    book = db.get(AddressBook, link.book_id)
    if book is None:
        return {}
    counts = {"pushed": 0, "pulled": 0, "gone": 0}
    try:
        password = decrypt_secret(link.password_enc, f"source:{link.id}")
        with sources.client_for(db, link.account_id, link.kind, link.user, password) as client:
            local = list(db.scalars(select(Contact).where(Contact.book_id == book.id)))
            pending = list(db.scalars(select(RemoteDelete).where(RemoteDelete.book_id == book.id)))
            dirty = [c for c in local if c.remote_dirty]
            ctag = _ctag(client, link.url)
            if ctag and ctag == link.ctag and not dirty and not pending:
                link.last_sync_at, link.last_error = utcnow(), ""
                db.commit()
                return counts
            remote = _etags(client, link.url)
            if book.source_write:
                for item in pending:
                    _write(client, "DELETE", item.href, None, {"If-Match": item.etag} if item.etag else {})
                    remote.pop(item.href, None)
                    db.delete(item)
                counts["pushed"] += _push(db, client, link, book, dirty, remote)
            else:
                for item in pending:
                    db.delete(item)
                for contact in dirty:
                    contact.remote_dirty = False
            counts["pulled"], counts["gone"] = _pull(db, client, link, book, local, remote)
            link.ctag = _ctag(client, link.url) if counts["pushed"] else ctag
        link.last_sync_at, link.last_error = utcnow(), ""
    except sources.SourceError as exc:
        link.last_error = exc.code
        logger.info("Read along failed book=%s code=%s", book.id, exc.code)
    db.commit()
    return counts


def _push(
    db: Session,
    client: httpx.Client,
    link: SourceLink,
    book: AddressBook,
    dirty: list[Contact],
    remote: dict[str, str],
) -> int:
    pushed = 0
    base = link.url if link.url.endswith("/") else link.url + "/"
    for contact in dirty:
        if contact.deleted_at is not None:
            if contact.remote_href:
                answer = _write(
                    client,
                    "DELETE",
                    contact.remote_href,
                    None,
                    {"If-Match": contact.remote_etag} if contact.remote_etag else {},
                )
                if answer.status_code == 412:
                    # Changed at the source meanwhile: the source wins, the card comes back.
                    contact.deleted_at = contact.deleted_by = None
                else:
                    remote.pop(contact.remote_href, None)
                    contact.remote_href = contact.remote_etag = ""
                    pushed += 1
            contact.remote_dirty = False
            continue
        if contact.remote_href:
            answer = _write(
                client,
                "PUT",
                contact.remote_href,
                contact.vcard,
                {"If-Match": contact.remote_etag} if contact.remote_etag else {},
            )
            if answer.status_code == 412:
                contact.remote_dirty = False  # the source wins: the pull takes its version
                continue
        else:
            contact.remote_href = urljoin(base, contact.resource)
            answer = _write(client, "PUT", contact.remote_href, contact.vcard, {"If-None-Match": "*"})
        if answer.status_code >= 400:
            raise sources.SourceError("source_write_refused", "The source refused a change.")
        contact.remote_etag = answer.headers.get("etag", "")
        if contact.remote_etag:
            remote[contact.remote_href] = contact.remote_etag
        contact.remote_dirty = False
        pushed += 1
    db.commit()
    return pushed


def _pull(
    db: Session,
    client: httpx.Client,
    link: SourceLink,
    book: AddressBook,
    local: list[Contact],
    remote: dict[str, str],
) -> tuple[int, int]:
    by_href = {c.remote_href: c for c in local if c.remote_href}
    wanted = [
        href for href, etag in remote.items() if href not in by_href or not etag or by_href[href].remote_etag != etag
    ]
    pulled = 0
    for href, text, etag in _fetch(client, link.url, wanted):
        contact = by_href.get(href)
        resource = contact.resource if contact is not None else _resource_for(db, book, href)
        try:
            saved, _ = folk.put_card(db, None, book, resource, text, "", mark_new=False, from_source=True)
        except vcard.VCardError:
            continue
        saved.remote_href, saved.remote_etag, saved.remote_dirty = href, etag or remote.get(href, ""), False
        pulled += 1
    gone = 0
    for href, contact in by_href.items():
        if href not in remote and contact.deleted_at is None:
            contact.deleted_at = utcnow()
            contact.remote_href = contact.remote_etag = ""
            folk._changed(db, book, contact.resource, gone=True, from_source=True)
            gone += 1
    db.commit()
    return pulled, gone


def links_due(db: Session, account_id: int | None = None) -> list[SourceLink]:
    """The links the sync takes: only of accounts that can sign in. While an account is blocked or deleted its books
    read along stand still (konten 1.1.0, E38); the links stay, so that the sync goes on when it is back."""
    from ..models import Account

    query = (
        select(SourceLink)
        .join(Account, Account.id == SourceLink.account_id)
        .where(Account.blocked_at.is_(None), Account.deleted_at.is_(None))
    )
    if account_id is not None:
        query = query.where(SourceLink.account_id == account_id)
    return list(db.scalars(query))


def sync_all(account_id: int | None = None) -> None:
    from ..db import SessionLocal

    with SessionLocal() as db:
        for link in links_due(db, account_id):
            sync(db, link)


def install() -> None:
    from . import cleanup

    cleanup.register("read-along", sync_all, every=EVERY_SECONDS)


def out(db: Session, link: SourceLink) -> dict[str, Any]:
    return {"last_sync_at": link.last_sync_at.isoformat() if link.last_sync_at else None, "error": link.last_error}
