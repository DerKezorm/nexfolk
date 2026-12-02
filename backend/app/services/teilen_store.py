"""The shared module teilen (``vendor/nexteilen``) over nexfolk's own tables: an address book is the thing, its owner
is ``address_books.owner_id``, ``book_shares`` holds who has it at which level, the accounts are the people.

- **Levels:** ``read`` and ``edit`` (before 0.3.0 ``write``; ``db._levels_of_teilen`` turns the rows of before into
  ``edit`` once at start). No ``manage``: only the owner shares an address book, as before (a family's books have one
  person who looks after them; ``hand_on`` gives a book to the first who may change it when its owner goes).
- **Not shareable:** a book read along from iCloud, Google or another CardDAV server. The source stays the source and
  nexfolk never hands such a book on to phones; the page has said "Read along, cannot be shared" since 0.1.0.
- **No guest link** (decision 7: never for contacts). The store still answers the module's questions about one.
- **Mail** "X shared the address book … with you" over ``post`` when a book is newly shared; nothing on a changed
  level, a share taken back or a person leaving. On from the start, each person switches it off for itself on My
  account › Notifications (``preferences["share_mail"]``, next to ``reminders``; decision 8, teilen 0.1.3).

Sharing and ending change nothing at the phones by themselves: a device gets a shared book once its person chooses it
there (``folk.books_for_device``), with the right of the share (``dav.book_props``).
"""

from __future__ import annotations

import dataclasses
from collections.abc import Iterator
from datetime import UTC, tzinfo
from typing import Any
from urllib.parse import quote

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import OPERATOR, Account
from ..models_folk import AddressBook, BookShare
from ..security import decrypt_secret, encrypt_secret
from ..vendor import nexpost, nexteilen
from . import folk, mailer
from .post_store import PostStore

KIND = "address_book"
#: Where the browser opens a book: its list of contacts.
LINK = "/buch/{id}"
LEVELS = (nexteilen.READ, nexteilen.EDIT)
#: The context of the sealed token (no address book has a guest link; the store still answers the module).
TOKEN_CONTEXT = "nexfolk-share-link"


def _book_id(text: str) -> str:
    """The id of a book from a route: a UUID of 36 characters at most."""
    if not text or len(text) > 36:
        raise ValueError(text)
    return text


def configure() -> None:
    nexteilen.configure(nexteilen.AppConfig(
        app_name="nexfolk",
        kinds=(nexteilen.Kind(
            KIND,
            levels=LEVELS,
            guest=False,
            phrase={"de": "das Adressbuch „{name}“", "en": "the address book “{name}”",
                    "fr": "le carnet d’adresses « {name} »"},
            thing_id=_book_id,
        ),),
    ))


