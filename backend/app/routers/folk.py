"""The contacts in the browser: address books and their shares, contacts, labels, the trash. Sharing itself runs
through the shared module teilen (``routers/sharing.py``); the two routes of before stay here.

``GET /api/folk`` brings everything the page shows at once (a family's contacts are a few hundred); the changes go
through the routes below, each answering with what it changed.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Header, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from ..deps import Account, DbSession
from ..errors import error
from ..models import Account as AccountRow
from ..models_folk import LEGACY_WRITE, RIGHT_EDIT
from ..services import avatars, birthdays, elsewhere, folk, settings_service, verbinden, webpush
from ..services.teilen_store import TeilenStore, set_share_mail, share_mail_of
from . import sharing
from .devices import base_url

router = APIRouter(prefix="/api", tags=["contacts"])

Color = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]
Short = Annotated[str, Field(max_length=200)]
Id = Annotated[str, Field(min_length=1, max_length=36)]
#: The name of a book's symbol; checked by the service (``book_icon_invalid``), here only bounded.
Icon = Annotated[str, Field(max_length=200)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Phone(Strict):
    kind: Literal["mobile", "home", "work", "home_fax", "work_fax", "pager"]
    value: Annotated[str, Field(max_length=100)]


class Place(Strict):
    kind: Literal["home", "work"]
    value: Annotated[str, Field(max_length=500)]


class Address(Strict):
    kind: Literal["home", "work"]
    street: Short = ""
    postcode: Annotated[str, Field(max_length=40)] = ""
    city: Short = ""
    region: Short = ""
    country: Short = ""


class FieldsIn(Strict):
    prefix: Short = ""
    given: Short = ""
    middle: Short = ""
    family: Short = ""
    suffix: Short = ""
    nickname: Short = ""
    org: Short = ""
    department: Short = ""
    title: Short = ""
    phones: list[Phone] = Field(default_factory=list, max_length=50)
    emails: list[Place] = Field(default_factory=list, max_length=50)
    addresses: list[Address] = Field(default_factory=list, max_length=20)
    urls: list[Place] = Field(default_factory=list, max_length=50)
    #: ``YYYY-MM-DD`` or ``--MM-DD`` (without a year), or empty.
    birthday: Annotated[str, Field(pattern=r"^(\d{4}|-)-\d{2}-\d{2}$|^$")] = ""
    note: Annotated[str, Field(max_length=20000)] = ""


class Relation(Strict):
    kind: Annotated[str, Field(max_length=60)]
    contact: Id


class Anniversary(Strict):
    kind: Annotated[str, Field(max_length=60)]
    date: Annotated[str, Field(pattern=r"^(\d{4}|-)-\d{2}-\d{2}$")]


class Idea(Strict):
    text: Annotated[str, Field(max_length=500)]
    done: bool = False
    year: int | None = None


class PersonalIn(Strict):
    favorite: bool = False
    labels: list[Id] = Field(default_factory=list, max_length=200)
    ideas: list[Idea] = Field(default_factory=list, max_length=200)


class ContactIn(Strict):
    book: Id
    fields: FieldsIn
    relations: list[Relation] = Field(default_factory=list, max_length=100)
    anniversaries: list[Anniversary] = Field(default_factory=list, max_length=50)
    account: int | None = None
    personal: PersonalIn | None = None


class ContactPatch(Strict):
    book: Id | None = None
    fields: FieldsIn | None = None
    relations: list[Relation] | None = Field(default=None, max_length=100)
    anniversaries: list[Anniversary] | None = Field(default=None, max_length=50)
    account: int | None = None
    personal: PersonalIn | None = None


class BookIn(Strict):
    name: Annotated[str, Field(max_length=100)]
    color: Color = "#8a4f7d"
    icon: Icon = ""


class BookPatch(Strict):
    name: Annotated[str, Field(max_length=100)] | None = None
    color: Color | None = None
    icon: Icon | None = None


class ShareIn(Strict):
    #: ``write`` is the name of before 0.3.0 for ``edit`` (both are taken).
    right: Literal["read", "edit", "write"]


class LabelIn(Strict):
    name: Annotated[str, Field(max_length=60)]
    color: Color = "#7a6f78"


class LabelPatch(Strict):
    name: Annotated[str, Field(max_length=60)] | None = None
    color: Color | None = None


class Ids(Strict):
    ids: list[Id] = Field(min_length=1, max_length=5000)


class MoveIn(Ids):
    book: Id


class LabelSet(Ids):
    label: Id
    on: bool


class DefaultIn(Strict):
    book: Id


class CopyIn(Ids):
    book: Id


class BulkIn(Ids):
    #: Absent or null: unchanged; a text sets the field (an empty one clears it).
    org: Short | None = None
    department: Short | None = None
    title: Short | None = None


class ViewIn(Strict):
    #: ``list`` or ``table``; checked by the service (``view_invalid``) like the columns.
    mode: Annotated[str, Field(max_length=20)]
    columns: list[Annotated[str, Field(max_length=40)]] = Field(default_factory=list, max_length=50)


def _contact(db: Any, account: Any, contact_id: str) -> dict[str, Any]:
    contact, _ = folk.visible_contact(db, account, contact_id)
    return folk.contact_out(contact, folk._personal(db, account, [contact.id]).get(contact.id))


@router.get("/folk", summary="Everything the contacts page shows: books, contacts, labels, accounts, the default book")
def everything(account: Account, db: DbSession) -> dict[str, Any]:
    books = folk.books_out(db, account)
    contacts = folk.contacts_out(db, account, [b["id"] for b in books])
    return {
        "me": account.id,
        "people": folk.people(db),
        "books": books,
        "default_book": folk.default_book(db, account, books),
        "labels": folk.labels_out(db, account),
        "contacts": contacts,
        "duplicates": folk.duplicates(db, account, contacts),
        "view": folk.view_of(account),
        "nextime": verbinden.birthdays_in_nextime(db, account),
    }


# ---- Books ----


@router.post("/books", status_code=201, summary="A new address book of the own account")
def create_book(payload: BookIn, account: Account, db: DbSession) -> dict[str, Any]:
    book = folk.create_book(db, account, payload.name, payload.color, payload.icon)
    return {"id": book.id}


@router.patch("/books/{book_id}", status_code=204, summary="Rename an own address book or give it another colour")
def update_book(book_id: str, payload: BookPatch, account: Account, db: DbSession) -> None:
    folk.update_book(db, account, book_id, payload.name, payload.color, payload.icon)


@router.delete("/books/{book_id}", status_code=204, summary="Delete an own address book with its contacts")
def delete_book(book_id: str, account: Account, db: DbSession) -> None:
    folk.delete_book(db, account, book_id)


@router.put(
    "/books/{book_id}/shares/{account_id}",
    status_code=204,
    summary="Share an own address book with an account, to read or to change",
)
def set_share(book_id: str, account_id: int, payload: ShareIn, request: Request, account: Account,
              db: DbSession) -> None:
    # Since 0.3.0 through the shared module teilen, like the dialog "Share" (``routers/sharing.py``).
    level = RIGHT_EDIT if payload.right == LEGACY_WRITE else payload.right
    sharing.share_old(TeilenStore(db, base=base_url(request, db)), account, book_id, account_id, level)


@router.delete(
    "/books/{book_id}/shares/{account_id}",
    status_code=204,
    summary="End a share (the owner), or leave a book shared with oneself",
)
def remove_share(book_id: str, account_id: int, account: Account, db: DbSession) -> None:
    sharing.unshare_old(TeilenStore(db), account, book_id, account_id)


@router.put("/folk/default-book", status_code=204, summary="Where new contacts go when no book is open")
def set_default(payload: DefaultIn, account: Account, db: DbSession) -> None:
    folk.set_default_book(db, account, payload.book)


@router.put("/folk/view", status_code=204, summary="How the account sees the list of contacts: a list or a table")
def set_view(payload: ViewIn, account: Account, db: DbSession) -> None:
    folk.set_view(db, account, payload.mode, payload.columns)


# ---- Contacts ----


@router.post("/contacts", status_code=201, summary="A new contact in a book the account may change")
def create_contact(payload: ContactIn, account: Account, db: DbSession) -> dict[str, Any]:
    contact = folk.create_contact(db, account, payload.book, payload.model_dump())
    return _contact(db, account, contact.id)


@router.patch(
    "/contacts/{contact_id}",
    summary="Change a contact: its fields, what nexfolk keeps beside it, its book, "
    "or the account's own (favourite, labels, gift ideas)",
)
def update_contact(
    contact_id: str,
    payload: ContactPatch,
    account: Account,
    db: DbSession,
    if_match: Annotated[str | None, Header()] = None,
) -> dict[str, Any]:
    data = payload.model_dump(exclude_unset=True)
    folk.update_contact(db, account, contact_id, data, if_match)
    return _contact(db, account, contact_id)


@router.post("/contacts/{contact_id}/sorted", status_code=204, summary="A contact made on a phone is sorted in")
def sorted_in(contact_id: str, account: Account, db: DbSession) -> None:
    folk.sorted_in(db, account, contact_id)


@router.get("/contacts/{contact_id}/elsewhere", summary="What the connected nex apps have about a contact")
def in_other_apps(contact_id: str, account: Account, db: DbSession, response: Response) -> dict[str, Any]:
    """In den anderen Apps (verbinden 0.1.13): asked when a contact is opened, only of the apps the account is
    connected with; each answer is small (how many, the next or last one, where to open it)."""
    response.headers["Cache-Control"] = "no-store"
    return {"apps": elsewhere.about_contact(db, account, contact_id)}


@router.get("/contacts/{contact_id}/photo", summary="The photo of a contact")
def photo(contact_id: str, account: Account, db: DbSession) -> Response:
    data, media = folk.photo(db, account, contact_id)
    return Response(data, media_type=media, headers={"Cache-Control": "private, max-age=3600"})


@router.put("/contacts/{contact_id}/photo", summary="Set the photo of a contact (the picture itself as the body)")
async def set_photo(
    contact_id: str,
    request: Request,
    account: Account,
    db: DbSession,
    x: float | None = Query(None, ge=0, le=1, description="Left edge of the square, by the picture's width"),
    y: float | None = Query(None, ge=0, le=1, description="Top edge of the square, by the picture's height"),
    size: float | None = Query(None, gt=0, le=1, description="Side of the square, by the picture's shorter side"),
) -> dict[str, Any]:
    """The photo is the square chosen in the picture (``x``, ``y``, ``size``, relative, upright as the picture is
    shown), or its middle without them. The card carries only that square as a JPEG of 512 pixels; nexfolk keeps the
    picture it was cut from (1600 pixels at most) beside the card, so the square can be moved again later."""
    data = await request.body()
    try:
        source, width, height = avatars.photo_source(data)
        given = None if x is None or y is None or size is None else avatars.Crop(x, y, size)
        crop = avatars.fitted(given, width, height) if given else avatars.middle(width, height)
        picture = avatars.cut(source, crop)
    except avatars.AvatarError as exc:
        raise error(exc.code, exc.message, 422, max_mb=avatars.MAX_BYTES // (1024 * 1024)) from exc
    folk.set_photo(db, account, contact_id, picture, (source, width, height, crop))
    return _contact(db, account, contact_id)


@router.post("/photo/prepare", summary="A picture chosen for a contact's photo, ready to choose its square in")
async def prepare_photo(request: Request, account: Account) -> dict[str, Any]:
    """What the page shows in the dialog "Bildausschnitt" for a file chosen: the picture drawn anew as nexfolk keeps it
    (upright, 1600 pixels at most, a JPEG without anything of the file but its pixels; so a photo from an iPhone in
    HEIC shows in every browser), with its middle as the square to start from. Nothing is kept."""
    import base64

    del account
    data = await request.body()
    try:
        source, width, height = avatars.photo_source(data)
    except avatars.AvatarError as exc:
        raise error(exc.code, exc.message, 422, max_mb=avatars.MAX_BYTES // (1024 * 1024)) from exc
    return {"picture": "data:image/jpeg;base64," + base64.b64encode(source).decode("ascii"), "width": width,
            "height": height, "crop": avatars.middle(width, height).json()}


@router.get("/contacts/{contact_id}/photo/source", summary="The picture the photo of a contact is cut from")
def photo_source(contact_id: str, account: Account, db: DbSession, response: Response) -> dict[str, Any]:
    """To move the square again: the picture nexfolk cut the photo from with the square chosen then (``kept``), or,
    where a phone put another photo into the card since, the card's photo itself, all of it chosen."""
    import base64

    data, width, height, crop, kept = folk.photo_source(db, account, contact_id)
    response.headers["Cache-Control"] = "no-store"
    return {"picture": "data:image/jpeg;base64," + base64.b64encode(data).decode("ascii"), "width": width,
            "height": height, "crop": crop.json(), "kept": kept}


