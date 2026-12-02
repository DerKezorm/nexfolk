"""The routes of the shared module immich: ``/api/immich`` for the page (the dialog, taking a photo, connecting and the
operator's card). nexfolk has no app of its own under ``/api/app/1`` yet (as with sharing); once it has, the same
routes go there a second time with ``setup=False`` and ``neximmich.api.FEATURE`` into its ``hello.features``. Who asks
comes from ``deps.require_account``; refusals in nexfolk's form (``errors.error``)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from ..deps import Account
from ..errors import error
from ..services.immich_store import request_store, viewer_of
from ..vendor.neximmich import api as immich_api

PREFIX = "/api/immich"
#: The module's bodies under names of their own in the description, beside nexfolk's own schemas.
SCHEMA_NAMES = {"KeyIn": "ImmichKeyIn", "SearchIn": "ImmichSearchIn", "TakeIn": "ImmichTakeIn",
                "AdminIn": "ImmichAdminIn"}


def _viewer(account: Account) -> Any:
    return viewer_of(account)


def _refusal(code: str, message: str, status: int, values: dict[str, Any]) -> Exception:
    return error(code, message, status, **values)


router: APIRouter = immich_api.router(viewer=_viewer, store=request_store, prefix=PREFIX, setup=True, error=_refusal,
                                      tags=["immich"], schema_names=SCHEMA_NAMES)