class TeilenStore:
    """``nexteilen.Store`` inside one session."""

    def __init__(self, db: Session, *, base: str = "") -> None:
        self.db = db
        self.base = base
        self._post: PostStore | None = None

    # --- Things and shares --------------------------------------------------------------------------------------

    def thing(self, kind: str, thing_id: Any) -> nexteilen.Thing | None:
        if kind != KIND:
            return None
        book = self.db.get(AddressBook, str(thing_id))
        if book is None:
            return None
        owner = self.db.get(Account, book.owner_id)
        # A deleted owner's books are seen by nobody until the account goes for good (``folk.right_of``).
        if owner is None or owner.deleted_at is not None:
            return None
        return nexteilen.Thing(kind=KIND, id=book.id, name=book.name, owner=book.owner_id,
                               levels=() if book.source_kind else LEVELS, guest=False, link=LINK.format(id=book.id))

    def shares(self, kind: str, thing_id: Any) -> list[nexteilen.Share]:
        # A book has no trash: when it goes, its shares go with it.
        if self.thing(kind, thing_id) is None:
            return []
        rows = self.db.scalars(select(BookShare).join(Account, Account.id == BookShare.account_id)
                               .where(BookShare.book_id == str(thing_id), Account.deleted_at.is_(None))
                               .order_by(BookShare.id)).all()
        return [nexteilen.Share(account=row.account_id, level=row.right, since=row.created_at) for row in rows]

    def set_share(self, kind: str, thing_id: Any, account: Any, level: str, change: nexteilen.Change) -> None:
        folk.grant(self.db, str(thing_id), int(account), level)

    def remove_share(self, kind: str, thing_id: Any, account: Any, change: nexteilen.Change) -> None:
        folk.ungrant(self.db, str(thing_id), int(account))

    # --- People -----------------------------------------------------------------------------------------------

    @staticmethod
    def _person(row: Account) -> nexteilen.Person:
        gone = row.deleted_at is not None or row.blocked_at is not None
        picture = ""
        if row.avatar_at is not None and not gone:
            picture = f"/api/avatars/{row.id}?v={quote(row.avatar_at.isoformat(), safe='')}"
        return nexteilen.Person(id=row.id, name=row.shown_name, picture=picture, blocked=gone)

    def people(self) -> list[nexteilen.Person]:
        return [self._person(row) for row in self.db.scalars(select(Account).where(Account.deleted_at.is_(None)))]

    def person(self, account: Any) -> nexteilen.Person | None:
        row = self.db.get(Account, int(account)) if str(account).isdigit() else None
        return self._person(row) if row is not None else None

    def person_by_address(self, address: str) -> nexteilen.Person | None:
        rows = self.db.scalars(select(Account).where(func.lower(Account.email) == address.strip().lower(),
                                                     Account.deleted_at.is_(None))).all()
        return self._person(rows[0]) if len(rows) == 1 else None

    # --- Guest links: never for contacts (decision 7) -----------------------------------------------------------

    def guest_link(self, kind: str, thing_id: Any) -> nexteilen.GuestLink | None:
        return None

    def save_guest_link(self, kind: str, thing_id: Any, link: nexteilen.GuestLink) -> None:
        raise RuntimeError("address books have no guest link")

    def remove_guest_link(self, kind: str, thing_id: Any) -> None:
        return None

    def guest_link_by_hash(self, token_hash: str) -> tuple[str, Any, nexteilen.GuestLink] | None:
        return None

    def guest_links_allowed(self) -> bool:
        return False

    def seal(self, text: str) -> str:
        return encrypt_secret(text, TOKEN_CONTEXT)

    def unseal(self, sealed: str) -> str:
        return decrypt_secret(sealed, TOKEN_CONTEXT)

    def time_zone(self, account: Any) -> tzinfo:
        # nexfolk keeps no time zone per account; only a guest link's last day would need one.
        return UTC

    def base_url(self) -> str:
        return self.base

    # --- Mail ---------------------------------------------------------------------------------------------------

    def share_mail(self, account: Any) -> bool:
        row = self.db.get(Account, int(account))
        return share_mail_of(row) if row is not None else True

    def notify(self, account: Any) -> Any:
        self._post = self._post or PostStore(self.db)
        recipient = self._post.recipient(account)
        if recipient is None:
            return None
        # In the language of the person's account, else of its browser at the last sign-in, else of the server
        # (``mailer.language_for``, as every other mail of nexfolk to an account).
        row = self.db.get(Account, int(account))
        return dataclasses.replace(recipient, language=mailer.language_for(self.db, row))

    def send(self, letter: Any) -> None:
        self._post = self._post or PostStore(self.db)
        nexpost.outbox.queue(self._post, letter)

    def commit(self) -> None:
        self.db.commit()


def share_mail_of(account: Account) -> bool:
    """Whether the account wants the mail of a new share: on until it switched it off (only an explicit ``False``
    in its preferences counts)."""
    prefs = account.preferences if isinstance(account.preferences, dict) else {}
    return prefs.get("share_mail") is not False


def set_share_mail(db: Session, account_id: int, on: bool) -> None:
    """The account's own choice of the mail of a new share, kept with its other notification choices."""
    row = db.get(Account, account_id)
    assert row is not None
    prefs = dict(row.preferences) if isinstance(row.preferences, dict) else {}
    prefs["share_mail"] = bool(on)
    row.preferences = prefs
    db.commit()


def request_store(request: Request) -> Iterator[TeilenStore]:
    """The dependency of the module's routes: a store over a session of its own, with the server's address (the
    public one the operator set, else as the request reached it) for the button of the mail."""
    from ..db import SessionLocal
    from ..routers.devices import base_url

    with SessionLocal() as db:
        yield TeilenStore(db, base=base_url(request, db))


def viewer_of(account: Account) -> nexteilen.Viewer:
    return nexteilen.Viewer(id=account.id, operator=account.role == OPERATOR, language=account.language or "")
