"""Notifications in the browser (Web Push): the browsers that allowed them. The rules are in ``services/webpush.py``,
what they carry (the birthdays of the day) in ``services/birthdays.py``.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from .models import Base, UtcDateTime, utcnow


class WebPushSubscription(Base):
    """One browser that allowed notifications: its address at its push service and its two keys. It belongs to the
    session it was made in: signing out, a new password, "sign out everywhere" and the session's end take it along
    (``ON DELETE CASCADE``); a blocked or deleted account loses it at once (``webpush.accounts_out``)."""

    __tablename__ = "webpush_subscriptions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("auth_sessions.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(String(100))
    auth: Mapped[str] = mapped_column(String(40))
    user_agent: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    last_ok_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    #: The day (``YYYY-MM-DD``) whose birthday notification this browser got, or for which it was given up: once a day.
    pushed_day: Mapped[str] = mapped_column(String(10), default="", server_default="")
    #: Failed tries on ``failed_day``; after ``birthdays.PUSH_TRIES`` the day is given up for this browser.
    failed_day: Mapped[str] = mapped_column(String(10), default="", server_default="")
    fails: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
