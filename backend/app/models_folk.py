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

RIGHT_READ = "read"
RIGHT_WRITE = "write"
RIGHTS = (RIGHT_READ, RIGHT_WRITE)


class AddressBook(Base):
    __tablename__ = "address_books"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    owner_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    color: Mapped[str] = mapped_column(String(9), default="#8a4f7d")
    #: Where the book came from, for the line under its name ("Aus iCloud umgezogen am …"); empty for an own book.
    origin: Mapped[str] = mapped_column(String(200), default="", server_default="")
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    #: Counts up with every change of a contact in the book (the sync token of the phones, stage 3).
    revision: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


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
