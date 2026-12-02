"""The tables of "Aus Immich" and of the crop of a contact's photo.

- ``immich_links`` (the shared module immich, ``vendor/neximmich``): one row per account that connected its own Immich,
  the connection sealed with the server's key in a context of the account (key, rights, the Immich account, how it went
  last). Goes with its account.
- ``contact_photo_sources``: the picture a contact's photo was cut from in nexfolk (an upload or a photo from Immich,
  made upright, at most ``avatars.SOURCE_SIZE`` pixels, nothing of the file kept but its pixels) and the square chosen
  in it, so that the crop can be moved and made larger again later. The card itself carries only the square that was
  cut (every phone shows it as it is). ``photo_hash`` is the SHA-256 of the photo cut from it: once a phone puts
  another photo into the card, the source no longer belongs to it and the crop starts from the card's photo. Goes with
  its contact.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Float, ForeignKey, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from .models import Base, UtcDateTime, utcnow


class ImmichLink(Base):
    __tablename__ = "immich_links"

    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True)
    sealed: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow, onupdate=utcnow)


class ContactPhotoSource(Base):
    __tablename__ = "contact_photo_sources"

    contact_id: Mapped[str] = mapped_column(ForeignKey("contacts.id", ondelete="CASCADE"), primary_key=True)
    #: JPEG, upright, without metadata.
    picture: Mapped[bytes] = mapped_column(LargeBinary)
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    #: The square cut from it, relative: left edge / width, top edge / height, side / the shorter side.
    x: Mapped[float] = mapped_column(Float)
    y: Mapped[float] = mapped_column(Float)
    size: Mapped[float] = mapped_column(Float)
    photo_hash: Mapped[str] = mapped_column(String(64))
    updated_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow, onupdate=utcnow)
