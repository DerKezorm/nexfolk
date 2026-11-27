"""Contacts from elsewhere: a vCard file, or a move from iCloud, Google or another CardDAV server.

Moving copies the cards once into an address book of nexfolk; from then on nexfolk is their source (the phone gets
them from nexfolk, iCloud's contacts can be switched off). Groups of the source (Apple's lists, vCard 4 groups) become
labels of the account that moves, members included; the group cards themselves are no contacts.

What nexmail learnt with CardDAV servers is kept here: Basic or Digest (some servers offer only Digest), the root and
``/.well-known/carddav`` both tried, the principal and the home asked in one request (Google answers only the second),
addresses resolved against the one they came from, only collections that are address books. Google asks with a token
instead of name and password (``Authorization: Bearer``, ``services/google``), renewed once when Google answers 401.

Every request to a source goes through ``_Guarded``, as the requests to a partner app and to a push service do
(``vendor/nexverbinden/outbound``): the name resolved once and the connection made to exactly the address checked,
never a link-local address or a cloud machine's metadata service, never the server itself, the own network only when
the operator allows it (the same switch as for the other nex apps, ``connections_local_network``), each redirect and
each address an answer names (``href``) checked anew, and an answer read only up to ``MAX_ANSWER_BYTES``.
"""

from __future__ import annotations

import html
import logging
import re
import time
import xml.etree.ElementTree as ET
from collections.abc import Callable, Generator
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urljoin, urlsplit

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import error
from ..models import Account, utcnow
from ..models_folk import AddressBook, Contact, ContactPersonal, Label
from ..vendor.nexverbinden import outbound, reach
from . import folk, settings_service, vcard

logger = logging.getLogger("nexfolk.sources")

D, CARD, CS = "DAV:", "urn:ietf:params:xml:ns:carddav", "http://calendarserver.org/ns/"
ICLOUD = "https://contacts.icloud.com/"
TIMEOUT = httpx.Timeout(30.0, connect=10.0)
MAX_IMPORT_BYTES = 50 * 1024 * 1024
#: The most one answer of a source may bring (a batch of cards with their photos); more is refused, never read.
MAX_ANSWER_BYTES = 50 * 1024 * 1024
#: The time one request to a source has, the answer read included.
REQUEST_SECONDS = 120.0
BATCH = 100

_PRINCIPAL = (
    '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">'
    "<d:prop><d:current-user-principal/><card:addressbook-home-set/></d:prop></d:propfind>"
)
_HOME = (
    '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">'
    "<d:prop><card:addressbook-home-set/></d:prop></d:propfind>"
)
_BOOKS = (
    '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/">'
    "<d:prop><d:resourcetype/><d:displayname/><cs:getctag/></d:prop></d:propfind>"
)
_ETAGS = (
    '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/><d:resourcetype/>'
    "</d:prop></d:propfind>"
)


class SourceError(Exception):
    def __init__(self, code: str, message: str, status: int = 502) -> None:
        super().__init__(code)
        self.code, self.message, self.status = code, message, status

    def http(self) -> Any:
        return error(self.code, self.message, self.status)


@dataclass
class RemoteBook:
    url: str
    name: str
    count: int = 0


@dataclass
class Imported:
    created: int = 0
    updated: int = 0
    skipped: int = 0
    labels: list[str] = field(default_factory=list)


# ---- Reading a vCard file ----


_BEGIN = re.compile(r"^BEGIN:VCARD\s*$", re.IGNORECASE | re.MULTILINE)
_END = re.compile(r"^END:VCARD\s*$", re.IGNORECASE | re.MULTILINE)


def split_cards(text: str) -> list[str]:
    """Every card of a file exactly as written (folded lines, the writer's own lines), each with CRLF endings."""
    text = text.replace("\r\n", "\n").replace("\r", "\n").lstrip("﻿")
    out: list[str] = []
    pos = 0
    while True:
        begin = _BEGIN.search(text, pos)
        if begin is None:
            break
        end = _END.search(text, begin.end())
        if end is None:
            break
        out.append(text[begin.start() : end.end()].replace("\n", "\r\n") + "\r\n")
        pos = end.end()
    return out


def _kind(lines: list[vcard.Line]) -> str:
    for line in lines:
        if line.name in ("X-ADDRESSBOOKSERVER-KIND", "KIND"):
            return line.value.strip().lower()
    return "individual"


def _members(lines: list[vcard.Line]) -> list[str]:
    out = []
    for line in lines:
        if line.name in ("X-ADDRESSBOOKSERVER-MEMBER", "MEMBER"):
            value = line.value.strip()
            out.append(value[9:] if value.lower().startswith("urn:uuid:") else value)
    return out