@router.delete("/contacts/{contact_id}/photo", summary="Remove the photo of a contact")
def remove_photo(contact_id: str, account: Account, db: DbSession) -> dict[str, Any]:
    folk.set_photo(db, account, contact_id, None)
    return _contact(db, account, contact_id)


@router.get("/contacts/{contact_id}/vcard", summary="The card of a contact as a .vcf file")
def card(contact_id: str, account: Account, db: DbSession) -> Response:
    contact, _ = folk.visible_contact(db, account, contact_id)
    name = (
        "".join(c for c in (contact.fields or {}).get("family") or "contact" if c.isalnum() or c in "-_") or "contact"
    )
    return Response(
        contact.vcard,
        media_type="text/vcard; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{name}.vcf"'},
    )


@router.post("/contacts/move", summary="Move contacts into another book")
def move(payload: MoveIn, account: Account, db: DbSession) -> dict[str, int]:
    return {"moved": folk.move_contacts(db, account, payload.ids, payload.book)}


@router.post("/contacts/copy", summary="Copy contacts into another book; each copy is a contact of its own")
def copy(payload: CopyIn, account: Account, db: DbSession) -> dict[str, Any]:
    ids = folk.copy_contacts(db, account, payload.ids, payload.book)
    return {"copied": len(ids), "ids": ids}


