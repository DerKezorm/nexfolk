"""The address books for phones and programs: a CardDAV server under ``/dav/`` (RFC 6352, sync-collection RFC 6578).

Addresses::

    /.well-known/carddav                     -> /dav/
    /dav/                                    the root, names the principal
    /dav/principals/<user>/                  the principal, names the home of the books
    /dav/books/<user>/                       the books the device gets
    /dav/books/<user>/<book>/                one book
    /dav/books/<user>/<book>/<card>.vcf      one card

``<user>`` is the name the device signed in with: the account's name for every book of the device, or the name with
``+`` and the start of a book's id for that one book (the profile for iPhone and iPad, one account per book). Only a
device password opens it (HTTP Basic), and only over HTTPS. Cards are kept exactly as a device sends them; nexfolk
reads the standard fields out of them (``services/vcard.py``). A card deleted on a phone goes into the trash.
"""

from __future__ import annotations

import logging
import secrets
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from datetime import UTC, datetime
from email.utils import format_datetime
from typing import Any
from urllib.parse import quote, unquote, urlsplit

from fastapi import APIRouter, Request, Response
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import SessionLocal
from ..deps import client_ip
from ..models import Account, Setting
from ..models_folk import RIGHT_WRITE, AddressBook, Contact
from ..security import brake
from ..services import devices, folk, vcard

logger = logging.getLogger("nexfolk.dav")
router = APIRouter(include_in_schema=False)

D, CARD, CS = "DAV:", "urn:ietf:params:xml:ns:carddav", "http://calendarserver.org/ns/"
for _prefix, _ns in (("d", D), ("card", CARD), ("cs", CS)):
    ET.register_namespace(_prefix, _ns)
METHODS = ["OPTIONS", "PROPFIND", "PROPPATCH", "REPORT", "GET", "HEAD", "PUT", "DELETE", "MKCOL"]
ALLOW = ", ".join(METHODS)
FREE_TRIES = 10
VCARD_TYPE = "text/vcard; charset=utf-8"
HTTPS_ONLY = "The address books of nexfolk answer over HTTPS only. Ask the operator to set HTTPS up.\n"
SYNC_EPOCH = "sync_epoch"


def q(namespace: str, name: str) -> str:
    return f"{{{namespace}}}{name}"


# ---- Answers ----


def el(tag: str, text: str | None = None, children: list[ET.Element] | None = None, **attrs: str) -> ET.Element:
    node = ET.Element(tag, attrs)
    if text is not None:
        node.text = text
    for child in children or []:
        node.append(child)
    return node


def href(path: str) -> ET.Element:
    return el(q(D, "href"), path)


def xml_response(root: ET.Element, status: int = 207, headers: dict[str, str] | None = None) -> Response:
    body = b'<?xml version="1.0" encoding="utf-8"?>\n' + ET.tostring(root)
    return Response(body, status_code=status, media_type="application/xml; charset=utf-8", headers=headers or {})


def response_for(path: str, found: dict[str, Any], wanted: list[str] | None) -> ET.Element:
    node = el(q(D, "response"), children=[href(path)])
    keys = [k for k in (wanted if wanted is not None else list(found)) if k in found]
    missing = [k for k in wanted or [] if k not in found]
    if keys or not missing:
        stat = ET.SubElement(node, q(D, "propstat"))
        prop = ET.SubElement(stat, q(D, "prop"))
        for key in keys:
            item = ET.SubElement(prop, key)
            value = found[key]
            if isinstance(value, list):
                for child in value:
                    item.append(child)
            elif isinstance(value, ET.Element):
                item.append(value)
            elif value is not None:
                item.text = str(value)
        ET.SubElement(stat, q(D, "status")).text = "HTTP/1.1 200 OK"
    if missing:
        stat = ET.SubElement(node, q(D, "propstat"))
        prop = ET.SubElement(stat, q(D, "prop"))
        for key in missing:
            ET.SubElement(prop, key)
        ET.SubElement(stat, q(D, "status")).text = "HTTP/1.1 404 Not Found"
    return node


def gone(path: str) -> ET.Element:
    return el(q(D, "response"), children=[href(path), el(q(D, "status"), "HTTP/1.1 404 Not Found")])


