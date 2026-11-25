"""Adds a second factor of 0.1.0 to the "Bestand" database, made by 0.1.0's own routes, for the contract tests.

The slim "Bestand" (``bauen.py``) holds no second factor; the test ``test_bestand.py`` stays as it is. The contract
tests of the shared account module (``tests/nexkonten``) ask for one, though: authenticator apps and recovery codes
set up before the module must keep counting. This script loads ``bestand-0.1.0.sql.gz`` with the code that is checked
out (it must be 0.1.0), signs ``kim`` in and sets up an authenticator through ``/api/auth/totp/begin`` and
``/api/auth/totp/confirm``, and writes what 0.1.0 stored in the account's row into ``faktor-0.1.0.json.gz``
(gzip'ed like the dump: the hashes in it are no secrets, but a scanner cannot tell). The adapter
(``tests/nexkonten_adapter.py``) writes these columns back after loading the dump.

    git worktree add ../nexfolk-<commit> <commit>
    cd ../nexfolk-<commit>/backend
    <venv>/python <this repo>/backend/tests/bestand/faktor.py --ziel <this repo>/backend/tests/bestand
"""

from __future__ import annotations

import argparse
import gzip
import json
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

HIER = Path(__file__).resolve().parent
NAME = "kim"


def faktor_datei(ordner: Path = HIER) -> Path:
    return ordner / "faktor-0.1.0.json.gz"


def bauen(ziel: Path) -> None:
    sys.path.insert(0, str(HIER))
    from bauen import FASSUNG, OEFFENTLICHE_ADRESSE, TAB, _umgebung, dump_datei, manifest_datei

    daten = Path(tempfile.mkdtemp(prefix="nexfolk-faktor-"))
    _umgebung(daten)
    sys.path.insert(0, str(Path.cwd()))

    from fastapi.testclient import TestClient

    from app import __version__
    from app.config import get_settings
    from app.db import engine
    from app.main import app
    from app.services import totp

    if __version__ != FASSUNG:
        sys.exit(f"This is nexfolk {__version__}; the second factor must come from {FASSUNG}.")
    konto = next(k for k in json.loads(manifest_datei(ziel).read_text(encoding="utf-8"))["konten"] if k["name"] == NAME)

    engine.dispose()
    datenbank = get_settings().database_path
    datenbank.parent.mkdir(parents=True, exist_ok=True)
    verbindung = sqlite3.connect(str(datenbank))
    verbindung.executescript(gzip.decompress(dump_datei(ziel).read_bytes()).decode("utf-8"))
    verbindung.commit()
    verbindung.close()

    with TestClient(app, base_url=OEFFENTLICHE_ADRESSE, headers=TAB) as browser:
        assert browser.post("/api/auth/login", json={"name": NAME, "password": konto["passwort"]}).status_code == 200
        begonnen = browser.post("/api/auth/totp/begin").json()
        code = totp.code_at(begonnen["secret"], time.time())
        fertig = browser.post("/api/auth/totp/confirm", json={"code": code, "password": konto["passwort"]})
        assert fertig.status_code == 200, fertig.text
        codes = fertig.json()["recovery_codes"]

    engine.dispose()
    verbindung = sqlite3.connect(str(datenbank))
    zeile = verbindung.execute(
        "SELECT totp_secret_enc, totp_recovery, totp_last_step FROM accounts WHERE name = ?", (NAME,)
    ).fetchone()
    verbindung.close()
    faktor_datei(ziel).write_bytes(gzip.compress(json.dumps({
        "fassung": FASSUNG,
        "name": NAME,
        "geheimnis": begonnen["secret"],
        "wiederherstellungscodes": codes,
        "spalten": {"totp_secret_enc": zeile[0], "totp_recovery": zeile[1], "totp_last_step": zeile[2]},
    }, indent=2, ensure_ascii=False).encode("utf-8") + b"\n", mtime=0))
    print(f"written {faktor_datei(ziel)}")


if __name__ == "__main__":
    teile = argparse.ArgumentParser()
    teile.add_argument("--ziel", type=Path, default=HIER)
    bauen(teile.parse_args().ziel)
