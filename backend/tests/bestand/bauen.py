"""Builds the "Bestand" test database with the code that is checked out right now (slim: nexfolk has no release).

The test ``tests/test_bestand.py`` loads what this script wrote and checks that every way in that worked in that
version still works in the running one, above all the address book programs (CardDAV). That only means something if
the database comes from the OLD code. nexfolk has no tag yet; the fixture names the version and the commit it was
made from:

    git worktree add ../nexfolk-<commit> <commit>
    cd ../nexfolk-<commit>/backend
    <venv>/python tests/bestand/bauen.py --ziel <this repo>/backend/tests/bestand

⚠️ **Never rebuild it with a newer version and commit the result.** The script refuses to run when ``__version__``
is not ``FASSUNG``; a fixture for a later version gets its own file name.

Slim, as the draft allows for an app without installations: the operator from the setup with the code, accounts with
and without an address, two accounts with one address, an account through the provider only, an open invitation and
an open reset link of the operator; and the devices: one set up by the iPhone profile (``name+book``), one typed in
with the name, one typed in with the address, a book shared with another account and its device.

Only invented people and ``example.*`` addresses. Values the test needs (sessions, the links, the device passwords)
are made predictable by replacing ``secrets`` and ``devices.new_password``; the code paths are the version's.
Stored as gzip'ed SQL, not as ``.db``.
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import secrets
import sqlite3
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlencode, urlsplit

HIER = Path(__file__).resolve().parent
FASSUNG = "0.1.0"
COMMIT = "96691f0"
TESTSCHLUESSEL = "test-secret-key-for-the-test-run-only"
EINRICHTUNGSCODE = "test-setup-code"
ISSUER = "https://sso.example.com"
CLIENT_ID = "nexfolk-bestand"
CLIENT_GEHEIMNIS = "bestand-client"
KUERZEL = "sso"
OEFFENTLICHE_ADRESSE = "https://folk.example.com"
TAB = {"X-Nexfolk-Client": "tab-bestand0"}


def dump_datei(ordner: Path = HIER) -> Path:
    return ordner / f"bestand-{FASSUNG}.sql.gz"


def manifest_datei(ordner: Path = HIER) -> Path:
    return ordner / f"bestand-{FASSUNG}.json"


class FesterZufall:
    """Stands in for ``secrets`` where the test must know a value: ``bestand-<etikett>-<n>-festwert``."""

    def __init__(self) -> None:
        self.etikett = "unbenannt"
        self._zaehler = 0

    def token_urlsafe(self, nbytes: int | None = None) -> str:
        self._zaehler += 1
        return f"bestand-{self.etikett}-{self._zaehler:03d}-festwert"

    def __getattr__(self, name: str):
        return getattr(secrets, name)


def _umgebung(daten: Path) -> None:
    os.environ["NEXFOLK_DATA_DIR"] = str(daten)
    os.environ["NEXFOLK_LOCALES_DIR"] = str(daten / "locales")
    os.environ["NEXFOLK_SECRET_KEY"] = TESTSCHLUESSEL
    os.environ["NEXFOLK_SETUP_TOKEN"] = EINRICHTUNGSCODE
    os.environ["NEXFOLK_DISABLE_BACKGROUND"] = "1"
    os.environ["NEXFOLK_FRONTEND_DIST"] = str(daten / "no-frontend")
    os.environ["NEXFOLK_API_DOCS"] = "false"
    os.environ["NEXFOLK_GUIDE"] = "0"
    os.environ["NEXFOLK_LOG_LEVEL"] = ""
    os.environ["NEXFOLK_UPDATE_URL"] = "http://127.0.0.1:9/releases/latest"
    os.environ["NEXFOLK_ARGON2_TIME"] = "1"
    os.environ["NEXFOLK_ARGON2_MEMORY_KIB"] = "1024"
    os.environ["NEXFOLK_ARGON2_PARALLELISM"] = "1"


def bauen(ziel: Path) -> None:
    daten = Path(tempfile.mkdtemp(prefix="nexfolk-bestand-"))
    _umgebung(daten)
    backend = HIER.parent.parent
    sys.path.insert(0, str(backend))
    sys.path.insert(0, str(backend / "tests" / "nexoidc"))

    import oidc_fakes as fakes
    from fastapi.testclient import TestClient

    from app import __version__, security
    from app.config import get_settings
    from app.db import SessionLocal, engine
    from app.main import app
    from app.models import Account
    from app.services import accounts, devices, settings_service
    from app.vendor import nexoidc
    from app.vendor.nexoidc import attempt, protocol

    if __version__ != FASSUNG:
        sys.exit(f"This is nexfolk {__version__}; the fixture describes {FASSUNG}.")

    zufall = FesterZufall()
    for modul in (security, accounts, devices):
        modul.secrets = zufall  # type: ignore[attr-defined]
    devices.new_password = lambda: f"bestand-geraet-{zufall.etikett}"

    netz = fakes.Network()
    nexoidc.use_transport(netz.transport())
    protocol.clear_caches()
    attempt.forget_used_states()
    anbieter = netz.add(fakes.FakeProvider(ISSUER, client_id=CLIENT_ID, client_secret=CLIENT_GEHEIMNIS))

    konten: list[dict] = []
    geraete: list[dict] = []
    start = TestClient(app, base_url=OEFFENTLICHE_ADRESSE, headers=TAB)
    start.__enter__()

    def browser() -> TestClient:
        return TestClient(app, base_url=OEFFENTLICHE_ADRESSE, follow_redirects=False, headers=TAB)

    def ok(antwort, *codes: int):
        assert antwort.status_code in (codes or (200,)), (antwort.status_code, antwort.text[:300])
        return antwort

    def einladen(etikett: str, *, email: str = "", role: str = "member", days: int = 7) -> str:
        zufall.etikett = f"einladung-{etikett}"
        antwort = ok(betrieb.post("/api/invites", json={"days": days, "email": email, "role": role}), 201)
        return antwort.json()["link"].rsplit("/", 1)[-1]

    def annehmen(schluessel: str, *, anzeigename: str, passwort: str, etikett: str) -> TestClient:
        klient = browser()
        zufall.etikett = f"sitzung-{etikett}"
        ok(klient.post(f"/api/invite/{schluessel}", json={"display_name": anzeigename, "email": "",
                                                          "password": passwort, "password_confirm": passwort}))
        return klient

    def geraet(klient: TestClient, etikett: str, name: str, buecher: list[str] | None) -> dict:
        zufall.etikett = etikett
        return ok(klient.post("/api/devices", json={"name": name, "books": buecher}), 201).json()

    # The operator: setup with the code and an address.
    betrieb = browser()
    zufall.etikett = "sitzung-betrieb"
    pw_betrieb = "Bestand-betr-26"
    ok(betrieb.post("/api/setup", json={"display_name": "Betrieb Beispiel", "email": "betrieb@example.com",
                                        "password": pw_betrieb, "password_confirm": pw_betrieb, "language": "de",
                                        "code": EINRICHTUNGSCODE}))
    with SessionLocal() as db:
        settings_service.save(db, {"public_url": OEFFENTLICHE_ADRESSE})
    ok(betrieb.post("/api/oidc/admin/providers", json={"label": "SSO", "slug": KUERZEL, "issuer": ISSUER,
                                                       "client_id": CLIENT_ID, "client_secret": CLIENT_GEHEIMNIS}),
       201)
    konten.append({"name": "betrieb", "passwort": pw_betrieb, "email": "betrieb@example.com", "rolle": "operator"})

    # Jonas: address from the invitation, two books, three devices.
    pw_jonas = "Bestand-jonas26"
    jonas = annehmen(einladen("jonas", email="jonas@example.net"), anzeigename="Jonas Beispiel", passwort=pw_jonas,
                     etikett="jonas")
    familie = ok(jonas.post("/api/books", json={"name": "Familie"}), 201).json()["id"]
    arbeit = ok(jonas.post("/api/books", json={"name": "Arbeit"}), 201).json()["id"]
    ok(jonas.post("/api/contacts", json={"book": familie, "fields": {"given": "Ruth", "family": "Beispiel"}}), 201)
    ok(jonas.post("/api/contacts", json={"book": arbeit, "fields": {"given": "Theo", "family": "Kollege"}}), 201)
    konten.append({"name": "jonas", "passwort": pw_jonas, "email": "jonas@example.net", "rolle": "member"})

    # The iPhone profile: one account per book, user ``jonas+<book>``, principal with that user.
    iphone = geraet(jonas, "jonas-iphone", "iPhone von Jonas", None)
    profil = ok(jonas.get(f"/api/device-setup/{iphone['code']}/profile")).text
    assert f"jonas+{familie[:8]}" in profil
    geraete.append({"konto": "jonas", "art": "profile", "benutzer": f"jonas+{familie[:8]}",
                    "passwort": iphone["password"], "buch": familie, "slug": familie[:8]})
    # DAVx5 typed in with the name (all books), Thunderbird typed in with the address (one book).
    davx = geraet(jonas, "jonas-davx5", "Android", None)
    geraete.append({"konto": "jonas", "art": "name", "benutzer": "jonas", "passwort": davx["password"],
                    "buch": familie, "slug": ""})
    thunder = geraet(jonas, "jonas-thunderbird", "Thunderbird", [arbeit])
    geraete.append({"konto": "jonas", "art": "address", "benutzer": "jonas@example.net",
                    "passwort": thunder["password"], "buch": arbeit, "slug": ""})

    # A card made on the phone through CardDAV.
    import base64

    telefon = TestClient(app, base_url=OEFFENTLICHE_ADRESSE, headers={
        "Authorization": "Basic " + base64.b64encode(f"jonas:{davx['password']}".encode()).decode()})
    karte = ("BEGIN:VCARD\r\nVERSION:3.0\r\nN:Telefon;Ida;;;\r\nFN:Ida Telefon\r\n"
             "UID:bestand-ida-0001\r\nEND:VCARD\r\n")
    ok(telefon.request("PUT", f"/dav/books/jonas/{familie}/ida.vcf", content=karte.encode(),
                       headers={"If-None-Match": "*", "Content-Type": "text/vcard"}), 201)

    # Erika: no address; Jonas shares "Familie" with her to read; her phone sees it with Jonas as owner.
    pw_erika = "Bestand-erika26"
    erika = annehmen(einladen("erika"), anzeigename="Erika Muster", passwort=pw_erika, etikett="erika")
    with SessionLocal() as db:
        ids = {row.name: row.id for row in db.query(Account).all()}
    ok(jonas.put(f"/api/books/{familie}/shares/{ids['erika-muster']}", json={"right": "read"}), 204)
    erika_geraet = geraet(erika, "erika-iphone", "iPhone von Erika", None)
    geraete.append({"konto": "erika-muster", "art": "name", "benutzer": "erika-muster",
                    "passwort": erika_geraet["password"], "buch": familie, "slug": "", "geteilt_von": "jonas"})
    konten.append({"name": "erika-muster", "passwort": pw_erika, "email": "", "rolle": "member",
                   "sitzung": erika.cookies.get(security.SESSION_COOKIE)})

    # Kim and Lou: one address, two accounts (two profile saves at the same moment).
    pw_kim, pw_lou = "Bestand-kim-26", "Bestand-lou-26"
    annehmen(einladen("kim"), anzeigename="Kim", passwort=pw_kim, etikett="kim")
    annehmen(einladen("lou"), anzeigename="Lou", passwort=pw_lou, etikett="lou")
    with SessionLocal() as erste, SessionLocal() as zweite:
        kim = erste.query(Account).filter(Account.name == "kim").one()
        lou = zweite.query(Account).filter(Account.name == "lou").one()
        fuer_kim = accounts.clean_email(erste, "familie@example.net", own_id=kim.id)
        fuer_lou = accounts.clean_email(zweite, "Familie@Example.net", own_id=lou.id)
        kim.email, lou.email = fuer_kim, fuer_lou
        erste.commit()
        zweite.commit()
    konten += [
        {"name": "kim", "passwort": pw_kim, "email": "familie@example.net", "rolle": "member"},
        {"name": "lou", "passwort": pw_lou, "email": "Familie@Example.net", "rolle": "member"},
    ]

    # Robin: through the provider only, by an invitation.
    robin_person = {"sub": "bestand-robin", "preferred_username": "robin.sso", "name": "Robin Beispiel",
                    "email": "robin@example.org"}
    robin = browser()
    anbieter.person = dict(robin_person)
    zufall.etikett = "sitzung-robin"
    ziel_url = robin.get(f"/api/oidc/{KUERZEL}/start", params={"invite": einladen("robin")}).headers["location"]
    pfad = urlsplit(fakes.query_of(ziel_url)["redirect_uri"]).path
    zurueck = robin.get(f"{pfad}?{urlencode(anbieter.authorize(ziel_url))}")
    assert zurueck.status_code in (302, 303) and "error=" not in zurueck.headers["location"], zurueck.headers
    konten.append({"name": "robin.sso", "passwort": "", "email": "robin@example.org", "rolle": "member",
                   "anbieter": robin_person})

    # What waits: an invitation (30 days, an address) and a reset link of the operator for erika.
    offen = einladen("gast", email="gast@example.org", days=30)
    zufall.etikett = "ruecksetzen-erika"
    ruecksetzen = ok(betrieb.post(f"/api/accounts/{ids['erika-muster']}/reset-link",
                                  json={"days": 30, "current_password": pw_betrieb}), 201).json()["link"]

    start.__exit__(None, None, None)
    nexoidc.use_transport(None)
    engine.dispose()

    verbindung = sqlite3.connect(str(get_settings().database_path))
    try:
        virtuell = {z[0] for z in verbindung.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE 'CREATE VIRTUAL TABLE%'")}
        zeilen = [z for z in verbindung.iterdump()
                  if not z.startswith("PRAGMA writable_schema")
                  and not any(f'"{n}' in z or f"'{n}" in z or f"TABLE {n}" in z for n in virtuell)]
    finally:
        verbindung.close()
    ziel.mkdir(parents=True, exist_ok=True)
    dump_datei(ziel).write_bytes(gzip.compress(("\n".join(zeilen) + "\n").encode("utf-8"), mtime=0))
    manifest = {
        "fassung": FASSUNG,
        "commit": COMMIT,
        "oeffentliche_adresse": OEFFENTLICHE_ADRESSE,
        "anbieter": {"kuerzel": KUERZEL, "issuer": ISSUER, "client_id": CLIENT_ID, "client_geheimnis": CLIENT_GEHEIMNIS},
        "konten": konten,
        "geraete": geraete,
        "buecher": {"familie": familie, "arbeit": arbeit},
        "offene_einladung": {"schluessel": offen, "email": "gast@example.org"},
        "offener_ruecksetzlink": {"schluessel": ruecksetzen.rsplit("/", 1)[-1], "name": "erika-muster"},
    }
    manifest_datei(ziel).write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {dump_datei(ziel)} ({len(zeilen)} lines) and {manifest_datei(ziel)}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--ziel", type=Path, default=HIER, help="where the .sql.gz and .json go (default: here)")
    bauen(parser.parse_args().ziel)