def multistatus(responses: list[ET.Element], token: str | None = None) -> Response:
    root = el(q(D, "multistatus"), children=responses)
    if token is not None:
        root.append(el(q(D, "sync-token"), token))
    return xml_response(root)


def precondition(status: int, namespace: str, name: str) -> Response:
    return xml_response(el(q(D, "error"), children=[el(q(namespace, name))]), status)


def unauthorized() -> Response:
    return Response(status_code=401, headers={"WWW-Authenticate": 'Basic realm="nexfolk", charset="UTF-8"'})


def wanted_props(body: bytes) -> list[str] | None:
    """The properties a PROPFIND or REPORT asks for; ``None`` for all of them."""
    if not body.strip():
        return None
    try:
        root = ET.fromstring(body)
    except ET.ParseError:
        return None
    prop = root.find(q(D, "prop"))
    return None if prop is None else [child.tag for child in prop]


# ---- Who asks ----


@dataclass
class Caller:
    account: Account
    device_name: str
    user: str
    books: list[tuple[AddressBook, str]] = field(default_factory=list)

    def book(self, book_id: str) -> tuple[AddressBook, str] | None:
        return next(((b, r) for b, r in self.books if b.id == book_id), None)


def _authenticate(request: Request, db: Session) -> Caller | Response:
    header = request.headers.get("authorization", "")
    if not header:
        return unauthorized()
    key = "dav:" + client_ip(request)
    wait = brake.wait_seconds(key, free=FREE_TRIES)
    if wait:
        return Response(status_code=429, headers={"Retry-After": str(wait)})
    if header[:7].lower() == "bearer ":
        return _connection(db, header[7:].strip(), key)
    found = devices.authenticate(db, header, request.headers.get("user-agent", ""))
    if found is None:
        brake.failed(key)
        logger.info("Address books: sign-in refused")
        return unauthorized()
    brake.succeeded(key)
    account, device, slug = found
    books = folk.books_for_device(db, account, device.books)
    if slug:
        books = [(b, r) for b, r in books if b.id.startswith(slug)]
    # Every address is built from the account's fixed ``dav_name``, never its username: a renamed account keeps every
    # address its programs know.
    user = devices.dav_name_of(account) + (f"+{slug}" if slug else "")
    return Caller(account, device.name, user, books)


def _connection(db: Session, token: str, key: str) -> Caller | Response:
    """V1 8a: another nex app (nexmail) reaches the address books with the token of its connection instead of a device
    password: ``contacts.read`` reads the books it was given, ``contacts.write`` may change them too (else every book
    reads only). A refusal answers with its status; a token that is none counts against the sender like a wrong
    password. The device passwords stay as they are."""
    from ..services.verbinden import CONFIG, VerbindenStore
    from ..vendor import nexverbinden

    try:
        found = nexverbinden.authenticate(VerbindenStore(db), CONFIG, token, datetime.now(UTC))
        nexverbinden.require(found, "contacts.read")
    except nexverbinden.Refused as refusal:
        if refusal.status == 401:
            brake.failed(key)
            logger.info("Address books: a connection's token refused")
        return Response(status_code=refusal.status)
    brake.succeeded(key)
    account = db.get(Account, int(found.account_id))
    if account is None:
        return unauthorized()
    reached = None if found.areas is None else [str(area) for area in found.areas]
    books = folk.books_for_device(db, account, reached)
    if not found.may("contacts.write"):
        books = [(book, "read") for book, _right in books]
    return Caller(account, found.partner, devices.dav_name_of(account), books)


# ---- Paths and states ----


def principal_path(user: str) -> str:
    return f"/dav/principals/{quote(user, safe='+')}/"


def home_path(user: str) -> str:
    return f"/dav/books/{quote(user, safe='+')}/"


def book_path(user: str, book: AddressBook) -> str:
    return f"{home_path(user)}{book.id}/"


def card_path(user: str, book: AddressBook, resource: str) -> str:
    return f"{book_path(user, book)}{quote(resource, safe='')}"