def import_cards(db: Session, account: Account, book: AddressBook, cards: list[str]) -> Imported:
    """Cards into a book: a card whose UID is in the book already replaces it, a new one is added; groups become the
    account's own labels."""
    result = Imported()
    groups: list[tuple[str, list[str]]] = []
    for text in cards:
        try:
            lines, fields = vcard.parse(text)
        except vcard.VCardError:
            result.skipped += 1
            continue
        if _kind(lines) == "group":
            name = next((vcard.unescape(line.value) for line in lines if line.name == "FN"), "") or fields.given
            if name.strip():
                groups.append((name.strip(), _members(lines)))
            continue
        if not vcard.display_name(fields):
            result.skipped += 1
            continue
        uid = vcard.uid_of(lines)
        existing = (
            db.scalar(
                select(Contact).where(Contact.book_id == book.id, Contact.uid == uid, Contact.deleted_at.is_(None))
            )
            if uid
            else None
        )
        resource = existing.resource if existing is not None else f"{uid or vcard.new_uid()}.vcf"
        resource = re.sub(r"[^A-Za-z0-9._@+-]", "-", resource)[:200]
        folk.put_card(db, account, book, resource, text, "", mark_new=False)
        if existing is None:
            result.created += 1
        else:
            result.updated += 1
    result.labels = _labels_from_groups(db, account, book, groups)
    db.commit()
    return result


def _labels_from_groups(
    db: Session, account: Account, book: AddressBook, groups: list[tuple[str, list[str]]]
) -> list[str]:
    made = []
    own = {label.name.casefold(): label for label in db.scalars(select(Label).where(Label.account_id == account.id))}
    for name, members in groups:
        label = own.get(name.casefold())
        if label is None:
            label = folk.create_label(db, account, name[:60], "#7a6f78")
            own[name.casefold()] = label
            made.append(label.name)
        if not members:
            continue
        for contact in db.scalars(
            select(Contact).where(Contact.book_id == book.id, Contact.uid.in_(members), Contact.deleted_at.is_(None))
        ):
            row = db.scalar(
                select(ContactPersonal).where(
                    ContactPersonal.contact_id == contact.id, ContactPersonal.account_id == account.id
                )
            )
            if row is None:
                row = ContactPersonal(contact_id=contact.id, account_id=account.id, labels=[], ideas=[])
                db.add(row)
            row.labels = list(dict.fromkeys([*(row.labels or []), label.id]))
    db.commit()
    return made


def export_cards(db: Session, account: Account, book_ids: list[str]) -> str:
    """The cards of the books, one file, as they are kept (the phones' own lines included)."""
    rows = db.scalars(
        select(Contact).where(Contact.book_id.in_(book_ids), Contact.deleted_at.is_(None)).order_by(Contact.sort_name)
    )
    return "".join(card if card.endswith("\r\n") else card + "\r\n" for card in (row.vcard for row in rows))


def stamp(when: str) -> str:
    now = utcnow()
    return f"{when} am {now.day:02d}.{now.month:02d}.{now.year}"


# ---- A CardDAV server ----


class _Bearer(httpx.Auth):
    """``Authorization: Bearer`` with a token of Google's (``services/google``): ``token(False)`` gives the one in hand,
    ``token(True)`` a new one. An answer 401 asks once more with a new token (an access token lives an hour)."""

    def __init__(self, token: Callable[[bool], str]) -> None:
        self.token = token

    def auth_flow(self, request: httpx.Request) -> Generator[httpx.Request, httpx.Response]:
        request.headers["Authorization"] = "Bearer " + self.token(False)
        response = yield request
        if response.status_code == 401:
            request.headers["Authorization"] = "Bearer " + self.token(True)
            yield request


class AddressRefused(httpx.TransportError):
    """A source at an address that is never reached from here (``reason`` "refused"), or in the own network while the
    operator does not allow it ("local")."""

    def __init__(self, reason: str, request: httpx.Request) -> None:
        super().__init__(reason, request=request)
        self.reason = reason


class AnswerTooLarge(httpx.TransportError):
    """A source answered more than ``MAX_ANSWER_BYTES``."""


#: How a source's name is looked up, and the transport behind the check; the tests put a fixed address and
#: ``httpx.MockTransport`` in their place (nothing goes into the network).
RESOLVE: Callable[[str, int], list[str]] = outbound.resolve
TRANSPORT: httpx.BaseTransport | None = None


def local_allowed() -> bool:
    """Whether the operator allows addresses in the own network (the switch of the card "Andere nex-Apps")."""
    from ..db import SessionLocal

    with SessionLocal() as db:
        return bool(settings_service.get(db, "connections_local_network"))