@router.post("/contacts/bulk", summary="Set company, department or position of many contacts at once")
def bulk(payload: BulkIn, account: Account, db: DbSession) -> dict[str, int]:
    values = {key: value for key, value in payload.model_dump(exclude={"ids"}).items() if value is not None}
    changed, skipped = folk.bulk_edit(db, account, payload.ids, values)
    return {"changed": changed, "skipped": skipped}


@router.post("/contacts/export", summary="The cards of chosen contacts as one vCard file")
def export_chosen(payload: Ids, account: Account, db: DbSession) -> Response:
    return Response(
        folk.export_selection(db, account, payload.ids),
        media_type="text/vcard; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="contacts.vcf"'},
    )


@router.post("/contacts/delete", summary="Put contacts into the trash")
def delete(payload: Ids, account: Account, db: DbSession) -> dict[str, int]:
    return {"deleted": folk.delete_contacts(db, account, payload.ids)}


@router.post("/contacts/label", status_code=204, summary="Give contacts one of the own labels, or take it away")
def label(payload: LabelSet, account: Account, db: DbSession) -> None:
    folk.set_label(db, account, payload.ids, payload.label, payload.on)


# ---- Trash ----


@router.get("/trash", summary="Deleted contacts of the books the account may change, for 30 days")
def trash(account: Account, db: DbSession) -> dict[str, Any]:
    return {"contacts": folk.trash_out(db, account), "days": folk.TRASH_DAYS}


