"""nexfolk's interface for programs and for the other nex apps under ``/api/v1`` (stage E6 as far as the modules need
it; ``GET /api/v1/me`` stays in ``routers/connections.py``).

Two kinds of callers, both with ``Authorization: Bearer``:

- an API key of nexfolk (``nf_api_``, schluessel): it reads only and reaches every contact its account sees, so it opens
  the reading routes;
- a connection with another nex app (``nfv_``, the module ``verbinden``): it opens what its purposes name, and only the
  address books the account gave it. ``contacts.read``: address books and contacts; ``people.read``: people with only
  id, name and mail addresses; ``birthdays.read``: the birthdays and anniversaries ahead; ``contacts.write``: the books
  it may change, adding and changing contacts.

Every route goes through ``services/folk.py`` with the account of the key or connection, the same rules as the pages:
a contact in a book the caller does not reach answers 404 like one that is not there. A change reaches the phones at
their next sync.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field

from ..deps import DbSession
from ..errors import error
from ..models import Account as AccountRow
from ..models_folk import RIGHT_EDIT
from ..services import birthdays, folk
from ..services.schluessel_store import CONFIG as KEYS
from ..services.schluessel_store import SchluesselStore
from ..services.verbinden import CONFIG as CONNECTIONS
from ..services.verbinden import VerbindenStore
from ..vendor import nexschluessel, nexverbinden
from .folk import FieldsIn, Id

router = APIRouter(prefix="/api/v1", tags=["api"])

CONTACTS_READ, CONTACTS_WRITE, BIRTHDAYS_READ = "contacts.read", "contacts.write", "birthdays.read"
#: V29 (verbinden 0.1.3): the narrow purpose for nextime (participants) and nexdiary (people): only id, name and mail
#: addresses of a person. ``/people`` opens with ``contacts.read`` too, so a connection made before 0.1.3 goes on until
#: it is renewed.
PEOPLE_READ = "people.read"


def _bearer(request: Request) -> str:
    header = request.headers.get("authorization", "")
    return header[7:].strip() if header[:7].lower() == "bearer " else ""


def _caller(request: Request, db: Any, purpose: str, *alternatives: str) -> tuple[AccountRow, set[str] | None]:
    """The account behind the key or connection, and the address books it reaches (``None``: all it sees). A
    connection needs ``purpose`` (or one of ``alternatives``). A key reads only: the changing routes take connections
    only."""
    token = _bearer(request)
    if token.startswith(CONNECTIONS.access_prefix) or purpose == CONTACTS_WRITE:
        try:
            caller = nexverbinden.authenticate(VerbindenStore(db), CONNECTIONS, token, datetime.now(UTC))
            if not any(caller.may(other) for other in alternatives):
                nexverbinden.require(caller, purpose)
        except nexverbinden.Refused as refusal:
            raise HTTPException(status_code=refusal.status, detail=refusal.as_dict()) from None
        account = db.get(AccountRow, int(caller.account_id))
        areas = None if caller.areas is None else {str(area) for area in caller.areas}
    else:
        try:
            found = nexschluessel.authenticate(SchluesselStore(db), KEYS, token)
        except nexschluessel.KeyRefused as refusal:
            raise HTTPException(status_code=refusal.status, detail=refusal.as_dict()) from None
        db.commit()
        account = db.get(AccountRow, int(found.holder.id))
        areas = None
    if account is None:
        refused = nexschluessel.KeyRefused("token_invalid", config=KEYS)
        raise HTTPException(status_code=refused.status, detail=refused.as_dict())
    return account, areas


def _books(db: Any, account: AccountRow, areas: set[str] | None) -> list[tuple[Any, str]]:
    return [(book, right) for book, right in folk.visible_books(db, account) if areas is None or book.id in areas]


def _contact_out(contact: dict[str, Any]) -> dict[str, Any]:
    """A contact for another program: the card's fields and what nexfolk keeps beside them; never the photo (only
    whether there is one) and never what is only the account's own (favourite, labels, gift ideas)."""
    return {key: contact[key] for key in ("id", "book", "fields", "has_photo", "relations", "anniversaries", "etag",
                                          "updated_at")}


@router.get("/address-books", summary="The address books the key or connection reaches")
def address_books(request: Request, db: DbSession) -> dict[str, Any]:
    account, areas = _caller(request, db, CONTACTS_READ)
    reached = {book.id for book, _ in _books(db, account, areas)}
    return {"address_books": [
        {"id": book["id"], "name": book["name"], **folk.outside(book["right"]), "contacts": book["count"]}
        for book in folk.books_out(db, account) if book["id"] in reached
    ]}


@router.get("/address-books/writable", summary="The address books a connection may add contacts to and change")
def writable_books(request: Request, db: DbSession) -> dict[str, Any]:
    account, areas = _caller(request, db, CONTACTS_WRITE)
    return {"address_books": [
        {"id": book.id, "name": book.name} for book, right in _books(db, account, areas)
        if right in (folk.OWN, RIGHT_EDIT) and not (book.source_kind and not book.source_write)
    ]}