class _Guarded(httpx.BaseTransport):
    """Every request to a source, a redirect and an address from an answer included: resolved once and checked
    (``outbound.pin`` with the rule of the module ``verbinden``), sent to exactly the addresses checked, no redirect
    followed by itself (the client follows, and each target comes here again), the answer read up to a size and a
    deadline."""

    def __init__(self) -> None:
        self._session: httpx.Client | None = None
        #: The operator's switch, read at the first request of this connection (one move or one sync).
        self._local: bool | None = None

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        if request.url.scheme not in ("http", "https") or not request.url.host:
            raise AddressRefused("refused", request)
        try:
            if self._local is None:
                self._local = local_allowed()
            place = outbound.pin(str(request.url), RESOLVE, reach.address_rule(self._local))
        except outbound.Refused as exc:
            raise AddressRefused("local" if exc.reason == "local" else "refused", request) from exc
        except outbound.Unreachable as exc:
            raise httpx.ConnectError("The server could not be reached.", request=request) from exc
        except ValueError as exc:  # a port that is no number
            raise AddressRefused("refused", request) from exc
        headers = {
            name: value
            for name, value in request.headers.items()
            if name.lower() not in ("host", "content-length", "transfer-encoding", "accept-encoding", "connection")
        }
        if self._session is None:
            self._session = outbound.client(TRANSPORT)
        try:
            answer = outbound.send(
                self._session,
                request.method,
                place,
                headers,
                deadline=time.monotonic() + REQUEST_SECONDS,
                ticks=time.monotonic,
                limit=MAX_ANSWER_BYTES,
                connect_seconds=10.0,
                content=request.read(),
            )
        except outbound.TooLarge as exc:
            raise AnswerTooLarge("The answer was too large.", request=request) from exc
        except outbound.Late as exc:
            raise httpx.ReadTimeout("The server took too long.", request=request) from exc
        except outbound.Refused as exc:  # a packing of the answer that is not read
            raise httpx.DecodingError("The answer could not be read.", request=request) from exc
        return httpx.Response(answer.status_code, headers=answer.headers, content=answer.content)

    def close(self) -> None:
        if self._session is not None:
            self._session.close()
            self._session = None


def failed(exc: httpx.HTTPError) -> SourceError:
    """Why a request to a source failed, as the interface says it."""
    if isinstance(exc, AddressRefused):
        if exc.reason == "local":
            return SourceError(
                "source_local_network",
                "Addresses in the own network are only reached when the operator allows it.",
                422,
            )
        return SourceError("source_address_refused", "This address is not reached from here.", 422)
    if isinstance(exc, AnswerTooLarge):
        return SourceError("source_too_large", "The server answered more than nexfolk takes in one go.")
    return SourceError("source_unreachable", "The server could not be reached.")


def _client(
    user: str,
    password: str,
    bearer: Callable[[bool], str] | None = None,
    transport: httpx.BaseTransport | None = None,
) -> httpx.Client:
    """A connection to a CardDAV server: Basic (or Digest, see ``_request``) with name and password, or with
    ``bearer`` a token instead (Google). Without ``transport`` (the tests' fake server) every request is checked
    (``_Guarded``)."""
    auth: httpx.Auth = _Bearer(bearer) if bearer is not None else httpx.BasicAuth(user, password)
    client = httpx.Client(
        auth=auth,
        timeout=TIMEOUT,
        follow_redirects=True,
        headers={"User-Agent": "nexfolk"},
        transport=transport if transport is not None else _Guarded(),
        trust_env=False,
    )
    client.nexfolk_login = (user, password)  # type: ignore[attr-defined]
    client.nexfolk_google = bearer is not None  # type: ignore[attr-defined]
    return client


def client_for(db: Session, account_id: int, kind: str, user: str, password: str) -> httpx.Client:
    """The connection to a source of the account: Google with the token of the Google account ``user`` the account
    connected, iCloud and other servers with name and password."""
    if kind == "google":
        from . import google

        return google.client(db, account_id, user)
    return _client(user, password)


def _request(client: httpx.Client, method: str, url: str, body: str, depth: str) -> ET.Element:
    headers = {"Depth": depth, "Content-Type": 'application/xml; charset="utf-8"'}
    try:
        answer = client.request(method, url, content=body.encode("utf-8"), headers=headers)
        if answer.status_code == 401 and answer.headers.get("www-authenticate", "").lower().startswith("digest"):
            # Some servers offer only Digest: from now on this connection asks with Digest.
            client.auth = httpx.DigestAuth(*client.nexfolk_login)  # type: ignore[attr-defined]
            answer = client.request(method, url, content=body.encode("utf-8"), headers=headers)
    except httpx.HTTPError as exc:
        raise failed(exc) from exc
    if answer.status_code == 401:
        raise SourceError("source_refused", "The server refused the name or the password.", 422)
    if answer.status_code == 403 and getattr(client, "nexfolk_google", False) and _api_off(answer.text):
        # Google's "API not enabled": the CardDAV API is its own switch in the Google project, beside every other.
        raise SourceError("google_api_off", "The CardDAV API is not switched on in the Google project.", 422)
    if answer.status_code not in (200, 207):
        raise SourceError("source_not_carddav", "No address books were found at this address.", 422)
    try:
        return ET.fromstring(answer.content)
    except ET.ParseError as exc:
        raise SourceError("source_not_carddav", "No address books were found at this address.", 422) from exc


