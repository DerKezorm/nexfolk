"""The tables of the AI tools (MCP, the shared module ``vendor/nexmcp`` 1.1.0), after the module's reference tables.

The keys themselves stay rows of ``api_tokens`` (``kind = 'mcp'``): an MCP key made by hand (``nf_mcp_``) and the key
of a program that connected by OAuth (``client_id`` set, access ``nf_mcp_``, refresh ``nfr_``). An older nexfolk reads
only ``kind = 'api'`` (keys) and ``kind = 'device'`` there and never took a key at ``/api/mcp``: it sees none of them.
Here lie the programs that registered, their codes, what they spent, the rights per tool of a key and the requests
waiting for the account's yes. Only SHA-256 of codes and tokens is stored.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from .models import Base, UtcDateTime, utcnow


class McpClient(Base):
    """A program that registered itself (RFC 7591): public, with PKCE."""

    __tablename__ = "mcp_clients"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    redirect_uris: Mapped[Any] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    last_used_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)


class McpCode(Base):
    """A code an account gave a program on the consent page: traded once, within ten minutes."""

    __tablename__ = "mcp_codes"

    code_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    client_id: Mapped[str] = mapped_column(String(64))
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    redirect_uri: Mapped[str] = mapped_column(Text)
    challenge: Mapped[str] = mapped_column(String(128))
    level: Mapped[str] = mapped_column(String(16))
    #: The address books the program may reach; ``None`` for all the account sees.
    book_ids: Mapped[Any] = mapped_column(JSON, nullable=True)
    extras: Mapped[Any] = mapped_column(JSON, nullable=True)
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime)
    resource: Mapped[str] = mapped_column(Text, default="", server_default="")


class McpSpent(Base):
    """A code or refresh token a program traded in already: brought again, it ends the program."""

    __tablename__ = "mcp_spent"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    key_id: Mapped[int] = mapped_column(Integer, index=True)
    spent_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)


class McpToolRight(Base):
    """A key's own right for one tool, only where it differs from the default of the tool's group."""

    __tablename__ = "mcp_tool_rights"

    key_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tool: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(String(8))


class McpRequest(Base):
    """A call of a tool set to "ask", its arguments fixed, waiting for the account's yes (24 hours)."""

    __tablename__ = "mcp_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    key_id: Mapped[int] = mapped_column(Integer, index=True)
    key_name: Mapped[str] = mapped_column(String(200))
    tool: Mapped[str] = mapped_column(String(64))
    arguments: Mapped[str] = mapped_column(Text)
    digest: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16), index=True)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime)
    decided_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    decided_by: Mapped[str] = mapped_column(String(200), default="", server_default="")
    result: Mapped[str | None] = mapped_column(Text, nullable=True)
    summary: Mapped[str] = mapped_column(Text, default="", server_default="")
    dangerous: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
