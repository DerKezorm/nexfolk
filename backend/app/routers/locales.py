"""The operator's own languages, for the language menus: the routes of the shared module ``sprachen``
(``nexsprachen.api``) under the same paths as before (``/api/locales``, ``/{code}``), with ``/template`` beside them.

Readable without signing in: the sign-in page is shown in the chosen language too, and the texts are the same for
everybody. The list names the built-in languages too now (``built_in``, ``own``); the page of before skipped them
already."""

from __future__ import annotations

from typing import Any

from ..deps import require_operator
from ..errors import error as refusal
from ..services import locales  # noqa: F401  (configures the module before its routes are used)
from ..vendor.nexsprachen import api


def _error(code: str, message: str, status: int, values: dict[str, Any]) -> Exception:
    return refusal(code, message, status, **values)


router = api.router(operator=require_operator, error=_error, tags=["locales"])
