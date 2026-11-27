"""Google as a source: the operator's project, an account's Google accounts, moving and reading along.

| Method | Path | What |
|---|---|---|
| GET, PUT, DELETE | ``/api/server/google`` | the Google Cloud project: client ID, secret, redirect (operator only) |
| GET | ``/api/google`` | whether Google is set up, and the account's connected Google accounts |
| POST | ``/api/google/start`` | the address of "Mit Google anmelden" (``back``: the page to return to) |
| GET | ``/api/google/callback`` | where Google sends the browser back |
| DELETE | ``/api/google/logins/{id}`` | "Trennen": the token goes, here and at Google |
| POST | ``/api/google/logins/{id}/books`` | the address books of a connected Google account |
| POST | ``/api/google/logins/{id}/move`` | the chosen ones moved, each into a new book of nexfolk |
| POST | ``/api/google/logins/{id}/read-along`` | the chosen ones read along (Google stays the source) |
| POST | ``/api/google/moved/{book}/news`` | what is new at Google since a book was moved from there |
| POST | ``/api/google/moved/{book}/pull`` | take what is new, or note it as not wanted |
| POST | ``/api/google/moved/{book}/back`` | contacts of books back to that Google account (``dry_run`` counts only) |

The ways of iCloud and other CardDAV servers (``routers/sources.py``) ask for a password; these take the token of
the Google account instead and otherwise do the same. No answer carries a token or the client secret.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from ..deps import Account, DbSession, OperatorAccount
from ..services import google, moving, sources
from .devices import base_url
from .sources import BookId, Uid, _card_out, _imported

router = APIRouter(tags=["sources"])


class GoogleSetupIn(BaseModel):
    client_id: Annotated[str, Field(max_length=300)] = ""
    #: Empty keeps the secret entered before (the page never has it).
    client_secret: Annotated[str, Field(max_length=300)] = ""
    #: Changed values make every account connect Google again; the operator saw how many and goes on.
    confirm: bool = False


class GoogleStartIn(BaseModel):
    back: Annotated[str, Field(max_length=300)] = ""


class GoogleBooksIn(BaseModel):
    books: list[Annotated[str, Field(max_length=1000)]] = Field(min_length=1, max_length=50)


class GoogleReadAlongIn(GoogleBooksIn):
    write: bool = True


class GooglePullIn(BaseModel):
    #: UID of a new card → the book it goes into, or "" for "nicht holen".
    take: Annotated[dict[Uid, BookId], Field(max_length=5000)] = {}
    supplement: Annotated[list[Uid], Field(max_length=5000)] = []


class GoogleBackIn(BaseModel):
    books: Annotated[list[Annotated[str, Field(max_length=36)]], Field(min_length=1, max_length=100)]
    dry_run: bool = False


# ---- The operator's project ----


@router.get("/api/server/google", summary="The project in the Google Cloud for \"Aus Google\"")
def setup(request: Request, _operator: OperatorAccount, db: DbSession) -> dict[str, Any]:
    return google.setup_view(db, base_url(request, db))


@router.put("/api/server/google", summary="Set up Google: client ID and secret, checked at Google at once")
def save_setup(payload: GoogleSetupIn, request: Request, _operator: OperatorAccount, db: DbSession) -> dict[str, Any]:
    return google.save_setup(
        db, base_url(request, db), client_id=payload.client_id, client_secret=payload.client_secret,
        confirm=payload.confirm,
    )


@router.delete("/api/server/google", summary="Remove the Google project")
def remove_setup(request: Request, _operator: OperatorAccount, db: DbSession, confirm: bool = False) -> dict[str, Any]:
    return google.remove_setup(db, base_url(request, db), confirm=confirm)


# ---- An account's Google accounts ----


@router.get("/api/google", summary="Whether Google is set up, and the connected Google accounts")
def state(account: Account, db: DbSession) -> dict[str, Any]:
    return {"ready": google.ready(db), "logins": google.logins(db, account)}


@router.post("/api/google/start", summary="The address of \"Mit Google anmelden\"")
def start(payload: GoogleStartIn, request: Request, account: Account, db: DbSession) -> dict[str, str]:
    return {"url": google.start(db, account, base_url(request, db), payload.back)}


@router.get("/api/google/callback", include_in_schema=False)
def callback(
    account: Account,
    db: DbSession,
    code: Annotated[str, Query(max_length=2000)] = "",
    state: Annotated[str, Query(max_length=200)] = "",
    error: Annotated[str, Query(max_length=200)] = "",
) -> RedirectResponse:
    return RedirectResponse(google.callback(db, account, code=code, state=state, problem=error), status_code=303)


@router.delete("/api/google/logins/{login_id}", status_code=204, summary="Disconnect a Google account")
def disconnect(
    login_id: int,
    account: Account,
    db: DbSession,
    books: Literal["pause", "keep", "remove"] = "pause",
) -> None:
    """``books``: what becomes of the books read along through it: keep them as nexfolk's own, remove them from
    nexfolk, or let them stand still until it is connected again."""
    google.disconnect(db, account, login_id, books)


@router.post("/api/google/logins/{login_id}/books", summary="The address books of a connected Google account")
def books(login_id: int, account: Account, db: DbSession) -> dict[str, Any]:
    try:
        found = google.find_books(db, account, login_id)
    except sources.SourceError as exc:
        raise exc.http() from exc
    return {"books": [{"url": b.url, "name": b.name} for b in found]}


@router.post("/api/google/logins/{login_id}/move", summary="Move address books from Google into nexfolk")
def move(login_id: int, payload: GoogleBooksIn, account: Account, db: DbSession) -> dict[str, Any]:
    try:
        moved = google.move(db, account, login_id, payload.books)
    except sources.SourceError as exc:
        raise exc.http() from exc
    return {"books": [_imported(result, book) for book, result in moved]}


@router.post("/api/google/logins/{login_id}/read-along", summary="Read address books along from Google")
def read_along(login_id: int, payload: GoogleReadAlongIn, account: Account, db: DbSession) -> dict[str, Any]:
    try:
        made = google.read_along(db, account, login_id, payload.books, payload.write)
    except sources.SourceError as exc:
        raise exc.http() from exc
    return {"books": [{"book": book.id, "name": book.name} for book in made]}


# ---- After a move from Google ----


@router.post("/api/google/moved/{book_id}/news", summary="What is new at Google since a book was moved")
def news(book_id: str, account: Account, db: DbSession) -> dict[str, Any]:
    origin = google.moved_origin(db, account, book_id)
    try:
        found = moving.news(db, account, book_id, origin.user, "")
    except sources.SourceError as exc:
        raise exc.http() from exc
    return {
        "new": [_card_out(remote) for remote in found.new],
        "supplement": [
            {**_card_out(remote), "contact": contact.id, "book": contact.book_id, "adds": grown}
            for remote, contact, grown in found.supplement
        ],
    }


@router.post("/api/google/moved/{book_id}/pull", summary="Take what is new at Google for a moved book")
def pull(book_id: str, payload: GooglePullIn, account: Account, db: DbSession) -> dict[str, Any]:
    origin = google.moved_origin(db, account, book_id)
    try:
        done = moving.pull(db, account, book_id, origin.user, "", payload.take, payload.supplement)
    except sources.SourceError as exc:
        raise exc.http() from exc
    return {"created": done.created, "supplemented": done.supplemented, "skipped": done.skipped}


@router.post("/api/google/moved/{book_id}/back", summary="Send contacts back to the Google account a book came from")
def send_back(book_id: str, payload: GoogleBackIn, account: Account, db: DbSession) -> dict[str, Any]:
    origin = google.moved_origin(db, account, book_id)
    try:
        done = moving.back(
            db, account, "google", origin.url, origin.user, "", origin.href, payload.books, dry_run=payload.dry_run
        )
    except sources.SourceError as exc:
        raise exc.http() from exc
    return {"sent": done.sent, "there": done.there, "lists": done.lists}
