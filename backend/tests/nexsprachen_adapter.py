"""nexsprachen contract tests: nexfolk's adapter (copied once from the module's template, now nexfolk's file).

The contract tests in ``backend/tests/nexsprachen/`` run the module inside nexfolk: its routes under ``/api/locales``
(readable without signing in, the sign-in page needs them), its check of operators and its folder of before
(``locales_dir``, by default ``<data_dir>/locales``). The page makes the template from its English texts, so the
server hands out none. The database and data folder are the ones of the test session (``tests/conftest.py``).
"""

from __future__ import annotations

import shutil
import tempfile
from pathlib import Path
from typing import Any, ClassVar

from sprachen_contract import StandardAdapter


class Adapter(StandardAdapter):
    package = "app.vendor.nexsprachen"
    prefix = "/api/locales"
    also: tuple[str, ...] = ()
    built_in: ClassVar[dict[str, str]] = {"de": "Deutsch", "en": "English"}
    public_read = True
    has_template = False
    # The names of nexfolk's routes in its description before the module (written out here, not taken from the router,
    # so a changed name in routers/locales.py shows). nexfolk describes its interface under /api/openapi.json when
    # NEXFOLK_API_DOCS is on; the tests run with it off, so start() serves the same description there for a while.
    openapi_path = "/api/openapi.json"
    operation_ids: ClassVar[dict[str, str]] = {
        "list": "list_locales_api_locales_get",
        "read": "read_locale_api_locales__code__get",
        "upload": "upload_locale_api_locales__code__put",
        "remove": "delete_locale_api_locales__code__delete",
    }
    summaries: ClassVar[dict[str, str]] = {
        "list": "Languages the operator added",
        "read": "The texts of one added language",
        "upload": "Add or replace a language (operator)",
        "remove": "Remove an added language (operator)",
    }
    schema_names: ClassVar[dict[str, str]] = {"LanguageEntry": "LocaleEntry", "LocaleEntry": "LocaleEntry"}

    def start(self) -> None:
        from app.config import get_settings
        from app.services import locales

        settings = get_settings()
        self._before = settings.locales_dir
        # A fresh folder, as on a new server.
        self._folder = Path(tempfile.mkdtemp(prefix="nexfolk-locales-"))
        settings.locales_dir = self._folder
        locales.configure()
        self._clients: list[Any] = []
        self._description = self._describe()

    def stop(self) -> None:
        from app.config import get_settings
        from app.services import locales

        for client in self._clients:
            client.close()
        if self._description is not None:
            from app.main import app

            app.router.routes.remove(self._description)
        get_settings().locales_dir = self._before
        locales.configure()
        shutil.rmtree(self._folder, ignore_errors=True)

    def restart(self) -> None:
        """nexfolk's start on the same folder, the whole of it (``main.lifespan``: ``configure``, then
        ``tidy_at_start``, as in production)."""
        from fastapi.testclient import TestClient

        from app.main import app

        with TestClient(app):
            pass

    def _describe(self) -> Any:
        """What FastAPI serves at ``openapi_url`` with the docs on (``JSONResponse(app.openapi())``); None when the
        app serves it already."""
        from fastapi.responses import JSONResponse
        from starlette.routing import Route

        from app.main import app

        if app.openapi_url == self.openapi_path:
            return None
        route = Route(self.openapi_path, lambda _request: JSONResponse(app.openapi()), include_in_schema=False)
        app.router.routes.insert(0, route)
        return route

    def client(self, role: str) -> Any:
        from app.models import MEMBER, OPERATOR
        from tests.conftest import make_account, new_client

        if role == "anonymous":
            client = new_client()
        else:
            client = new_client(make_account(f"sprachen-{role}", OPERATOR if role == "operator" else MEMBER))
        self._clients.append(client)
        return client
