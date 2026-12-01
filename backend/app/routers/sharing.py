"""Sharing an address book through the shared module teilen (``vendor/nexteilen``, since 0.3.0): the dialog "Share"
of the page asks ``/api/sharing/…`` (the people of the server with their pictures, who has the book, share, change the
level, take back, leave). nexfolk has no app of its own under ``/api/app/1`` yet; once it has, the same routes go there
a second time and ``nexteilen.api.FEATURE`` into its ``hello.features``.

The routes of before (``PUT``/``DELETE /api/books/{id}/shares/{account}`` in ``routers/folk.py``) stay for whoever
called them, and run through the same rules here (``share_old``, ``unshare_old``)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from ..deps import Account
from ..errors import error
from ..services.teilen_store import KIND, TeilenStore, request_store, viewer_of
from ..vendor.nexteilen import ShareError, rules
from ..vendor.nexteilen import api as teilen_api

PREFIX = "/api/sharing"


def _viewer(account: Account) -> Any:
    return viewer_of(account)


def _refusal(code: str, message: str, status: int, field: str | None = None) -> Exception:
    return error(code, message, status, **({"field": field} if field else {}))


router: APIRouter = teilen_api.router(viewer=_viewer, store=request_store, prefix=PREFIX, error=_refusal,
                                      tags=["sharing"])


def _refused(problem: ShareError) -> Exception:
    return _refusal(problem.code, problem.message, problem.status, problem.field)


def share_old(store: TeilenStore, account: Any, book_id: str, other_id: int, level: str) -> None:
    """``PUT /api/books/{id}/shares/{account}`` of before: shares or changes the level as the dialog does (the mail
    to a person newly given the book included)."""
    try:
        rules.share(store, viewer_of(account), KIND, book_id, other_id, level)
    except ShareError as problem:
        raise _refused(problem) from None
    store.commit()


def unshare_old(store: TeilenStore, account: Any, book_id: str, other_id: int) -> None:
    """``DELETE /api/books/{id}/shares/{account}`` of before: the owner takes a share back, or a person leaves."""
    try:
        rules.unshare(store, viewer_of(account), KIND, book_id, other_id)
    except ShareError as problem:
        raise _refused(problem) from None
    store.commit()
