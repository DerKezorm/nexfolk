"""The tables of the connections with other nex apps (the shared module ``vendor/nexverbinden`` 0.1.1), after the
module's template (``SCHEMA`` of its partner app). New beside nexfolk's own tables, which stay as they are: the birthday
calendar's secret address and the device passwords keep working for phones and for apps that use them.

A connection is kept the same on both sides (``id`` shared); nexfolk keeps only hashes of the tokens it gave and the
partner's tokens sealed with its own key (``security.encrypt_secret``).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .models import Base, UtcDateTime


class AppConnection(Base):
    __tablename__ = "vb_connections"
    __table_args__ = (UniqueConstraint("account_id", "partner"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    partner: Mapped[str] = mapped_column(String(32))
    partner_base: Mapped[str] = mapped_column(Text)
    partner_account: Mapped[str] = mapped_column(String(200))
    uses: Mapped[Any] = mapped_column(JSON)
    grants: Mapped[Any] = mapped_column(JSON)
    #: The address books the partner may reach here (``None``: all, later ones too).
    areas_granted: Mapped[Any] = mapped_column(JSON, nullable=True)
    areas_used: Mapped[Any] = mapped_column(JSON, nullable=True)
    held: Mapped[str] = mapped_column(Text)
    issued_access_hash: Mapped[str] = mapped_column(String(64), unique=True)
    issued_refresh_hash: Mapped[str] = mapped_column(String(64), unique=True)
    issued_access_expires: Mapped[datetime] = mapped_column(UtcDateTime)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime)
    used_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    ok_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    state: Mapped[str] = mapped_column(String(16))
    stale_since: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    problem: Mapped[str | None] = mapped_column(String(64), nullable=True)
    partner_version: Mapped[str] = mapped_column(String(32), default="", server_default="")


class AppConnectionPending(Base):
    __tablename__ = "vb_pending"

    state_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"))
    partner: Mapped[str] = mapped_column(String(32))
    partner_base: Mapped[str] = mapped_column(Text)
    verifier: Mapped[str] = mapped_column(Text)
    areas_granted: Mapped[Any] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime)


class AppConnectionCode(Base):
    __tablename__ = "vb_codes"

    code_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"))
    partner: Mapped[str] = mapped_column(String(32))
    partner_base: Mapped[str] = mapped_column(Text)
    redirect_uri: Mapped[str] = mapped_column(Text)
    challenge: Mapped[str] = mapped_column(String(128))
    areas_granted: Mapped[Any] = mapped_column(JSON, nullable=True)
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime)


class AppConnectionSpent(Base):
    __tablename__ = "vb_spent"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    connection_id: Mapped[str] = mapped_column(String(64), index=True)
    at: Mapped[int] = mapped_column(Integer)


class AppConnectionWaiting(Base):
    """A revocation the partner has not heard yet."""

    __tablename__ = "vb_waiting"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    account_id: Mapped[int] = mapped_column(Integer)
    partner_base: Mapped[str] = mapped_column(Text)
    token: Mapped[str] = mapped_column(Text)
    since: Mapped[datetime] = mapped_column(UtcDateTime)
