"""Test "Bestand" (slim): every way in that worked in 0.1.0 still works, above all the address book programs.

nexfolk has no release yet; the draft allows a slim test then. The database comes from 0.1.0 itself
(``tests/bestand/bauen.py``, ``bestand-0.1.0.sql.gz``; accounts, devices and links in ``bestand-0.1.0.json``). Each test
loads it in place of the test database and starts the app like a container after an update. Then it signs in the way
each account could before (name, address, provider, an open session, the open invitation, the operator's reset link)
and, for every CardDAV device, walks what the phone has stored: root, principal, home, book, card.

⚠️ **Nothing here may be adapted to make a new version pass.** Only the strict ``xfail`` marks went when the account
module brought what they describe (and the mail fixture reads the outbox of the post module since); the tests pass as
written. The most important one: a renamed
account keeps every address book program without touching the phone (draft, rule 6: "nexfolk von Anfang an mit ID").
"""

from __future__ import annotations

import base64
import gzip
import json
import sqlite3
import sys
from pathlib import Path
from urllib.parse import urlencode, urlsplit

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

sys.path.insert(0, str(Path(__file__).resolve().parent / "nexoidc"))
sys.path.insert(0, str(Path(__file__).resolve().parent / "bestand"))

import oidc_fakes as fakes
from bauen import TAB, dump_datei, manifest_datei

from app import main as main_module
from app.config import get_settings
from app.db import SessionLocal, engine
from app.main import app
from app.models import Account
from app.security import SESSION_COOKIE, brake
from app.services import settings_service, totp
from app.vendor import nexoidc
from app.vendor.nexoidc import attempt, protocol

MANIFEST = json.loads(manifest_datei().read_text(encoding="utf-8"))
KONTEN = MANIFEST["konten"]
GERAETE = MANIFEST["geraete"]
ANBIETER = MANIFEST["anbieter"]
ADRESSE_DER_APP = MANIFEST["oeffentliche_adresse"]
MIT_PASSWORT = [k for k in KONTEN if k["passwort"]]
_ZAHL: dict[str, int] = {}
for _k in KONTEN:
    if _k["email"]:
        _ZAHL[_k["email"].lower()] = _ZAHL.get(_k["email"].lower(), 0) + 1
EINDEUTIGE_ADRESSE = [k for k in MIT_PASSWORT if k["email"] and _ZAHL[k["email"].lower()] == 1]
DOPPELTE_ADRESSE = [k for k in MIT_PASSWORT if k["email"] and _ZAHL[k["email"].lower()] > 1]

ZAEHLEN = ("accounts", "auth_sessions", "invites", "password_resets", "oidc_links", "devices", "address_books",
           "book_shares", "contacts")
PF = (
    '<d:propfind xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">'
    "<d:prop><d:current-user-principal/><card:addressbook-home-set/><d:displayname/><d:resourcetype/>"
    "<d:owner/><d:sync-token/><d:getetag/></d:prop></d:propfind>"
)
SYNC = (
    '<d:sync-collection xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav"><d:sync-token></d:sync-token>'
    "<d:sync-level>1</d:sync-level><d:prop><d:getetag/><card:address-data/></d:prop></d:sync-collection>"
)