def epoch(db: Session) -> str:
    """This database's mark, part of every sync token: another database has another one, and a restored backup gets a
    new one (``backup_hooks._end_restored_sessions``), so that every token of before is refused."""
    row = db.get(Setting, SYNC_EPOCH)
    if row is None or not row.value:
        row = Setting(key=SYNC_EPOCH, value=secrets.token_hex(4))
        db.merge(row)
        db.commit()
    return str(row.value)


def sync_token(db: Session, book: AddressBook) -> str:
    return f"urn:x-nexfolk:sync:{epoch(db)}:{book.id}:{book.revision or 0}"


def read_token(db: Session, book: AddressBook, token: str) -> int | None:
    parts = token.strip().split(":")
    if len(parts) != 6 or parts[:3] != ["urn", "x-nexfolk", "sync"] or parts[3] != epoch(db) or parts[4] != book.id:
        return None
    try:
        number = int(parts[5])
    except ValueError:
        return None
    return number if 0 <= number <= (book.revision or 0) else None


def quoted(etag: str) -> str:
    return f'"{etag}"'


def privileges(writable: bool) -> list[ET.Element]:
    names = ["read", "read-current-user-privilege-set"]
    if writable:
        names += ["write", "write-properties", "write-content", "bind", "unbind"]
    return [el(q(D, "privilege"), children=[el(q(D, name))]) for name in names]


def principal_props(caller: Caller, path_is_principal: bool) -> dict[str, Any]:
    kinds = [el(q(D, "collection"))] + ([el(q(D, "principal"))] if path_is_principal else [])
    return {
        q(D, "resourcetype"): kinds,
        q(D, "displayname"): caller.account.shown_name,
        q(D, "current-user-principal"): href(principal_path(caller.user)),
        q(D, "principal-URL"): href(principal_path(caller.user)),
        q(CARD, "addressbook-home-set"): href(home_path(caller.user)),
        q(D, "principal-collection-set"): href("/dav/principals/"),
        q(D, "current-user-privilege-set"): privileges(False),
    }


def book_props(db: Session, caller: Caller, book: AddressBook, right: str) -> dict[str, Any]:
    owner = db.get(Account, book.owner_id)
    writable = right in (folk.OWN, RIGHT_WRITE)
    return {
        q(D, "resourcetype"): [el(q(D, "collection")), el(q(CARD, "addressbook"))],
        q(D, "displayname"): book.name,
        q(CARD, "addressbook-description"): f"nexfolk · {owner.shown_name if owner else ''}".strip(" ·"),
        q(CS, "getctag"): f"{epoch(db)}-{book.revision or 0}-{int(writable)}",
        q(D, "sync-token"): sync_token(db, book),
        q(D, "current-user-privilege-set"): privileges(writable),
        q(CARD, "supported-address-data"): [
            el(q(CARD, "address-data-type"), **{"content-type": "text/vcard", "version": "3.0"}),
            el(q(CARD, "address-data-type"), **{"content-type": "text/vcard", "version": "4.0"}),
        ],
        q(CARD, "max-resource-size"): str(folk.MAX_CARD_BYTES),
        q(D, "supported-report-set"): [
            el(q(D, "supported-report"), children=[el(q(D, "report"), children=[el(name)])])
            for name in (q(CARD, "addressbook-multiget"), q(CARD, "addressbook-query"), q(D, "sync-collection"))
        ],
        q(D, "owner"): href(principal_path(devices.dav_name_of(owner) if owner else caller.user)),
        q(D, "current-user-principal"): href(principal_path(caller.user)),
    }


def card_props(contact: Contact, with_data: bool) -> dict[str, Any]:
    props: dict[str, Any] = {
        q(D, "getetag"): quoted(contact.etag),
        q(D, "getcontenttype"): VCARD_TYPE,
        q(D, "getcontentlength"): str(len(contact.vcard.encode("utf-8"))),
        q(D, "getlastmodified"): format_datetime(contact.updated_at, usegmt=True),
        q(D, "resourcetype"): None,
    }
    if with_data:
        props[q(CARD, "address-data")] = contact.vcard
    return props


# ---- The server ----


