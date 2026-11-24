"""Contacts from elsewhere and to elsewhere: a vCard file in and out, a move from iCloud or a CardDAV server.

| Method | Path | What |
|---|---|---|
| POST | ``/api/import/vcard?book=<id>`` or ``?name=<new book>`` | a vCard file (the body) into a book |
| GET | ``/api/export.vcf?book=<id>`` | the cards of one book, or (without ``book``) of every book the account sees |
| POST | ``/api/sources/books`` | the address books behind an account at iCloud or a CardDAV server |
| POST | ``/api/sources/move`` | the chosen ones moved, each into a new book of nexfolk |

A move copies once and forgets the password: nothing of the source is kept.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from ..db import SessionLocal
from ..deps import Account, DbSession
from ..errors import error
from ..services import folk, sources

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
