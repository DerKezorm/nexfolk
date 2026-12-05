"""The tables of the contacts: address books and their shares, contacts, labels, and what each account keeps.

A contact is its vCard (``vcard``, exactly as a phone or nexfolk wrote it) with the standard fields read out of it
(``fields``) for lists and search. What only nexfolk knows (relations, anniversaries, a birthday without its year, the
link to an account) lies beside it in ``extra``, bound to the contact, never inside the card. What one account keeps
for itself (favourite, labels, gift ideas) is a row of ``contact_personal``.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .models import Base, UtcDateTime, new_uuid, utcnow

#: The levels of a share, the names of the shared module teilen (``vendor/nexteilen``). Before 0.3.0 "change" was
#: stored as ``write`` (``LEGACY_WRITE``); ``db._levels_of_teilen`` turns such rows into ``edit`` once at start.
RIGHT_READ = "read"
RIGHT_EDIT = "edit"
RIGHTS = (RIGHT_READ, RIGHT_EDIT)
LEGACY_WRITE = "write"


class AddressBook(Base):
    __tablename__ = "address_books"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    owner_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    color: Mapped[str] = mapped_column(String(9), default="#8a4f7d")
    #: The name of the symbol the page shows for the book (``people``, ``briefcase``); empty for the usual look.
    icon: Mapped[str] = mapped_column(String(40), default="", server_default="")
    #: Where the book came from, for the line under its name ("Aus iCloud umgezogen am …"); empty for an own book.
    origin: Mapped[str] = mapped_column(String(200), default="", server_default="")
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    #: Counts up with every change of a contact in the book (the sync token of the phones, stage 3).
    revision: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    #: Read along from a source ("icloud", "google", "carddav"): the source stays the source, nexfolk keeps a copy in
    #: step and never hands the book on to phones. Empty for a book of nexfolk's own.
    source_kind: Mapped[str] = mapped_column(String(16), default="", server_default="")
    #: Changes made in nexfolk go back to the source; off, the book is read only in nexfolk.
    source_write: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")


class BookShare(Base):
    __tablename__ = "book_shares"
    __table_args__ = (UniqueConstraint("book_id", "account_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    book_id: Mapped[str] = mapped_column(ForeignKey("address_books.id", ondelete="CASCADE"), index=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    right: Mapped[str] = mapped_column(String(8), default=RIGHT_READ)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)


class Contact(Base):
    __tablename__ = "contacts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    book_id: Mapped[str] = mapped_column(ForeignKey("address_books.id", ondelete="CASCADE"), index=True)
    #: The card's UID, unique within its book.
    uid: Mapped[str] = mapped_column(String(255), index=True)
    #: The file name the phones know the card by (``<name>.vcf``), stage 3.
    resource: Mapped[str] = mapped_column(String(255), default="", server_default="")
    vcard: Mapped[str] = mapped_column(Text)
    #: The standard fields read out of ``vcard`` (``services/vcard.Fields`` without the photo).
    fields: Mapped[Any] = mapped_column(JSON)
    has_photo: Mapped[bool] = mapped_column(Boolean, default=False)
    #: What only nexfolk knows, shared with everyone who sees the book: relations, anniversaries, the birthday
    #: without its year, the account the contact is.
    extra: Mapped[Any] = mapped_column(JSON, nullable=True)
    etag: Mapped[str] = mapped_column(String(64))
    sort_name: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    updated_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    #: Made on a phone and not sorted in yet ("Neu vom Handy"): the device's name, stage 3.
    from_device: Mapped[str] = mapped_column(String(100), default="", server_default="")
    deleted_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True, index=True)
    deleted_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    #: In a book read along: where the card lives at the source and its ETag there; ``remote_dirty`` when it was
    #: changed (or deleted) in nexfolk and still has to go back.
    remote_href: Mapped[str] = mapped_column(String(1000), default="", server_default="")
    remote_etag: Mapped[str] = mapped_column(String(200), default="", server_default="")
    remote_dirty: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")


class ContactPersonal(Base):
    """What one account keeps of a contact for itself: never shown to anybody else."""

    __tablename__ = "contact_personal"
    __table_args__ = (UniqueConstraint("contact_id", "account_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    contact_id: Mapped[str] = mapped_column(ForeignKey("contacts.id", ondelete="CASCADE"), index=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    favorite: Mapped[bool] = mapped_column(Boolean, default=False)
    labels: Mapped[Any] = mapped_column(JSON, nullable=True)
    ideas: Mapped[Any] = mapped_column(JSON, nullable=True)


class Label(Base):
    """A label of one account ("Handwerker", "Weihnachtskarten"): only in nexfolk, only for that account."""

    __tablename__ = "labels"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    color: Mapped[str] = mapped_column(String(9), default="#7a6f78")
    position: Mapped[int] = mapped_column(Integer, default=0)


class Device(Base):
    """A phone or program with the address books (CardDAV): its own password, of which only the hash is kept, and
    the books it gets."""

    __tablename__ = "devices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    password_hash: Mapped[str] = mapped_column(String(64), unique=True)
    #: The ids of the books the device gets; ``None``: every book the account sees.
    books: Mapped[Any] = mapped_column(JSON, nullable=True)
    #: The program, from what it calls itself ("iPhone", "DAVx5"); empty until it first synced.
    client: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    last_used_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)


class DeviceSetup(Base):
    """The link behind the QR code: ten minutes, until the device first signs in. Until then it carries the device's
    password encrypted with the server's key, for the profile; used or run out, the password goes."""

    __tablename__ = "device_setups"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    device_id: Mapped[int] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"), index=True)
    password_enc: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime)
    used_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)