@router.api_route("/.well-known/carddav", methods=METHODS)
def well_known() -> Response:
    return Response(status_code=301, headers={"Location": "/dav/"})


@router.api_route("/dav", methods=METHODS)
@router.api_route("/dav/{path:path}", methods=METHODS)
async def dav(request: Request, path: str = "") -> Response:
    if request.method == "OPTIONS":
        return Response(headers={"DAV": "1, 3, addressbook", "Allow": ALLOW})
    if request.url.scheme != "https" and not get_settings().dav_allow_http:
        return Response(HTTPS_ONLY, status_code=403, media_type="text/plain; charset=utf-8")
    body = await request.body()
    if len(body) > folk.MAX_CARD_BYTES + 64 * 1024:
        return Response(status_code=413)
    with SessionLocal() as db:
        caller = _authenticate(request, db)
        if isinstance(caller, Response):
            return caller
        parts = [unquote(part) for part in path.split("/") if part]
        return _answer(request, db, caller, parts, body)


def _answer(request: Request, db: Session, caller: Caller, parts: list[str], body: bytes) -> Response:
    method = request.method
    if parts[:1] in ([], ["principals"]):
        if method != "PROPFIND":
            return Response(status_code=405, headers={"Allow": "OPTIONS, PROPFIND"})
        if len(parts) == 2 and parts[1] != caller.user:
            return Response(status_code=404)
        target = "/dav/" + "".join(quote(p, safe="+") + "/" for p in parts)
        return multistatus([response_for(target, principal_props(caller, len(parts) == 2), wanted_props(body))])
    if parts[0] != "books" or len(parts) < 2 or parts[1] != caller.user:
        return Response(status_code=404)
    if len(parts) == 2:
        return _home(request, db, caller, body)
    found = caller.book(parts[2])
    if found is None:
        return Response(status_code=404)
    book, right = found
    if len(parts) == 3:
        return _book(request, db, caller, book, right, body)
    if len(parts) == 4:
        return _card(request, db, caller, book, right, parts[3], body)
    return Response(status_code=404)


def _home(request: Request, db: Session, caller: Caller, body: bytes) -> Response:
    if request.method == "MKCOL":
        return Response("New address books are made in nexfolk.\n", status_code=403)
    if request.method != "PROPFIND":
        return Response(status_code=405, headers={"Allow": "OPTIONS, PROPFIND"})
    wanted = wanted_props(body)
    home = {
        q(D, "resourcetype"): [el(q(D, "collection"))],
        q(D, "displayname"): "nexfolk",
        q(D, "current-user-principal"): href(principal_path(caller.user)),
        q(D, "current-user-privilege-set"): privileges(False),
    }
    out = [response_for(home_path(caller.user), home, wanted)]
    if request.headers.get("depth", "0") != "0":
        out += [response_for(book_path(caller.user, b), book_props(db, caller, b, r), wanted) for b, r in caller.books]
    return multistatus(out)


def _cards(db: Session, book: AddressBook) -> list[Contact]:
    from sqlalchemy import select

    return list(db.scalars(select(Contact).where(Contact.book_id == book.id, Contact.deleted_at.is_(None))))


def _book(request: Request, db: Session, caller: Caller, book: AddressBook, right: str, body: bytes) -> Response:
    method = request.method
    if method == "PROPFIND":
        wanted = wanted_props(body)
        out = [response_for(book_path(caller.user, book), book_props(db, caller, book, right), wanted)]
        if request.headers.get("depth", "0") != "0":
            out += [
                response_for(card_path(caller.user, book, c.resource), card_props(c, False), wanted)
                for c in _cards(db, book)
            ]
        return multistatus(out)
    if method == "PROPPATCH":
        # A phone may name or colour a book; the name stays the one of nexfolk. Accepted, changed nothing.
        try:
            root = ET.fromstring(body)
            props = [child.tag for prop in root.iter(q(D, "prop")) for child in prop]
        except ET.ParseError:
            props = []
        return multistatus([response_for(book_path(caller.user, book), dict.fromkeys(props), props or None)])
    if method == "REPORT":
        return _report(db, caller, book, body)
    if method in ("GET", "HEAD"):
        return Response(book.name, media_type="text/plain; charset=utf-8")
    if method in ("DELETE", "MKCOL"):
        return Response("Address books are deleted in nexfolk.\n", status_code=403)
    return Response(status_code=405, headers={"Allow": ALLOW})


