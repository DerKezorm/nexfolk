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

    def stop(self) -> None:
        from app.config import get_settings
        from app.services import locales

        for client in self._clients:
            client.close()
        get_settings().locales_dir = self._before
        locales.configure()
        shutil.rmtree(self._folder, ignore_errors=True)

    def client(self, role: str) -> Any:
        from app.models import MEMBER, OPERATOR
        from tests.conftest import make_account, new_client

        if role == "anonymous":
            client = new_client()
        else:
            client = new_client(make_account(f"sprachen-{role}", OPERATOR if role == "operator" else MEMBER))
        self._clients.append(client)
        return client