class CardChange(Base):
    """One change of a card in a book, numbered by the book's ``revision``: what a phone asks for since its last
    sync (``sync-collection``). A card that left the book (deleted, moved away) is a change with ``gone``."""

    __tablename__ = "card_changes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    book_id: Mapped[str] = mapped_column(ForeignKey("address_books.id", ondelete="CASCADE"), index=True)
    revision: Mapped[int] = mapped_column(Integer, index=True)
    resource: Mapped[str] = mapped_column(String(255))
    gone: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)


class DuplicateDismissal(Base):
    """Two contacts an account said are two different people: not offered as duplicates to it again."""

    __tablename__ = "duplicate_dismissals"
    __table_args__ = (UniqueConstraint("account_id", "first_id", "second_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    first_id: Mapped[str] = mapped_column(String(36))
    second_id: Mapped[str] = mapped_column(String(36))


class SourceLink(Base):
    """The connection of a book read along to its source: the address of the book there and the account's login,
    the password encrypted with the server's key."""

    __tablename__ = "source_links"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    book_id: Mapped[str] = mapped_column(ForeignKey("address_books.id", ondelete="CASCADE"), unique=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(16))
    url: Mapped[str] = mapped_column(String(1000))
    user: Mapped[str] = mapped_column(String(300))
    password_enc: Mapped[str] = mapped_column(Text)
    ctag: Mapped[str] = mapped_column(String(300), default="")
    last_sync_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    last_error: Mapped[str] = mapped_column(String(64), default="")


class RemoteDelete(Base):
    """A card that left a book read along (moved out) and still has to be deleted at the source."""

    __tablename__ = "remote_deletes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    book_id: Mapped[str] = mapped_column(ForeignKey("address_books.id", ondelete="CASCADE"), index=True)
    href: Mapped[str] = mapped_column(String(1000))
    etag: Mapped[str] = mapped_column(String(200), default="")


class MoveOrigin(Base):
    """Where a moved book came from: the kind of source, the address, the account's name and the book there, so that
    "Neue holen" and "Zurück" know where to ask. The password the owner gave last (an app-specific one for iCloud) is
    kept encrypted with the server's key (``password_enc``, empty for Google, which has a token), so that neither way
    asks again until the source refuses it. ``skipped`` are the UIDs the owner chose not to take ("nicht holen"); they
    are not offered again. ``seen`` holds each card of the source as nexfolk last saw it (UID → its standard fields
    without the photo), so that only what changed there since counts as new, not what changed in nexfolk."""

    __tablename__ = "move_origins"

    book_id: Mapped[str] = mapped_column(ForeignKey("address_books.id", ondelete="CASCADE"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16))
    url: Mapped[str] = mapped_column(String(1000))
    user: Mapped[str] = mapped_column(String(300))
    href: Mapped[str] = mapped_column(String(1000))
    skipped: Mapped[Any] = mapped_column(JSON, default=list)
    password_enc: Mapped[str] = mapped_column(Text, default="")
    seen: Mapped[Any] = mapped_column(JSON, nullable=True, default=dict)
    moved_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    pulled_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    returned_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)


class GoogleLogin(Base):
    """A Google account an account of nexfolk connected ("Mit Google anmelden"): its address and the refresh token
    Google gave, sealed with the server's key. Google has no password to ask again, so the token stays until the
    account disconnects it ("Trennen"); books moved or read along from Google find it by the address."""

    __tablename__ = "google_logins"
    __table_args__ = (UniqueConstraint("account_id", "email"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(String(320))
    token_enc: Mapped[str] = mapped_column(Text)
    connected_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