@router.post("/trash/{contact_id}/restore", summary="Bring a contact back from the trash")
def restore(contact_id: str, account: Account, db: DbSession) -> dict[str, Any]:
    folk.restore(db, account, contact_id)
    return _contact(db, account, contact_id)


@router.delete("/trash/{contact_id}", status_code=204, summary="Delete a contact of the trash for good")
def purge_one(contact_id: str, account: Account, db: DbSession) -> None:
    folk.purge(db, account, contact_id)


@router.delete("/trash", summary="Empty the trash")
def purge_all(account: Account, db: DbSession) -> dict[str, int]:
    return {"deleted": folk.purge(db, account, None)}


# ---- Labels ----


@router.post("/labels", status_code=201, summary="A new label of the own account")
def create_label(payload: LabelIn, account: Account, db: DbSession) -> dict[str, Any]:
    created = folk.create_label(db, account, payload.name, payload.color)
    return {"id": created.id, "name": created.name, "color": created.color}


@router.patch("/labels/{label_id}", status_code=204, summary="Rename a label or give it another colour")
def update_label(label_id: str, payload: LabelPatch, account: Account, db: DbSession) -> None:
    folk.update_label(db, account, label_id, payload.name, payload.color)


@router.delete("/labels/{label_id}", status_code=204, summary="Delete a label; the contacts stay")
def delete_label(label_id: str, account: Account, db: DbSession) -> None:
    folk.delete_label(db, account, label_id)