def _report(db: Session, caller: Caller, book: AddressBook, body: bytes) -> Response:
    try:
        root = ET.fromstring(body)
    except ET.ParseError:
        return Response(status_code=400)
    prop = root.find(q(D, "prop"))
    wanted = [child.tag for child in prop] if prop is not None else None
    with_data = wanted is None or q(CARD, "address-data") in wanted
    if root.tag == q(CARD, "addressbook-multiget"):
        out = []
        for node in root.findall(q(D, "href")):
            name = unquote(urlsplit(node.text or "").path.rstrip("/").split("/")[-1])
            contact = folk.card_of(db, book.id, name)
            if contact is None:
                out.append(gone(node.text or ""))
            else:
                out.append(response_for(node.text or "", card_props(contact, with_data), wanted))
        return multistatus(out)
    if root.tag == q(CARD, "addressbook-query"):
        return multistatus(
            [
                response_for(card_path(caller.user, book, c.resource), card_props(c, with_data), wanted)
                for c in _cards(db, book)
            ]
        )
    if root.tag == q(D, "sync-collection"):
        token_node = root.find(q(D, "sync-token"))
        token = (token_node.text or "").strip() if token_node is not None else ""
        if token:
            since = read_token(db, book, token)
            if since is None:
                return precondition(403, D, "valid-sync-token")
            out = []
            for resource, removed in folk.changes_since(db, book, since):
                path = card_path(caller.user, book, resource)
                contact = None if removed else folk.card_of(db, book.id, resource)
                out.append(
                    gone(path) if contact is None else response_for(path, card_props(contact, with_data), wanted)
                )
        else:
            out = [
                response_for(card_path(caller.user, book, c.resource), card_props(c, with_data), wanted)
                for c in _cards(db, book)
            ]
        return multistatus(out, sync_token(db, book))
    return Response(status_code=501)


def _card(
    request: Request, db: Session, caller: Caller, book: AddressBook, right: str, resource: str, body: bytes
) -> Response:
    method = request.method
    contact = folk.card_of(db, book.id, resource)
    writable = right in (folk.OWN, RIGHT_WRITE)
    if method == "PROPFIND":
        if contact is None:
            return Response(status_code=404)
        path = card_path(caller.user, book, resource)
        return multistatus([response_for(path, card_props(contact, False), wanted_props(body))])
    if method in ("GET", "HEAD"):
        if contact is None:
            return Response(status_code=404)
        return Response(
            contact.vcard if method == "GET" else b"",
            media_type=VCARD_TYPE,
            headers={"ETag": quoted(contact.etag)},
        )
    if method == "PUT":
        if not writable:
            return precondition(403, D, "need-privileges")
        if_match = request.headers.get("if-match")
        if request.headers.get("if-none-match") == "*" and contact is not None:
            return Response(status_code=412)
        if if_match and (contact is None or if_match.strip() not in (quoted(contact.etag), "*")):
            return Response(status_code=412)
        if len(body) > folk.MAX_CARD_BYTES:
            return precondition(403, CARD, "max-resource-size")
        try:
            text = body.decode("utf-8")
            saved, created = folk.put_card(db, caller.account, book, resource, text, caller.device_name)
        except (UnicodeDecodeError, vcard.VCardError):
            return precondition(415, CARD, "valid-address-data")
        logger.info("Card %s by device=%s", "made" if created else "changed", caller.device_name)
        return Response(status_code=201 if created else 204, headers={"ETag": quoted(saved.etag)})
    if method == "DELETE":
        if not writable:
            return precondition(403, D, "need-privileges")
        if contact is None:
            return Response(status_code=404)
        if_match = request.headers.get("if-match")
        if if_match and if_match.strip() not in (quoted(contact.etag), "*"):
            return Response(status_code=412)
        folk.delete_card(db, caller.account, book, contact)
        return Response(status_code=204)
    return Response(status_code=405, headers={"Allow": ALLOW})
