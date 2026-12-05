"""Contacts from elsewhere and to elsewhere: a vCard file in and out, a move from iCloud or a CardDAV server.

| Method | Path | What |
|---|---|---|
| POST | ``/api/import/vcard?book=<id>`` or ``?name=<new book>`` | a vCard file (the body) into a book |
| GET | ``/api/export.vcf?book=<id>`` | the cards of one book, or (without ``book``) of every book the account sees |
| POST | ``/api/sources/books`` | the address books behind an account at iCloud or a CardDAV server |
| POST | ``/api/sources/move`` | the chosen ones moved, each into a new book of nexfolk |
| POST | ``/api/sources/{book}/news`` | what is new at the source of a moved book, and what it would add |
| POST | ``/api/sources/{book}/pull`` | take what is new, or note it as not wanted; add to contacts nexfolk has |
| POST | ``/api/sources/back`` | the contacts of books back to iCloud or a CardDAV server (``dry_run`` counts only) |

A move copies once and keeps where it came from (kind, address, name, book there) and the password, encrypted with the
server's key, so that fetching what is new and sending back know where to ask and need no password again. Either
takes a password given with the request instead and keeps that one; without any the answer is
``source_password_needed``.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from ..db import SessionLocal
from ..deps import Account, DbSession
from ..errors import error
from ..services import folk, moving, sources, vcard

router = APIRouter(tags=["sources"])


class Login(BaseModel):
    kind: Literal["icloud", "carddav"]
    url: Annotated[str, Field(max_length=500)] = ""
    user: Annotated[str, Field(min_length=1, max_length=300)]
    password: Annotated[str, Field(min_length=1, max_length=300)]


class MoveIn(Login):
    books: list[Annotated[str, Field(max_length=1000)]] = Field(min_length=1, max_length=50)


def _address(payload: Login) -> str:
    if payload.kind == "icloud":
        return sources.ICLOUD
    if not payload.url.strip():
        raise error("invalid_url", "Enter an address starting with http:// or https://.", 422)
    return payload.url.strip()


def _imported(result: sources.Imported, book: Any) -> dict[str, Any]:
    return {
        "book": book.id,
        "name": book.name,
        "created": result.created,
        "updated": result.updated,
        "skipped": result.skipped,
        "labels": result.labels,
    }


@router.post("/api/import/vcard", summary="A vCard file into a book (or a new one)")
async def import_vcard(
    request: Request,
    account: Account,
    book: Annotated[str | None, Query(max_length=36)] = None,
    name: Annotated[str | None, Query(max_length=100)] = None,
) -> dict[str, Any]:
    body = await request.body()
    if len(body) > sources.MAX_IMPORT_BYTES:
        raise error("too_large", "The request is too large.", 413)
    text = body.decode("utf-8", "replace")
    cards = sources.split_cards(text)
    if not cards:
        raise error("vcard_empty", "There are no contacts in the file.", 422)

    def work() -> dict[str, Any]:
        with SessionLocal() as db:
            target = (
                folk.writable(db, account, book)
                if book
                else folk.create_book(db, account, name or "Aus einer Datei", "#3f8f63")
            )
            if not book:
                target.origin = sources.stamp("Aus einer vCard-Datei geladen")
                db.commit()
            return _imported(sources.import_cards(db, account, target, cards), target)

    return await run_in_threadpool(work)


@router.get("/api/export.vcf", summary="The cards of a book, or of every book, as one vCard file")
def export(account: Account, db: DbSession, book: Annotated[str | None, Query(max_length=36)] = None) -> Response:
    if book:
        target, _ = folk.right_of(db, account, book)
        ids, filename = [target.id], "".join(c for c in target.name if c.isalnum() or c in " -_").strip() or "nexfolk"
    else:
        ids, filename = [b.id for b, _ in folk.visible_books(db, account)], "nexfolk"
    return Response(
        sources.export_cards(db, account, ids),
        media_type="text/vcard; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}.vcf"'},
    )


@router.post("/api/sources/books", summary="The address books behind an account at iCloud or a CardDAV server")
def remote_books(payload: Login, account: Account) -> dict[str, Any]:
    try:
        found = sources.find_books(_address(payload), payload.user.strip(), payload.password)
    except sources.SourceError as exc:
        raise exc.http() from exc
    return {"books": [{"url": b.url, "name": b.name} for b in found]}


@router.post("/api/sources/move", summary="Move address books from iCloud or a CardDAV server into nexfolk")
def move(payload: MoveIn, account: Account, db: DbSession) -> dict[str, Any]:
    try:
        fetched = sources.move_from(_address(payload), payload.user.strip(), payload.password, payload.books)
    except sources.SourceError as exc:
        raise exc.http() from exc
    origin = "Aus iCloud umgezogen" if payload.kind == "icloud" else "Von einem CardDAV-Server umgezogen"
    out = []
    for remote, cards in fetched:
        # iCloud calls its one book "card": in nexfolk it is "iCloud".
        name = "iCloud" if payload.kind == "icloud" and remote.name.lower() in ("card", "contacts", "") else remote.name
        book = folk.create_book(db, account, name, "#4a6491")
        book.origin = sources.stamp(origin)
        moving.remember(
            db, book, payload.kind, _address(payload), payload.user.strip(), remote.url, cards, payload.password
        )
        db.commit()
        out.append(_imported(sources.import_cards(db, account, book, cards), book))
    return {"books": out}


class ReadAlongIn(MoveIn):
    write: bool = True


class WriteIn(BaseModel):
    write: bool


@router.post("/api/sources/read-along", summary="Read address books along from iCloud or a CardDAV server")
def read_along(payload: ReadAlongIn, account: Account, db: DbSession) -> dict[str, Any]:
    from ..services import readalong

    base = _address(payload)
    try:
        found = {b.url: b for b in sources.find_books(base, payload.user.strip(), payload.password)}
    except sources.SourceError as exc:
        raise exc.http() from exc
    out = []
    for url in payload.books:
        remote = found.get(url)
        if remote is None:
            raise error("source_book_missing", "This address book is not there any more.", 422)
        book = readalong.connect(
            db, account, payload.kind, base, payload.user.strip(), payload.password, remote, payload.write
        )
        out.append({"book": book.id, "name": book.name})
    return {"books": out}


@router.patch("/api/sources/{book_id}", status_code=204, summary="Write changes back to the source, or not")
def set_write(book_id: str, payload: WriteIn, account: Account, db: DbSession) -> None:
    from ..services import readalong

    readalong.set_write(db, account, book_id, payload.write)


@router.post("/api/sources/{book_id}/sync", summary="Sync a book read along now")
def sync_now(book_id: str, account: Account, db: DbSession) -> dict[str, Any]:
    from ..services import readalong

    link = readalong.link_of(db, account, book_id)
    counts = readalong.sync(db, link)
    return {**counts, **readalong.out(db, link)}


class NewsIn(BaseModel):
    user: Annotated[str, Field(max_length=300)] = ""
    #: "" takes the password kept since the move or the last fetch.
    password: Annotated[str, Field(max_length=300)] = ""


Uid = Annotated[str, Field(max_length=255)]
BookId = Annotated[str, Field(max_length=36)]


class PullIn(NewsIn):
    #: UID of a new card → the book it goes into, or "" for "nicht holen".
    take: Annotated[dict[Uid, BookId], Field(max_length=5000)] = {}
    supplement: Annotated[list[Uid], Field(max_length=5000)] = []


class BackIn(Login):
    #: "" takes the password kept for this account at the source.
    password: Annotated[str, Field(max_length=300)] = ""
    href: Annotated[str, Field(min_length=1, max_length=1000)]
    books: Annotated[list[Annotated[str, Field(max_length=36)]], Field(min_length=1, max_length=100)]
    dry_run: bool = False


def _card_out(remote: moving.Remote) -> dict[str, Any]:
    f = remote.fields
    return {
        "uid": remote.uid,
        "name": vcard.display_name(f),
        "phone": f.phones[0]["value"] if f.phones else "",
        "email": f.emails[0]["value"] if f.emails else "",
    }


@router.post("/api/sources/{book_id}/news", summary="What is new at the source of a moved book")
def news(book_id: str, payload: NewsIn, account: Account, db: DbSession) -> dict[str, Any]:
    try:
        found = moving.news(db, account, book_id, payload.user.strip(), payload.password)
    except sources.SourceError as exc:
        raise exc.http() from exc
    return {
        "new": [_card_out(remote) for remote in found.new],
        "supplement": [
            {**_card_out(remote), "contact": contact.id, "book": contact.book_id, "adds": grown}
            for remote, contact, grown in found.supplement
        ],
    }


@router.post("/api/sources/{book_id}/pull", summary="Take what is new at the source of a moved book")
def pull(book_id: str, payload: PullIn, account: Account, db: DbSession) -> dict[str, Any]:
    try:
        done = moving.pull(
            db, account, book_id, payload.user.strip(), payload.password, payload.take, payload.supplement
        )
    except sources.SourceError as exc:
        raise exc.http() from exc
    return {"created": done.created, "supplemented": done.supplemented, "skipped": done.skipped}


@router.post("/api/sources/back", summary="Send the contacts of address books back to iCloud or a CardDAV server")
def send_back(payload: BackIn, account: Account, db: DbSession) -> dict[str, Any]:
    address, user = _address(payload), payload.user.strip()
    password = payload.password or moving.kept_password(db, account, address, user)
    if not password:
        raise error("source_password_needed", "Enter the password for this account.", 422)
    try:
        done = moving.back(
            db,
            account,
            payload.kind,
            address,
            user,
            password,
            payload.href,
            payload.books,
            dry_run=payload.dry_run,
        )
    except sources.SourceError as exc:
        raise exc.http() from exc
    return {"sent": done.sent, "there": done.there, "lists": done.lists}
