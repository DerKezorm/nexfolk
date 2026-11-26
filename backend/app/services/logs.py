"""Logging, from the shared module ``log`` (``app/vendor/nexlog``, bauplaene/log 1.0.0).

nexfolk writes its log to ``data/logs/nexfolk.log``. The file rolls over at a size limit, three older files are kept,
and files older than 14 days are deleted. Four levels (``quiet``, ``normal``, ``detailed``, ``trace``); the two deep
ones switch themselves off; ``NEXFOLK_LOG_LEVEL`` overrides the stored level. All of it lives in the module now; this
file only tells it what is nexfolk's own and keeps the names every caller used (``from app.services import logs``).

Messages are English on purpose: log lines end up in bug reports and web searches. ``tests/test_log_language.py``
keeps that rule.

⚠️ What never goes into the log, at any level: the content of a contact or a photo, search terms, passwords,
tokens, keys, session identifiers. Paths, sizes, counts, accounts and results do. The id of a contact or book is part
of its path and may appear at ``detailed`` and below. ``tests/test_log_secrets.py`` scans the code for the obvious
mistakes; the module's blacking out is the net below that rule.
"""

from __future__ import annotations

from pathlib import Path

from .. import private
from ..config import get_settings
from ..vendor import nexlog

# The names of the module, as nexfolk's callers know them.
from ..vendor.nexlog import *

#: The keys nexfolk's log blacked out before the module (inherited from its frame), and the prefixes of nexfolk's own
#: tokens (devices, MCP, the card, the API; the refresh tokens and codes of MCP programs; the tokens of connections with
#: other nex apps): what follows them never reaches the log.
KEY_PREFIXES = ("nxa_", "nxc_", "nxl_", "nxr_", "nfd_", "nf_mcp_", "nf_deck_", "nf_api_", "nfr_", "nfc_", "nfv_",
                "nfvr_", "nfvo_")
#: Path segments followed by a secret of nexfolk's own: the address of the birthday calendar (the address is the key)
#: and the setup link of a device behind its QR code.
TOKEN_PATHS = ("birthdays", "device-setup")


def configure(log_dir: Path | None = None) -> None:
    """What the module needs of nexfolk: its name, folder, environment variable and rules. Done once on import, so
    every caller (the start, the tests) finds it configured. ``log_dir``: another folder (the contract tests)."""
    nexlog.configure(
        nexlog.AppConfig(
            app_name="nexfolk",
            log_dir=log_dir if log_dir is not None else (lambda: get_settings().data_dir / "logs"),
            env_level=lambda: get_settings().log_level or "",
            key_prefixes=KEY_PREFIXES,
            token_paths=TOKEN_PATHS,
            tighten=private.tighten,
        )
    )


configure()