def _api_off(text: str) -> bool:
    return any(mark in text for mark in ("SERVICE_DISABLED", "accessNotConfigured", "has not been used", "is disabled"))


def _text(node: ET.Element | None) -> str:
    return (node.text or "").strip() if node is not None else ""


def find_books(url: str, user: str, password: str) -> list[RemoteBook]:
    """The address books behind an address and an account (an Apple ID has one or several)."""
    if urlsplit(url).scheme not in ("http", "https"):
        raise SourceError("invalid_url", "Enter an address starting with http:// or https://.", 422)
    with _client(user, password) as client:
        return _find(client, url)


def _find(client: httpx.Client, url: str) -> list[RemoteBook]:
    root = url.rstrip("/") + "/"
    home = principal = ""
    for candidate in (root, urljoin(root, "/.well-known/carddav")):
        try:
            tree = _request(client, "PROPFIND", candidate, _PRINCIPAL, "0")
        except SourceError as exc:
            if exc.code != "source_not_carddav":
                raise
            continue
        direct = _text(tree.find(f".//{{{CARD}}}addressbook-home-set/{{{D}}}href"))
        if direct:
            home = urljoin(candidate, direct)
            break
        principal = _text(tree.find(f".//{{{D}}}current-user-principal/{{{D}}}href"))
        if principal:
            principal = urljoin(candidate, principal)
            break
    if not home and principal:
        tree = _request(client, "PROPFIND", principal, _HOME, "0")
        found = _text(tree.find(f".//{{{CARD}}}addressbook-home-set/{{{D}}}href"))
        home = urljoin(principal, found) if found else ""
    if not home:
        raise SourceError("source_not_carddav", "No address books were found at this address.", 422)
    tree = _request(client, "PROPFIND", home, _BOOKS, "1")
    books = []
    for answer in tree.findall(f"{{{D}}}response"):
        href = _text(answer.find(f"{{{D}}}href"))
        kind = answer.find(f".//{{{D}}}resourcetype")
        if not href or kind is None or kind.find(f"{{{CARD}}}addressbook") is None:
            continue
        full = urljoin(home, href)
        # iCloud escapes the name twice ("&amp;amp;").
        name = html.unescape(html.unescape(_text(answer.find(f".//{{{D}}}displayname"))))
        books.append(RemoteBook(full, name or full.rstrip("/").rsplit("/", 1)[-1]))
    return books


def fetch_cards(client: httpx.Client, book_url: str) -> list[str]:
    """Every card of a remote book: first the list of cards, then their contents in batches (addressbook-multiget)."""
    tree = _request(client, "PROPFIND", book_url, _ETAGS, "1")
    hrefs = []
    for answer in tree.findall(f"{{{D}}}response"):
        href = _text(answer.find(f"{{{D}}}href"))
        kind = answer.find(f".//{{{D}}}resourcetype")
        if href and (kind is None or kind.find(f"{{{D}}}collection") is None):
            hrefs.append(href)
    cards: list[str] = []
    for start in range(0, len(hrefs), BATCH):
        body = (
            '<?xml version="1.0" encoding="utf-8"?><card:addressbook-multiget xmlns:d="DAV:" '
            'xmlns:card="urn:ietf:params:xml:ns:carddav"><d:prop><d:getetag/><card:address-data/></d:prop>'
            + "".join(f"<d:href>{html.escape(h)}</d:href>" for h in hrefs[start : start + BATCH])
            + "</card:addressbook-multiget>"
        )
        tree = _request(client, "REPORT", book_url, body, "1")
        for data in tree.iter(f"{{{CARD}}}address-data"):
            if data.text and "BEGIN:VCARD" in data.text.upper():
                cards.extend(split_cards(data.text))
    return cards


def move_from(url: str, user: str, password: str, book_urls: list[str]) -> list[tuple[RemoteBook, list[str]]]:
    """The chosen remote books with their cards, for a move. Only books found behind the account count."""
    with _client(user, password) as client:
        found = {book.url: book for book in _find(client, url)}
        out = []
        for book_url in book_urls:
            book = found.get(book_url)
            if book is None:
                raise SourceError("source_book_missing", "This address book is not there any more.", 422)
            out.append((book, fetch_cards(client, book.url)))
        return out