def _schema(datei: Path) -> tuple[dict[str, set[str]], dict[str, int]]:
    verbindung = sqlite3.connect(str(datei))
    try:
        tabellen = [z[0] for z in verbindung.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")]
        spalten = {t: {z[1] for z in verbindung.execute(f'PRAGMA table_info("{t}")')} for t in tabellen}
        zahlen = {t: verbindung.execute(f'SELECT count(*) FROM "{t}"').fetchone()[0]  # noqa: S608
                  for t in ZAEHLEN if t in spalten}
    finally:
        verbindung.close()
    return spalten, zahlen


@pytest.fixture
def bestand(monkeypatch):
    # The real start every time: ``conftest.once_per_schema`` skips it when the schema number looks the same, and
    # every load of the same dump gives the same number.
    monkeypatch.setattr(main_module, "init_db", getattr(main_module.init_db, "__wrapped__", main_module.init_db))
    engine.dispose()
    ziel = get_settings().database_path
    for rest in ("", "-wal", "-shm"):
        Path(str(ziel) + rest).unlink(missing_ok=True)
    verbindung = sqlite3.connect(str(ziel))
    try:
        verbindung.executescript(gzip.decompress(dump_datei().read_bytes()).decode("utf-8"))
        verbindung.execute("UPDATE auth_sessions SET expires_at = datetime('now', '+30 days')")
        verbindung.execute("UPDATE invites SET expires_at = datetime('now', '+30 days')")
        verbindung.execute("UPDATE password_resets SET expires_at = datetime('now', '+30 days')")
        verbindung.commit()
    finally:
        verbindung.close()
    vorher = _schema(ziel)
    with TestClient(app, base_url=ADRESSE_DER_APP, headers=TAB):
        pass
    brake.forget()
    totp.forget()
    return vorher


@pytest.fixture
def anbieter():
    netz = fakes.Network()
    nexoidc.use_transport(netz.transport())
    protocol.clear_caches()
    attempt.forget_used_states()
    fake = netz.add(fakes.FakeProvider(ANBIETER["issuer"], client_id=ANBIETER["client_id"],
                                       client_secret=ANBIETER["client_geheimnis"]))
    yield fake
    nexoidc.use_transport(None)
    protocol.clear_caches()
    attempt.forget_used_states()


class Postfach:
    """The system mail of the test, as a list of ``{"an"}``: what went into the outbox (the shared post module sends it
    from there) and what went out at once ("Forgot your password?" since konten 0.3.10, never through the outbox)."""

    def __init__(self) -> None:
        self.start = self._last()
        self.sofort: list[dict] = []

    @staticmethod
    def _last() -> int:
        from sqlalchemy import func

        from app.models_accounts import MailOutbox

        with SessionLocal() as db:
            return int(db.scalar(select(func.max(MailOutbox.id))) or 0)

    def _mails(self) -> list[dict]:
        from app.models_accounts import MailOutbox

        with SessionLocal() as db:
            rows = db.scalars(select(MailOutbox).where(MailOutbox.id > self.start).order_by(MailOutbox.id))
            return self.sofort + [{"an": json.loads(row.letter)["to"]} for row in rows]

    def __iter__(self):
        return iter(self._mails())

    def __eq__(self, other: object) -> bool:
        return self._mails() == other


@pytest.fixture
def post(monkeypatch):
    """A mail server counts as set up; what is mailed is read from the outbox (the shared post module sends it from
    there). "Forgot your password?" does its work before the answer here (it runs after the answer otherwise)."""
    from app.routers import auth as auth_router
    from app.vendor.nexpost import send

    monkeypatch.setattr(auth_router, "FORGOT_AT_ONCE", True)
    with SessionLocal() as db:
        settings_service.save(db, {"smtp_host": "smtp.example.com", "smtp_from": "folk@example.com"})
    postfach = Postfach()
    monkeypatch.setattr(send, "deliver", lambda _settings, letter: postfach.sofort.append({"an": letter.to}))
    return postfach


def browser() -> TestClient:
    return TestClient(app, base_url=ADRESSE_DER_APP, follow_redirects=False, headers=TAB)


def ich(klient: TestClient) -> dict | None:
    antwort = klient.get("/api/auth/me")
    return antwort.json() if antwort.status_code == 200 else None


def anmelden(klient: TestClient, konto: dict, eingabe: str | None = None) -> None:
    antwort = klient.post("/api/auth/login", json={"name": eingabe or konto["name"], "password": konto["passwort"]})
    assert antwort.status_code == 200, (konto["name"], eingabe, antwort.text)
    assert ich(klient)["name"] == konto["name"]


def telefon(benutzer: str, passwort: str) -> TestClient:
    auth = base64.b64encode(f"{benutzer}:{passwort}".encode()).decode()
    return TestClient(app, base_url=ADRESSE_DER_APP, headers={"Authorization": "Basic " + auth})


def dav(klient: TestClient, methode: str, pfad: str, body: str = "", **kopf: str):
    return klient.request(methode, pfad, content=body.encode(), headers=kopf, follow_redirects=False)


def pfade(geraet: dict, user: str | None = None) -> dict[str, str]:
    """What the phone stored when it was set up: the paths are built from the name as it was then."""
    wer = user or (f"{geraet['konto']}+{geraet['slug']}" if geraet["slug"] else geraet["konto"])
    besitzer = geraet.get("geteilt_von")
    return {
        "principal": f"/dav/principals/{wer}/",
        "home": f"/dav/books/{wer}/",
        "buch": f"/dav/books/{wer}/{geraet['buch']}/",
        "besitzer": f"/dav/principals/{besitzer}/" if besitzer else "",
    }


def das_telefon_gleicht_ab(geraet: dict, benutzer: str | None = None, alte_pfade: dict[str, str] | None = None):
    klient = telefon(benutzer or geraet["benutzer"], geraet["passwort"])
    p = alte_pfade or pfade(geraet)
    wurzel = dav(klient, "PROPFIND", "/dav/", PF, Depth="0")
    assert wurzel.status_code == 207, (geraet["benutzer"], wurzel.status_code)
    if alte_pfade is None:
        assert p["principal"] in wurzel.text, (geraet["benutzer"], wurzel.text[:400])
    principal = dav(klient, "PROPFIND", p["principal"], PF, Depth="0")
    assert principal.status_code == 207 and p["home"] in principal.text, principal.text[:400]
    heim = dav(klient, "PROPFIND", p["home"], PF, Depth="1")
    assert heim.status_code == 207 and p["buch"] in heim.text, heim.text[:400]
    if p["besitzer"]:
        assert p["besitzer"] in heim.text
    karten = dav(klient, "REPORT", p["buch"], SYNC)
    assert karten.status_code == 207 and "BEGIN:VCARD" in karten.text
    return klient, karten


# --- Start and accounts --------------------------------------------------------------------------------------------------


def test_the_start_only_adds(bestand):
    spalten_vorher, zahlen_vorher = bestand
    spalten_nachher, zahlen_nachher = _schema(get_settings().database_path)
    for tabelle, spalten in spalten_vorher.items():
        assert spalten <= spalten_nachher.get(tabelle, set()), tabelle
    assert zahlen_nachher == zahlen_vorher


def test_every_account_is_there_as_it_was(bestand):
    with SessionLocal() as db:
        for konto in KONTEN:
            zeile = db.scalar(select(Account).where(Account.name == konto["name"]))
            assert zeile is not None and (zeile.email, zeile.role) == (konto["email"], konto["rolle"]), konto


@pytest.mark.parametrize("konto", MIT_PASSWORT, ids=lambda k: k["name"])
def test_name_and_password_still_sign_in(bestand, konto):
    anmelden(browser(), konto)
    anmelden(browser(), konto, konto["name"].upper())


@pytest.mark.parametrize("konto", EINDEUTIGE_ADRESSE, ids=lambda k: k["name"])
def test_a_unique_address_still_signs_in(bestand, konto):
    anmelden(browser(), konto, konto["email"].upper())


def test_a_wrong_password_stays_out(bestand):
    assert browser().post("/api/auth/login", json={"name": "jonas", "password": "not it at all"}).status_code == 401


def test_the_provider_still_signs_in_the_same_account(bestand, anbieter):
    robin = next(k for k in KONTEN if k.get("anbieter"))
    klient = browser()
    anbieter.person = dict(robin["anbieter"])
    weiter = klient.get(f"/api/oidc/{ANBIETER['kuerzel']}/start").headers["location"]
    pfad = urlsplit(fakes.query_of(weiter)["redirect_uri"]).path
    zurueck = klient.get(f"{pfad}?{urlencode(anbieter.authorize(weiter))}")
    assert zurueck.status_code in (302, 303) and "error=" not in zurueck.headers["location"]
    assert ich(klient)["name"] == "robin.sso"


def test_an_open_session_stays(bestand):
    erika = next(k for k in KONTEN if k["name"] == "erika-muster")
    klient = browser()
    klient.cookies.set(SESSION_COOKIE, erika["sitzung"])
    assert ich(klient)["name"] == "erika-muster"


def test_the_open_invitation_still_makes_an_account(bestand):
    klient = browser()
    antwort = klient.post(f"/api/invite/{MANIFEST['offene_einladung']['schluessel']}", json={
        "display_name": "Gast", "email": "", "password": "Bestand-gast-26", "password_confirm": "Bestand-gast-26"})
    assert antwort.status_code == 200, antwort.text
    assert ich(klient)["email"] == "gast@example.org"


def test_the_reset_link_of_the_operator_still_works(bestand):
    schluessel = MANIFEST["offener_ruecksetzlink"]["schluessel"]
    antwort = browser().post(f"/api/reset/{schluessel}", json={"password": "Bestand-neu-2026",
                                                               "password_confirm": "Bestand-neu-2026"})
    assert antwort.status_code in (200, 204), antwort.text
    anmelden(browser(), {"name": "erika-muster", "passwort": "Bestand-neu-2026"})


# --- CardDAV --------------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("geraet", GERAETE, ids=lambda g: f"{g['konto']}-{g['art']}")
def test_every_address_book_program_still_syncs(bestand, geraet):
    das_telefon_gleicht_ab(geraet)


@pytest.mark.parametrize("geraet", GERAETE, ids=lambda g: f"{g['konto']}-{g['art']}")
def test_the_user_in_capitals_still_counts(bestand, geraet):
    name, plus, buch = geraet["benutzer"].partition("+")
    das_telefon_gleicht_ab(geraet, name.upper() + plus + buch)


def test_the_card_from_the_phone_is_still_there(bestand):
    jonas = next(g for g in GERAETE if g["konto"] == "jonas" and g["art"] == "name")
    klient = telefon("jonas", jonas["passwort"])
    karte = klient.get(f"/dav/books/jonas/{jonas['buch']}/ida.vcf")
    assert karte.status_code == 200 and "Ida" in karte.text


def test_a_wrong_device_password_and_a_foreign_path_stay_out(bestand):
    jonas = next(g for g in GERAETE if g["konto"] == "jonas" and g["art"] == "name")
    assert dav(telefon("jonas", "bestand-geraet-falsch"), "PROPFIND", "/dav/", PF, Depth="0").status_code == 401
    erika = next(g for g in GERAETE if g["konto"] == "erika-muster")
    assert dav(telefon("jonas", erika["passwort"]), "PROPFIND", "/dav/", PF, Depth="0").status_code == 401
    assert dav(telefon("jonas", jonas["passwort"]), "PROPFIND", "/dav/books/erika-muster/", PF,
               Depth="1").status_code == 404


# --- What the module brought ------------------------------------------------------------------------------------------------
#
# These were strict xfail until the shared account module was wired in (rule 3, "Passwort vergessen", rule 6); since
# then they hold.


@pytest.mark.parametrize("konto", DOPPELTE_ADRESSE, ids=lambda k: k["name"])
def test_after_the_change_a_shared_address_signs_nobody_in(bestand, konto):
    """Rule 3: today the older of the two signs in with it (``by_email`` with ``limit(1)``)."""
    for andere in DOPPELTE_ADRESSE:
        antwort = browser().post("/api/auth/login", json={"name": konto["email"], "password": andere["passwort"]})
        assert antwort.status_code == 401


def test_a_shared_address_still_signs_in_by_name(bestand):
    for konto in DOPPELTE_ADRESSE:
        anmelden(browser(), konto)


def test_after_the_change_a_forgotten_password_goes_by_mail(bestand, post):
    antwort = browser().post("/api/auth/forgot", json={"name": "JONAS@example.net"})
    assert antwort.status_code in (200, 202), antwort.text
    assert [m["an"] for m in post] == ["jonas@example.net"]


def test_a_shared_address_never_gets_a_link_by_mail(bestand, post):
    for konto in DOPPELTE_ADRESSE:
        browser().post("/api/auth/forgot", json={"name": konto["email"]})
    assert post == []


@pytest.mark.parametrize("geraet", [g for g in GERAETE if g["konto"] == "jonas"], ids=lambda g: g["art"])
def test_after_the_change_a_renamed_account_keeps_its_address_book_programs(bestand, geraet):
    """Draft rule 6: the phone keeps the user and every path it stored; nothing to set up again."""
    jonas = next(k for k in KONTEN if k["name"] == "jonas")
    klient = browser()
    anmelden(klient, jonas)
    vorher = pfade(geraet)
    antwort = klient.put("/api/me/profile", json={"display_name": "Jonas Beispiel", "email": jonas["email"],
                                                   "name": "jonas-neu", "password": jonas["passwort"]})
    assert antwort.status_code == 200, antwort.text
    assert ich(klient)["name"] == "jonas-neu"
    _telefon, karten = das_telefon_gleicht_ab(geraet, geraet["benutzer"], alte_pfade=vorher)
    # "Familie" holds Ruth and Ida, "Arbeit" (the device with the address) Theo. Until the module came this line only
    # named the cards of "Familie" and was never reached (strict xfail); it names every book's cards since.
    assert any(name in karten.text for name in ("Ruth", "Ida", "Theo"))


def test_after_the_change_the_owner_of_a_shared_book_keeps_his_principal(bestand):
    """Erika's phone shows Jonas as the owner of "Familie"; after Jonas renames, it is the same principal."""
    jonas = next(k for k in KONTEN if k["name"] == "jonas")
    klient = browser()
    anmelden(klient, jonas)
    assert klient.put("/api/me/profile", json={"display_name": "Jonas Beispiel", "email": jonas["email"],
                                               "name": "jonas-neu", "password": jonas["passwort"]}).status_code == 200
    assert ich(klient)["name"] == "jonas-neu"
    das_telefon_gleicht_ab(next(g for g in GERAETE if g["konto"] == "erika-muster"))


def test_the_languages_of_0_1_0_stay_and_the_mails_speak_them(bestand, post, monkeypatch):
    """konten 1.2.0: nexfolk kept the browser's language at the account since 0.1.0 (``browser_language``); the module
    takes that very column. A language an account chose stays, a kept browser language stays and the mails of the
    account module speak it, and an account with neither gets the operator's language as before."""
    from app.services import mailer
    from app.vendor.nexpost import send

    # What 0.1.0 wrote at a sign-in from a French browser (the dump's sign-ins sent no header).
    with engine.begin() as verbindung:
        verbindung.exec_driver_sql("UPDATE accounts SET browser_language = 'fr' WHERE name = 'jonas'")
    # Another start, as after the next update: it leaves the column as it is.
    with TestClient(app, base_url=ADRESSE_DER_APP, headers=TAB):
        pass
    with SessionLocal() as db:
        sprachen = {row.name: (row.language, row.browser_language) for row in db.query(Account)}
        assert sprachen["betrieb"] == ("de", ""), "the language the operator chose at the setup of 0.1.0"
        assert sprachen["jonas"] == ("", "fr")
        assert sprachen["erika-muster"] == ("", "")
        ids = {row.name: row.id for row in db.query(Account)}
        assert mailer.mail_language(db, ids["jonas"]) == "fr"
        assert mailer.mail_language(db, ids["erika-muster"]) == "de", "nothing kept: the operator's, as before"
    briefe: list[str] = []
    monkeypatch.setattr(send, "deliver", lambda _settings, letter: briefe.append(letter.subject))
    brake.forget()
    antwort = browser().post("/api/auth/forgot", json={"name": "jonas"})
    assert antwort.status_code in (200, 202), antwort.text
    assert briefe == ["Nouveau mot de passe pour nexfolk"]
    with engine.begin() as verbindung:
        verbindung.exec_driver_sql("UPDATE accounts SET browser_language = '' WHERE name = 'jonas'")
    briefe.clear()
    brake.forget()
    antwort = browser().post("/api/auth/forgot", json={"name": "jonas"})
    assert antwort.status_code in (200, 202), antwort.text
    assert briefe == ["Neues Passwort für nexfolk"], "nothing kept: the operator's German, as before"