class MergeIn(Strict):
    keep: Id
    drop: Id


class PairIn(Strict):
    a: Id
    b: Id


@router.post("/contacts/merge", summary="Two contacts that are one person: the second goes into the first")
def merge(payload: MergeIn, account: Account, db: DbSession) -> dict[str, Any]:
    folk.merge(db, account, payload.keep, payload.drop)
    return _contact(db, account, payload.keep)


@router.post("/duplicates/dismiss", status_code=204, summary="Two contacts are two people: not offered again")
def dismiss(payload: PairIn, account: Account, db: DbSession) -> None:
    folk.dismiss(db, account, payload.a, payload.b)


class RemindersIn(Strict):
    day: bool = True
    week: bool = True
    round: bool = True
    anniversaries: bool = True
    hour: Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")] = "08:00"
    mail: bool = False
    #: In the browsers that allowed notifications (Web Push); without the field: on.
    push: bool = True


class ShareMailIn(Strict):
    on: bool


class FeedIn(Strict):
    on: bool
    age: bool = True


def _feed_out(request: Request, db: Any, account: Any) -> dict[str, Any]:
    feed = birthdays.feed_of(account)
    if not feed.get("token"):
        return {"on": False, "age": True, "url": ""}
    base = settings_service.public_url(db) or str(request.base_url).rstrip("/")
    return {"on": True, "age": bool(feed.get("age", True)), "url": f"{base}/api/birthdays/{feed['token']}.ics"}


@router.get("/folk/reminders", summary="How the account is reminded of birthdays, and its calendar feed")
def reminders(request: Request, account: Account, db: DbSession) -> dict[str, Any]:
    return {
        "reminders": birthdays.reminders_of(account),
        "feed": _feed_out(request, db, account),
        "mail": bool(account.email),
        # How many browsers of the account allowed notifications (the hint at "In the browser").
        "browsers": len(webpush.subscriptions(db, account.id)),
        # The mail "X shared the address book … with you": on until the account switches it off (teilen 0.1.3).
        "share_mail": share_mail_of(account),
    }


@router.put("/folk/reminders", summary="Change how the account is reminded of birthdays")
def set_reminders(payload: RemindersIn, request: Request, account: Account, db: DbSession) -> dict[str, Any]:
    row = db.get(AccountRow, account.id)
    assert row is not None
    prefs = dict(row.preferences) if isinstance(row.preferences, dict) else {}
    prefs["reminders"] = payload.model_dump()
    row.preferences = prefs
    db.commit()
    return reminders(request, row, db)


@router.put("/folk/share-mail", summary="The mail when somebody shares an address book with the account on or off")
def set_share_mail_route(payload: ShareMailIn, request: Request, account: Account, db: DbSession) -> dict[str, Any]:
    set_share_mail(db, account.id, payload.on)
    row = db.get(AccountRow, account.id)
    return reminders(request, row, db)


@router.put("/folk/feed", summary="The calendar feed of the birthdays on or off")
def set_feed(payload: FeedIn, request: Request, account: Account, db: DbSession) -> dict[str, Any]:
    birthdays.set_feed(db, account, payload.on, payload.age)
    row = db.get(AccountRow, account.id)
    return _feed_out(request, db, row)


@router.post("/folk/feed/renew", summary="A new address for the calendar feed; the old one stops working")
def renew_feed(request: Request, account: Account, db: DbSession) -> dict[str, Any]:
    birthdays.renew_feed(db, account)
    row = db.get(AccountRow, account.id)
    return _feed_out(request, db, row)


@router.get("/birthdays/{token}.ics", summary="The birthdays as a calendar to subscribe to (the address is the key)")
def feed(token: str, db: DbSession) -> Response:
    from datetime import datetime

    account = birthdays.account_of_feed(db, token)
    if account is None:
        raise error("not_found", "Not found.", 404)
    return Response(
        birthdays.ics(db, account, datetime.now().astimezone().date()),
        media_type="text/calendar; charset=utf-8",
        headers={"Cache-Control": "private, max-age=3600"},
    )