@router.get("/contacts", summary="Contacts, by name; optionally of one address book or with words")
def contacts(
    request: Request,
    db: DbSession,
    book: Annotated[str | None, Query(max_length=36)] = None,
    q: Annotated[str, Query(max_length=200)] = "",
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0, le=1_000_000)] = 0,
) -> dict[str, Any]:
    account, areas = _caller(request, db, CONTACTS_READ)
    books = [found.id for found, _ in _books(db, account, areas)]
    if book is not None:
        if book not in books:
            raise error("book_not_found", "This address book does not exist or is not shared with you.", 404)
        books = [book]
    words = q.casefold().strip()
    found = []
    for contact in folk.contacts_out(db, account, books):
        if words:
            fields = contact["fields"]
            text = " ".join([fields.get(key) or "" for key in ("given", "family", "nickname", "org")]
                            + [item["value"] for item in [*fields.get("emails", []), *fields.get("phones", [])]])
            if words not in text.casefold():
                continue
        found.append(_contact_out(contact))
    return {"contacts": found[offset:offset + limit], "total": len(found)}


@router.get("/people", summary="People by name or mail address: only id, name and mail addresses")
def people(
    request: Request,
    db: DbSession,
    q: Annotated[str, Query(min_length=1, max_length=200)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> dict[str, Any]:
    """V29: what nextime needs for the participants of an event and nexdiary for the people of an entry, and nothing
    more: a person's id, the name as nexfolk shows it, the mail addresses. Only the books the caller reaches."""
    account, areas = _caller(request, db, PEOPLE_READ, CONTACTS_READ)
    words = q.casefold().strip()
    found = []
    for contact in folk.contacts_out(db, account, [book.id for book, _ in _books(db, account, areas)]):
        fields = contact["fields"]
        name = " ".join(part for part in (fields.get("given"), fields.get("family")) if part) or fields.get("org") \
            or fields.get("nickname") or ""
        emails = [item["value"] for item in fields.get("emails") or []]
        if words in " ".join([name, fields.get("nickname") or "", *emails]).casefold():
            found.append({"id": contact["id"], "name": name, "emails": emails})
    return {"people": found[:limit], "more": len(found) > limit}


@router.get("/contacts/{contact_id}", summary="One contact")
def contact(contact_id: Id, request: Request, db: DbSession) -> dict[str, Any]:
    account, areas = _caller(request, db, CONTACTS_READ)
    found, _right = folk.visible_contact(db, account, contact_id)
    if areas is not None and found.book_id not in areas:
        raise error("contact_not_found", "This contact does not exist.", 404)
    return _contact_out(folk.contact_out(found, None))


@router.get("/birthdays", summary="Birthdays and anniversaries from today on, with the age where the year is known")
def upcoming(request: Request, db: DbSession, days: Annotated[int, Query(ge=1, le=366)] = 30) -> dict[str, Any]:
    account, areas = _caller(request, db, BIRTHDAYS_READ)
    today = datetime.now().astimezone().date()
    end = today + timedelta(days=days - 1)
    reached = {item["id"]: item["book"]
               for item in folk.contacts_out(db, account, [b.id for b, _ in _books(db, account, areas)])}
    return {"from": today.isoformat(), "to": end.isoformat(), "occasions": [
        {"date": occasion.day.isoformat(), "contact": occasion.contact_id, "book": reached[occasion.contact_id],
         "name": occasion.name,
         "kind": "birthday" if occasion.kind == "Geburtstag" else "anniversary",
         "label": "" if occasion.kind == "Geburtstag" else occasion.kind, "years": occasion.years}
        for occasion in birthdays.occasions(db, account, today, end) if occasion.contact_id in reached
    ]}


@router.get("/birthdays.ics", summary="The birthdays as a calendar, for a connection or a key")
def birthday_calendar(request: Request, db: DbSession) -> Response:
    """V1 8a: the birthday calendar nextime subscribes to, opened with the token of a connection (``birthdays.read``,
    only the books given) or an API key, beside the secret address of before, which stays."""
    account, areas = _caller(request, db, BIRTHDAYS_READ)
    return Response(birthdays.ics(db, account, datetime.now().astimezone().date(), books_reached=areas),
                    media_type="text/calendar; charset=utf-8", headers={"Cache-Control": "no-store"})


class NewContact(BaseModel):
    model_config = ConfigDict(extra="forbid")
    book: Id
    fields: FieldsIn


class ContactChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fields: FieldsIn
    #: The etag the caller read: the change is refused when somebody changed the contact meanwhile.
    etag: Annotated[str | None, Field(max_length=64)] = None


@router.post("/contacts", status_code=201, summary="Add a contact (a connection with contacts.write)")
def add_contact(body: NewContact, request: Request, db: DbSession) -> dict[str, Any]:
    account, areas = _caller(request, db, CONTACTS_WRITE)
    if areas is not None and body.book not in areas:
        raise error("book_not_found", "This address book does not exist or is not shared with you.", 404)
    made = folk.create_contact(db, account, body.book, {"fields": body.fields.model_dump()})
    return _contact_out(folk.contact_out(made, None))


@router.patch("/contacts/{contact_id}", summary="Change a contact's card (a connection with contacts.write)")
def change_contact(contact_id: Id, body: ContactChange, request: Request, db: DbSession) -> dict[str, Any]:
    account, areas = _caller(request, db, CONTACTS_WRITE)
    found, _right = folk.visible_contact(db, account, contact_id)
    if areas is not None and found.book_id not in areas:
        raise error("contact_not_found", "This contact does not exist.", 404)
    changed = folk.update_contact(db, account, contact_id, {"fields": body.fields.model_dump()}, body.etag)
    return _contact_out(folk.contact_out(changed, None))
