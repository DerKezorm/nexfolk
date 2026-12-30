# Anbindung des Kontenmoduls (`nexkonten`) an nexfolk

Plan vom 24.11.2026 (ab `main` `96691f0`, Fassung 0.1.0, kein Release), **gebaut am 25.11.2026** (Abschnitt 0).
Maßgeblich sind der Entwurf in nexlore (`Development/nexapps/Baupläne/Entwurf Konten, Einrichtung und Anmeldung.md`:
„nexfolk von Anfang an nach diesem Entwurf“, Regel 6, Zeile „nextime/nexfolk: DAV“) und
`bauplaene/konten/SCHNITTSTELLE.md`. Die Abschnitte 1 bis 10 sind der Plan vom 24.11.2026 (gegen konten 0.1.0/0.2.x);
wo der Bau anders entschieden hat, steht es in Abschnitt 0.

Die Kontologik von nexfolk war **eine Abschrift von nexnotes 1.0.1** (`services/accounts.py`, `oidc_store.py`,
`routers/auth.py`, `invites.py`, `accounts.py`, `totp.py`, `security.py`, `db.py`, Frontend `AuthPages.tsx`,
`AccountTab.tsx`, `AccountsTab.tsx`; per `diff` geprüft, nur Namen und Texte anders). **Das Eigene ist CardDAV**: Der
Benutzername steckte im Anmeldenamen jedes Geräts, in jedem DAV-Pfad und im iPhone-Profil; ein Umbenennen hätte jedes
eingerichtete Gerät ausgesperrt.

## 0. Stand

### Zweiter Anbieter ohne Passwort (0.10.2)

Module oidc 1.4.0, konten 1.5.0, ui 1.8.1. `routers/oidc.py` nimmt `linking.start`, `linking.finish` und
`linking.overview`: Ob ein Passwort nötig ist, entscheidet das Konto (`_has_password`), nie die Anfrage; beide Schritte der
Rückkehr verlangen eine volle Sitzung (`_full_session`). Der Kasten unter „Sicherheit“ ist `MyProviders` des Moduls; die
Rückkehr landet auf `/settings?linked=` oder `?error=` und geht von dort nach „Sicherheit“ (`areas.ts`). Der Knopf zur
frischen Anmeldung (`lib/providers.ts` `signInAgain`) steht im Profil, in den Fenstern unter „Sicherheit“ und unter
Betreiber-Handlungen (`Outcome.tsx`); `start?fresh=1` bittet den Anbieter mit `prompt=login`, ohne `max_age=0`.

### Durchgang „Module“ (26.11.2026)

Zweig `einst-module`, Module aus `bauplaene-module` (Zweig `einst-module`, 21844cf, sicherung aus 2d2f228) je mit
`tools/sync.py copy`, `check` für alle elf Module ok. Maßgeblich: Bauplan Einstellungen (E53, E55, E61, E62, E63),
Entwurf MCP-Modul samt Entscheidungen 1 bis 13, Entwurf Update-Prüfung (U1 bis U21), Entwurf Apps verbinden (V1 bis
V17). Keine KI (nexfolk ist keine KI-App). Fragen und Modulfehler: `einst-fragen/nexfolk-module.md`.

| Modul | Fassung | was nexfolk dafür gebaut hat | alte Wege |
|---|---|---|---|
| sicherung | 1.0.3 | nichts Eigenes: `when` gibt schon „26.11.2026, 17:15“ (eine der drei Formen von E62); kein App-Test suchte „Sicherung vom …“ oder drückte „Jetzt sichern“ | unverändert |
| ui | 1.1.1 | `AboutPage showUpdates` (Karte „Aktualisierungen“ nur für Betreiber) | – |
| schluessel | 1.1.0 | Art `mcp` (`nf_mcp_`, `read`/`write`, auf Adressbücher begrenzbar, Schalter `mcp` = `mcp_enabled`), `programs=True`, `mcp_path`; Store über `api_tokens` (`kind` `api` und `mcp`, Adressbücher in `folder_ids`); Widerrufen räumt Rechte je Werkzeug und Verbrauchtes mit weg; Vorlage `nexschluessel.test.tsx` 1.1.0 | `nf_api_` unverändert, nur lesen |
| updates | 0.1.1 | `services/updates.py` = `configure` (Schalter `update_check`, nichts gespeichert = an, Repo `DerKezorm/nexfolk`, Projektseite wie bisher die Repo-Adresse, keine Glocke: U19, kein Blick im Hintergrund); `routers/about.py` = Router des Moduls mit nexfolks Zusammenfassungen (E53); Einrichtung mit `UpdateSetupRow` und `update_check` in `POST /api/setup` (optional, ohne Feld bleibt nichts gespeichert); Über-Seite mit `useUpdates`, Satz „was hinausgeht“ nennt die Quellen mitgelesener Adressbücher (U11) | `GET/POST/PUT /api/about…` gleiche Namen; Mitglied bekommt dieselbe Form leer mit `hidden` (U15, U21); `PUT /api/settings` `update_check` schreibt wie bisher |
| mcp | 1.1.0 neu | Werkzeuge nach Bauplan-Tabelle (`services/mcp.py`): lesen `list_address_books`, `search_contacts` (seit 0.8.1 mit `offset`, `total`, `photo`), `read_contact`, `contact_photo` (0.8.1), `upcoming_birthdays`, `list_labels`; ändern `create_contact`, `update_contact`, `set_labels`; riskant `trash_contact`, `merge_contacts`; Bereiche = Adressbücher, alles über `services/folk.py`; `McpStore` (eine Klasse für schluessel und mcp), Tabellen `models_mcp.py` (`mcp_clients`, `mcp_codes`, `mcp_spent`, `mcp_tool_rights`, `mcp_requests`) und Spalten `api_tokens.refreshed_at`, `extras`; Wände: aus 404, falscher Schlüssel 401 `token_invalid`; Vorsilben `nf_mcp_`, `nfr_`, `nfc_` (auch im Log geschwärzt); OAuth unter `/api/oauth`, Zustimmung `/oauth/authorize`, Rückfrage `/mcp/requests/<id>`; Karte „KI-Werkzeuge (MCP)“ mit „Rechte je Werkzeug“ und „Wartende Rückfragen“, Betreiber-Einstellungen unter „Schnittstellen“; MCP-Zugang ab Werk aus (Entscheidung 5, `mcp_enabled` jetzt `False`); E42: Sperren trennt Programme (`KontenStore.shut_out`), MCP-Schlüssel ruhen (E41); endgültiges Löschen räumt Schlüssel, Rechte, Verbrauchtes | nexfolk hatte kein MCP: keine alten Schlüssel oder Programme |
| verbinden | 0.3.0 | Gastgeberin (Partner nextime, nexmail, nexdiary, seit 0.3.0 nexnotes; Zwecke `birthdays.read`, `people.read`, `contacts.read`, `contacts.write`, seit 0.3.0 `cards.read`) und seit 0.1.13 Fragende für „In den anderen Apps“ (nextime `events.about`, nextasks `tasks.about`, nexmail `mails.about`, nexpaper `documents.about`; `services/elsewhere.py`, `GET /api/contacts/{id}/elsewhere`, Antworten 120 s je Konto, Kontakt und Partner gehalten, beim Trennen vergessen; geschickt werden nur Vor- und Nachname, sonst Firma oder Spitzname, bis zu zehn Mailadressen und Nummern); Profilkarte auf der Zustimmungsseite (`account_card`), Karte ohne Adressfeld, „Einrichten“ und „Von Hand verbinden“ nur für den Betreiber, Seiten `/connect/…` ohne eigenen Rahmen (0.1.8): `services/verbinden.py` (`VerbindenStore`, Tabellen `models_verbinden.py` nach der Vorlage, Vorsilben `nfv_`, `nfvr_`, `nfvo_`, versiegelt mit `encrypt_secret`), `routers/verbinden.py`, `routers/v1.py` (`/api/v1/address-books`, `/contacts`, `/contacts/{id}`, `/birthdays` für API-Schlüssel und Verbindungen; `/address-books/writable`, `POST/PATCH /contacts` nur für Verbindungen mit `contacts.write`); Karten der Partner unter Verbindungen (Platz 3), „Andere nex-Apps“ unter Server › Allgemein, Seiten `/connect/app`, `/connect/return`; Widerrufe, die warten, alle fünf Minuten erneut (`_sweep_forever`); endgültig gelöschtes Konto beendet seine Verbindungen | Geburtstags-Abo (geheime Adresse) und Gerätepasswörter (CardDAV) laufen unverändert, eigene Karten heißen jetzt `nextime-feed`, `nexmail-carddav` (Titel gleich); kein Weg und keine Tabelle geändert |

**Umwege mit TODO:** `tests/nexupdates_adapter.py` (`TODO updates 0.1.1`: Glocken-Fälle übersprungen, Frage 1);
`pages/settings/connectCards.tsx` (`TODO verbinden 0.1.1`: eigene Liste der `ConnectionCard`s mit 24 px, Frage 6);
`nexverbinden.test.tsx` mit dem Beispielpaar der Vorlage (`TODO verbinden 0.1.1`, Frage 7).

**Tests neu:** `test_mcp.py` (Bereiche, ganzes Konto nie mehr, Lese-Schlüssel ohne ändernde Werkzeuge, geteiltes
Buch nur lesen, Änderungen über die Dienste samt Telefon-Abgleich, Etiketten/Papierkorb/Zusammenführen, Geburtstage,
Log ohne Inhalte, E41/E42, MCP ab Werk aus), `test_verbinden.py` (API-Schlüssel liest alles und ändert nichts,
Verbindung nur ihre Zwecke und Bücher, Ändern über `contacts.write`, Abo und Gerätepasswort laufen neben und nach einer
Verbindung), `test_updates.py` (Mitglied leer mit `hidden`, Einrichtung mit und ohne Feld, Kennung `nex-update-check`),
Vertragstests `tests/nexupdates`, `tests/nexmcp`, `tests/nexverbinden`, vitest `nexupdates.test.tsx`,
`nexmcp.test.tsx`, `nexverbinden.test.tsx`, `pages/McpPages.test.tsx`, Fälle in `settingsNav.test.tsx` (Mitglied ohne
Karte „Aktualisierungen“, Satz der Karte, Betreiber-Einstellungen MCP, Karten der Verbindungen). Mutationsproben je
neuem Test rot (Rückgabecode): `showUpdates` fest an, `others` leer, `at_setup` entfernt, Bereichsfilter der Werkzeuge
entfernt, E42 entfernt, MCP ab Werk an, Betreiber-Einstellungen aus „Schnittstellen“ entfernt.

**Bestand:** nexfolk hat keinen Block `AFTER_THE_CHANGE`; `tests/test_bestand.py` und `tests/bestand/` unverändert
(Diff leer), grün auf der Datenbank von 0.1.0. `test_openapi_names.py` grün: alle Namen von vorher bleiben, nur neue
Wege kamen dazu.

#### Runde 2 (26.11.2026, AUFTRAG-RUNDE2, V18 bis V23, MCP 14)

- **sicherung 1.0.4** (de70ac2, E64) kopiert, `check` ok, neuer Vertragstest grün; nichts in der App nachzuziehen.
- **Teil A, nexfolk als Gastgeberin (V18, V1 8a):** CardDAV (`/dav/`) öffnet sich auch mit dem Token einer Verbindung
  (`Authorization: Bearer nfv_…`, `routers/dav.py` `_connection`): `contacts.read` liest die gegebenen Bücher,
  `contacts.write` darf sie ändern, sonst lesen alle; ohne `contacts.read` 403, ein falscher Token zählt wie ein
  falsches Passwort. Das Geburtstags-Abo kommt mit `birthdays.read` unter `GET /api/v1/birthdays.ics` (nur die
  gegebenen Bücher, `birthdays.ics(books_reached=…)`). Gerätepasswort und geheime Abo-Adresse bleiben unverändert; die
  Tests vergleichen beide Wege (gleiche Bücher, gleiche Termine).
- **V20/V23:** nexfolks eigene Teile stehen in der Karte des Partners: Geburtstags-Abo in „nextime“, Gerätepasswort in
  „nexmail“ (`NextimeFeedPart`, `NexmailCarddavPart` in `folk/settings.tsx`); offen, solange verbunden (`children`),
  vorher unter „Von Hand verbinden“ (`manual`; `TODO verbinden 0.1.1`: `ConnectionCard` zeigt `children` nur verbunden).
  Keine zweite Karte gleichen Namens; die Karte „kommt später“ nennt nur noch nextasks und nexpaper. Alle drei Partner
  bekommen eine Karte, weil nexfolk ihre Zwecke wirklich gewährt.
- **V22:** „Andere nex-Apps“ steht nach „Schnittstellen“, vor „Sprachen“ (so gebaut).
- **MCP 14:** eine Rückfrage meldet sich per Mail über `post` (`services/mcp.notify`, Art `mcp-request`, Schlüssel
  `mcp-request:<id>`, Sprache des Kontos, Zeile des Werkzeugs und Link auf `/mcp/requests/<id>`, nie die Argumente).
- **Teil B (V19):** nextime (`contacts.read`, Teilnehmer) und nexdiary (`contacts.read`, Personen im Eintrag) finden
  Leute über `GET /api/v1/contacts?q=` (Name oder Mailadresse, nur die gegebenen Bücher); Ändern und Geburtstage ohne
  den Zweck 403 `purpose_missing`.
- **Offen:** Logos der Partner (verbinden 0.1.2, V21), Satz der Einrichtung ohne Glocke (updates 0.1.2).
- **Tests neu:** `test_verbinden.py` (CardDAV per Verbindung wie per Gerätepasswort, Abo per Verbindung wie per
  Adresse, Teilnehmer/Personen je Partner), `test_mcp.py` (Mail bei wartender Rückfrage), `settingsNav.test.tsx` (Karte
  „nextime“ verbunden mit offenem Abo, keine zweite). Mutationsproben rot: Lese-Herabstufung in CardDAV entfernt,
  Bücherfilter des Abos entfernt, `notify` nicht verdrahtet, `require` entfernt, `children` entfernt.

#### Runde 3 (26.11.2026): verbinden 0.1.2 und V29

- **verbinden 0.1.2** (c852886) kopiert, `check` ok: `AppConfig.in_use = ("nextime", "nexmail", "nexdiary")` (V20),
  Zeichen der Partner aus dem Modul (V21), `ConnectionsArea` des Moduls mit nexfolks Teilen als `extra`, offen in jedem
  Zustand (V23). Die Umwege `TODO verbinden 0.1.1` sind weg: eigene Kartenliste, doppelter Teil unter „Von Hand
  verbinden“, Beispielpaar der vitest-Vorlage (jetzt nexfolk/nexmail, Kopfzeile 0.1.2). Adapter neu `account_id`.
- **V29:** `GET /api/v1/people?q=&limit=` gibt nur Kennung, Name und Mailadressen (Teilnehmer für nextime, Personen für
  nexdiary), nur aus den gegebenen Büchern, auch für API-Schlüssel. Zweck vorläufig `people.read` oder `contacts.read`
  (`TODO verbinden 0.1.3`: die Kennung des Zwecks kommt mit dem Katalog); `contacts.read` bleibt für nexmail. Test je
  Partner, Mutationsprobe (Bücherfilter entfernt) rot.

#### Runde 4 und Nachzug 9bc9f73 (26.11.2026)

- **Galerie-Fund „Was es tun will“:** die Zeile einer Rückfrage steht in der Sprache des Kontos (DE/EN) mit den Namen
  von Kontakt und Adressbuch statt ihrer Kennungen (`services/mcp._describe`, auch für `set_labels`).
- **updates 0.1.2:** Adapter `has_bell = False`; die Glocken-Fälle laufen jetzt als Fälle ohne Glocke (keine
  übersprungenen mehr, kein eigenes `look()`); Einrichtung mit `UpdateSetupRow bell={false}` (Satz ohne Glocke);
  vitest-Vorlage 0.1.2. `TODO updates 0.1.1` aufgelöst.
- **mcp 1.1.1:** Rücksprungadressen und Prüfsumme bei `approve` (MCP 24) kommen aus dem Modul; `describe(arguments,
  caller)` ersetzt den Umweg über eine `ContextVar`; der Router ruft `services.mcp.notify` über eine kleine Hülle,
  damit der Vertrag mithört; Adapter neu `notified()`, `change_arguments()`.
- **verbinden 0.1.3:** `people.read` im Katalog (nextime, nexdiary); `GET /api/v1/people` nimmt ihn, und weiter
  `contacts.read` für Verbindungen von vorher; `TODO verbinden 0.1.3` aufgelöst. Adapter `probe("people.read")`,
  `people()`, `areas_seen` für Personen über ihr Adressbuch.
- **verbinden 0.3.0 (V64, 02.12.2026):** schlanker Zweck `cards.read` für nexnotes („Einfügen › Kontakt“, NOTES-30),
  `nexnotes` in `in_use`. Wege `GET /api/v1/cards?q=&limit=` (Suche in Name, Firma, Spitzname, Mail, Nummer),
  `GET /api/v1/cards?id=…` (bis 50, in der gefragten Reihenfolge, Fehlendes fällt weg) und `GET /api/v1/cards/{id}/photo`
  (256 px quadratisches JPEG neu gezeichnet, als JSON mit Base64 und `tag`), nur `cards.read`, nur die gegebenen
  Bücher, nie aus dem Papierkorb; eine Karte nennt nur `id`, `name`, `company`, `phones`, `emails`, `photo` (Etag des
  Kontakts oder `null`), `open` (`/?k=<id>`). Auch API-Schlüssel lesen sie. Adapter `probe("cards.read")`, `cards()`,
  `areas_seen` wie bei Personen. Tests `test_cards_give_a_note_only_what_a_business_card_holds`,
  `test_the_photo_of_a_card_is_a_small_square_jpeg`.
- Im Code steht kein `TODO` eines Moduls mehr; die Erwähnungen oben sind die Geschichte der Umwege.

#### Nachzug 80a3dd0 (27.11.2026)

- **schluessel 1.1.1** (`b1ce09f`): Knöpfe einer Zeile nebeneinander, Ablauf und „Zuletzt benutzt“ in „KI-Werkzeuge
  (MCP)“ unter dem Namen, „Gespeichert.“ in „Schnittstellen“; nexfolks eigene `areasAll`/`areasSome` („Alle
  Adressbücher, auch spätere“) gestrichen, das Modul sagt es mit `words.areas` (M-5). Vorlage `nexschluessel.test.tsx`
  1.1.1.
- **mcp 1.1.2** (`6ad4169`): Ablehnen links (secondary, X), Erlauben rechts (MCP 20), Rechte je Werkzeug sofort
  gespeichert mit „Schließen“ (MCP 21), „Ja, wirklich erlauben“ (MCP 22; nexfolk hat kein gefährliches Werkzeug),
  geprüfte Felder der Zustimmung, `initialize` mit fremder Fassung (MCP 31). nexfolk bleibt bei 404 `programs_off`
  (`oauth_off_*` nur für nexnotes, nexlore), `foreign_call`, `key_defaults`, `sender` unverändert. Vorlage
  `nexmcp.test.tsx` 1.1.2. Die Seitentests (`McpPages.test.tsx`) prüfen jetzt die Reihenfolge der Knöpfe auf der
  Zustimmung, der Rückfrage und `/connect/app` und den einen Wortlaut der Bereichswahl mit „Adressbücher“.
- **verbinden 0.1.4** (`0c8b45f`): `VerbindenStore.set_local_allowed` schreibt `connections_local_network`, dieselbe
  Einstellung wie `PUT /api/settings` (ein Wert, Test); `router(on_disconnected=…)` über die Hülle
  `services/verbinden.disconnected` (nexfolk hält keine eigenen Zeilen einer Verbindung, der Haken ist leer, der Vertrag
  hört ihn, Adapter `disconnected()`). Vorlage `nexverbinden.test.tsx` 0.1.4. Bereichsfrage aus den Zwecken kommt aus
  dem Modul; nexfolk hatte dafür keine eigenen Wörter.
- Mutationsproben rot (Rückgabecode): `areaWord` der Zustimmungsseite entfernt (vitest), `set_local_allowed` ohne
  Wirkung (Vertrag und App-Test), `on_disconnected` nicht verdrahtet (Vertrag).
- Kein `TODO` eines Moduls im Code. Modulfehler 13 (englischer Wortlaut „All Address books, including later
  ones“, `einst-fragen/nexfolk-module.md`), gelöst mit 7fb9279.

#### Nachzug 7fb9279 (27.11.2026)

- **ui 1.1.2** (`8c00bad`): `formatDay`, `formatMoment`, `formatTime`, `inSentence` (E65, M-19).
- **Datumsform in den Einstellungen** (`bce2e04`): nexfolk formatiert selbst nur noch über die Helfer. `lib/format.ts`
  `day` = `formatDay`, `dayTime` = `formatMoment` (Konten, Sitzungen, Passkeys, Passwort geändert, Einladungen);
  `when` an Schlüsselkarten, Verbindungen, Sicherung, Mail, Über, Rückfrage-Seite = `formatMoment`; Log =
  `formatMoment` mit Sekunden, Ende einer tiefen Stufe = `formatTime`; Geräte („zuletzt abgeglichen“) und Stand
  mitgelesener Adressbücher = `formatMoment(…, 'de')` (diese Seiten sind nur deutsch). `lib/time.ts` ist weg. Neu
  `lib/format.test.ts`, Fall in `McpPages.test.tsx`; beide rot gegen die alte Form.
- **schluessel 1.1.2** (`2a3ca8a`), **mcp 1.1.3** (`7b9982c`), **verbinden 0.1.5** (`c65d496`), **sicherung 1.0.5**
  (`3e9fcd1`): die Helfer in den Modulen, Vorlagen neu. Modulfehler 13 damit gelöst; der Test der Zustimmungsseite
  prüft „All address books, including later ones“ jetzt genau.

#### Nachzug B9 bis B20 (27.11.2026, verbinden 0.2.0)

- **ui 1.3.0** (`NexMark`, `NexWordmark`, `Card`/`Collapsible` mit `mark`): nur kopiert; nexfolk prüft keine
  Kartenköpfe der Module selbst. Die eigene Karte `nex-apps-later` trägt `mark={<NexMark />}` statt `Plug` (B20);
  Test in `settingsNav.test.tsx`, rot gegen den Stand davor.
- **verbinden 0.2.0** (`f3ea58f`): `VerbindenStore.forget_legacy` ist leer (nexfolk hat keine alte Verbindung über
  einen von Hand eingetragenen Schlüssel, `legacy()` bleibt `[]`). Neue Einstellung `nex_suggestions`
  (`SETTINGS["suggestions"]`, Vorgabe `None`): Adressen, die eine verbundene App weitergibt, als Vorschläge für den
  Betreiber. `ConnectConsentPage` gibt `app="nexfolk"` mit. Vorlage `nexverbinden.test.tsx` 0.2.0 übernommen
  (`PARTNER` nexmail, Zwecke wie bisher). Einen eigenen Wächter für offene Routen hat nexfolk nicht.
- **geraete**: nexfolk hat das Modul nicht (keine iPhone-App), nichts nachzuziehen.

#### Nachzug E67 (27.11.2026, Server › Verbindungen)

- **ui 1.2.1** (`741e4c7`, mit 1.1.4 und 1.2.0): eigener Bereich Server › Verbindungen (`server-connections`,
  `/settings/server-connections`, Symbol `Plug`) direkt nach Allgemein, Karten „Andere nex-Apps“ (`nex-apps`), dann
  „Schnittstellen“ (`interfaces`, samt MCP-Einstellungen). Allgemein hat nur noch „Sprachen“ (`GENERAL_PARTS` =
  `['languages']`, Untertitel „Eigene Sprachen.“). `/settings/general#nex-apps` und `#interfaces` leiten zum neuen
  Bereich (`resolveArea` mit Hash). Rahmen in `AppShell.tsx` jetzt `relative` (ui 1.1.4, B7). Test „E67“ in
  `settingsNav.test.tsx`, rot gegen den Stand davor.
- **verbinden 0.1.18**, **schluessel 1.1.3**, **mcp 1.1.5** (`5d266fe`): Ortsangaben „Server › Verbindungen › …“,
  `OPERATOR_PAGE` am neuen Ort, Link in die Partner-App über die alte Adresse; Vorlagen neu. **konten 1.1.4**:
  Abmelde-Satz ohne Kalender-Programme (1.1.3: Beispieladressen der Tests).

#### Nachzug 84d152a (27.11.2026, letzte Runde vor „fest“)

- **ui 1.1.3** (`93f86f4`): Server › Allgemein gibt `parts` = `GENERAL_PARTS` (`interfaces`, `nexApps`, `languages`,
  `pages/settings/areas.ts`), der Untertitel nennt nur diese Karten („Schnittstellen, andere nex-Apps und eigene
  Sprachen.“); Test in `settingsNav.test.tsx`, rot ohne `parts`. Kopf der `Collapsible` bricht als Ganzes um (V-15).
- **verbinden 0.1.6** (`573bda2`, V-15) und **mcp 1.1.4** (`4c949ec`, M-20): nur Oberfläche, Vorlagen neu.

#### Nachzug 6032050 (27.11.2026)

- **verbinden 0.1.7** (V41): kopiert, `check` ok. Die Karte fragt jetzt auch bei schreibenden Zwecken nach den
  Bereichen; nexmail (`contacts.read`, `contacts.write`) bekam die Wahl schon über `contacts.read`, sonst ändert sich
  in nexfolk nichts. `POST`/`PATCH /api/v1/contacts` beachteten `caller.areas` schon (Test
  `test_a_connection_that_may_change_adds_and_changes_in_its_books`). Adapter `write_into` für `contacts.write`
  ergänzt; der Vertrag läuft mit nextime als Partner, ruft ihn also nicht.

#### Nachzug konten 1.2.0 und post 1.2.0 (29.11.2026, Sprache der Konto-Mails)

- **Store:** `Account.browser_language` aus nexfolks eigener Spalte (seit 0.1.0, Werte bleiben, keine Wanderung),
  `add_account` schreibt sie, `set_browser_language`, `first_operator()` (kleinste id, weder gesperrt noch gelöscht).
- **Anmeldung:** `auth.sign_in` (Passwort, Codeschritt, Passkey, Anbieter, nach Einrichtung und Einladung) ruft
  `profiles.note_browser_language`; `setup(browser=)`, `accept_invite(language="", browser=)`.
- **Mailsprache:** `mailer.mail_language(db, id)` = `language_for(*mail_languages(store, account))` für alle Mails
  des Moduls (`kontenpost`) und `PostStore.recipient`; Einladung `mailer.invite_language` (eigene Sprache der
  einladenden Person, ihre Seite, ihr Browser, Betreiber). nexfolks eigene Wörter (Geburtstage, Etiketten,
  KI-Anfragen, Mitteilungen) nehmen dieselbe Kette, aber nur Deutsch und Englisch (`mailer.language_for`,
  `OWN_LANGUAGES`): eine Sprache ohne eigene Wörter fällt zur nächsten durch.
- **Profil:** Feld Sprache über `languageField`, Wörter des Moduls; `me.looks.*` entfernt.

### Durchgang „Einstellungen“ (25./26.11.2026)

Nach dem Bauplan in nexlore `Development/nexapps/Baupläne/Bauplan Einstellungen.md` (E1 bis E29), Zweig
`einst-desktop`. Aus `bauplaene-stand` (Zweig `konten`) je mit `tools/sync.py copy`, `check` grün: **`ui` 1.1.0,
`konten` 1.1.0, `oidc` 1.2.0, `post` 1.1.0, `log` 1.0.0, `schluessel` 1.0.0**; **`sicherung` 1.0.1** aus
`bauplaene-einst` (`b874a2c`). App-Fassung unverändert 0.1.0.

| Bereich | woher jetzt | was gewandert ist (alt → neu) |
|---|---|---|
| Gerüst | `SettingsLayout`, `SettingsNav`, `SettingsPage` (ui) in `pages/SettingsPage.tsx`; Titel und Zeilen der gemeinsamen Bereiche aus `areaText`, eigene aus `settings.areas.<slug>` | eigene `SettingsNav`/`SettingsJump` und `pages/settings/ui.tsx` weg; Reihenfolge Mein Konto: Profil, Sicherheit, Darstellung, Adressbücher und Konten, Freigaben, Auf iPhone und Co, Mitnehmen und umziehen, Benachrichtigungen, Verbindungen; Server: Allgemein, Anmeldung, Mail, Speicher und Sicherung, Google einrichten, Konten, Log; Über nexfolk abgesetzt. Alte Pfade: `/settings/account`, `/settings/server`, **`/settings/reminders` → `/settings/notifications`**, `/about` |
| Profil | `PAGES.profile` (konten) in `AccountTab.tsx`, dazu `UnconfirmedEmailBox` (wo `showUnconfirmed`) und `SignOutCard` mit „Kontakten“ | eigene Abmelden-Karte → Modulkarte (Rückfrage bei wartenden Änderungen bleibt, `waitingChanges`) |
| Sicherheit | `PAGES.security` (konten) | unverändert |
| Darstellung | `AppearanceArea.tsx`: nur `AppearanceCard` (konten) | Karte „Aussehen“ mit Hell/Dunkel/System **am Konto** (`accounts.theme`, `PUT /api/me/theme`); beim ersten Laden übernimmt der Server einmal den Wert des Browsers (`POST /api/me/theme/adopt`, `lib/theme.takeAccountTheme`); Untertitel aus dem Bausatz ohne „wie Namen erscheinen“ |
| Adressbücher, Freigaben, Auf iPhone und Co, Mitnehmen | `folk/settings.tsx`, `folk/geraete.tsx`: nur `Card`, `Row`, `Button` (Art, Größe, Symbol), `CheckboxRow`, `SelectField`, `CopyRow`, `Notice` | Inhalte gleich; HTTPS-Hinweis als `Notice` in der Karte „Geräte“; die Fenster, die aus den Einstellungen aufgehen (Gerät hinzufügen, Adressbuch hinzufügen und anlegen, Teilen, Quelle verbinden, vCard laden, Neue holen, Zurück nach …), aus dem Bausatz (`folk/fenster.tsx`: `Dialog`, `Field`, `SelectField`, `CheckboxRow`, `Segment`, `Button`, `Notice`), auch wenn die Seitenleiste sie öffnet (E31). Eigen bleiben die Farbwahl des Adressbuchs und die kleinen Auswahllisten in Zeilen (Recht je Person, Ziel je neuem Kontakt) in den Farben des Bausatzes. Fenster, die nur aus der Kontaktliste aufgehen (Etiketten, Verschieben, Drucken, Rückfragen), behalten ihr Aussehen |
| Benachrichtigungen | `NotificationsArea` (`folk/settings.tsx`): `NotifyWays` mit dem Weg Mail, dann „Geburtstage“ (mit „Per Mail“ und dem Satz zum Kalender-Abo; die Karte „Wie“ fällt weg, E31) | Bereich „Erinnerungen“ umbenannt (E1); Geburtstagsmail über `app_letters` (Rahmen und Logo des Moduls, Sprache des Kontos, Schlüssel `birthdays:<konto>:<tag>`, Fuß „unter Einstellungen, Benachrichtigungen“); `reminders_sent` bleibt |
| Verbindungen | `ConnectionsTab.tsx`: `CONNECTION_SECTIONS` (nextime-Abo, nexmail-Gerätepasswort, die Runde, die kommt), dann `ApiKeysCard` (schluessel) | keine iPhone-App (keine Karte „Geräte“), nicht installierbar, kein MCP: keine Karten „Auf diesem Gerät installieren“, „KI-Werkzeuge (MCP)“ (E27, E28); Platzhalter „Verbindungen leer“ weg |
| Allgemein | `InterfacesCard` (schluessel), `LanguagesCard` (`GeneralCards.tsx`: `Chip`, `Field action`) | „Grenzen“, „Funktionen für alle Konten“, Proxy-Hinweis fallen weg (E31 bestätigt; Proxy jetzt in „Bereit fürs Internet?“); Werte bleiben in `/api/settings` |
| Anmeldung | `SignInArea.tsx`: `SignInPage` (konten) mit `SignInProviders` (oidc 1.2.0); Wege `GET/PUT /api/server/sign-in`, `GET /api/server/sign-in/readiness` (`routers/server_signin.py`) | eigene `SignInCards.tsx` weg; `PUT /api/settings` mit `password_login`/`two_factor_required`/`passkeys_allowed` geht durch dieselben Regeln (`current_password` beim Abschalten des Faktors) |
| Mail | `MailArea.tsx`: `MailCard` (post) über `/api/server/mail` (`routers/server_mail.py`), Satz nennt alle Mails nexfolks | alte Karte weg; `/api/settings` (`smtp_*`) und `/api/settings/mail-test` bleiben (Testmail des Moduls, alte Kennungen `mail_off`/`mail_failed`) |
| Speicher und Sicherung | `StorageArea.tsx` (sicherung) über `/api/server/storage`; Haken `services/backup_hooks.py` (Format unverändert: `nexfolk-backup.json`, `database/nexfolk.db`, `attachments/`, `secret.key`; Kontakte unter `notes`, `books`) | eigene `BackupsCard` weg; neu Uhrzeit (`backup_time`, 03:00) und „Jeden Monat“; alte Wege `/api/backups/*` mit `x-nexfolk-password` (`legacy_router`, alte Formen); `archives.tidy_at_start()` nach `configure` |
| Google einrichten | `GoogleArea` (`folk/settings.tsx`) aus dem Bausatz | weiter Attrappe (kein Server) |
| Konten | `AccountsTab.tsx` mit `capsOf('nexfolk', …)`, `WhatYouSeeCard` (Satz für Kontakte), `AllKeysCard` (schluessel) | eigene Karte „Was du siehst“ → Modulkarte; Kontofunktionen über `manage` (Routen gleich) |
| Log | `LogCard` (log) über `/api/logs`; `services/logs.py` = `configure` + `from app.vendor.nexlog import *` | Format, Datei, `log_mode`/`log_mode_until` unverändert; geschwärzt jetzt auch `nf_api_`, `nf_mcp_`, `nf_deck_`, `nfd_`, `/birthdays/<token>`, `/device-setup/<code>` |
| Über | `AboutPage` (ui) in `AboutArea.tsx`, Logo `/logo.svg` | eigene Seite → Karten `about`, `about-updates`, `about-built-with`; kein `whatsNew` (bis 0.1.0 nur Entwurf, E31) |

**Server:**

- `konten` 1.1.0: `KontenStore` mit `ManageStore`, `ThemeStore`, `SignInStore` (`active_operators`, `set_operator`,
  `set_blocked`, `set_deleted`, `shut_out` = Gerätezeichen neu und API-Schlüssel weg, `purge_account` mit reserviertem
  Namen, `set_theme`, `sign_in_settings`); `Account` mit `blocked_at`, `deleted_at`, `theme`. Keine Speichergrenze,
  keine Rechte (`config.FEATURES`). Neue Spalte **`accounts.theme`** (leer); beim Start, der sie anlegt, gelten alle
  zählenden Adressen als bewiesen (E23, `konten_wanderung.run(added=…)`). Neue Wege `PUT /api/me/theme`,
  `POST /api/me/theme/adopt`, `POST /api/me/email/prove`; `/api/auth/me` sagt `theme`, `mail_server`.
- `post` 1.1.0: `mail_outbox.key` (eindeutig, nur ergänzend), Brief als `letter_data` (alte Zeilen von 1.0.0 lesen
  weiter, Test), `waiting`, `on_commit`, `recipient`; `outbox_runner` = `run_due` (aus, solange `disable_background`).
  Einladung, „Passwort vergessen?“ über `outbox.deliver_now`; `services/mailer.py` hält nur noch die Sprache der Mail
  (kein Versand mehr).
- `schluessel` 1.0.0: `services/schluessel_store.py` über `api_tokens` (`kind = 'api'`), Art `api` mit Vorsilbe
  `nf_api_`, nur `read`, keine Bereiche, Schalter `api` (`api_enabled`, an); Wege `/api/connections/…` (nur Browser,
  in `DEVICE_REFUSED_PREFIXES`), `GET /api/v1/me` über `nexschluessel.authenticate`; Bücher und Kontakte kommen mit
  Etappe E6, MCP bleibt offen für den Besitzer der Apps (E31). Schlüssel ruhen, solange
  der zweite Faktor fehlt (`totp.factor_missing`).
- ruff: die Ordner der Module (`vendor/nex*`, `tests/nex*`) sind ausgenommen, sie werden im Modul geprüft.

**Umwege:** keiner mehr. Die Platzhalter der Texttests (`frontend/src/nexkonten.test.ts`, `nexpost.test.ts`, die
nicht neu kopiert werden) kommen aus den Zeilen `const values`/`const fill` der Vorlagen in `bauplaene-einst`
(`5caffab`, konten und post 1.1.0 neu kopiert, `check` grün). Die Umwege für sicherung 1.0.0 (`zlib.error`, leere
Archive) sind mit 1.0.1 weg.

**Tests neu:** `pages/settings/settingsNav.test.tsx` (Umleitung `reminders` → `notifications` mit Mutationsprobe,
Reihenfolge der Navigation, Karten je Bereich), `tests/test_settings_pass.py` (Theme, Prüflink, Anmeldung mit den
Regeln des Moduls auf neuem und altem Weg, „Bereit fürs Internet?“, Mail), der Haken „Per Mail“ in „Geburtstage“
(Mutationsprobe), `tests/test_birthdays.py` (Brief des Moduls
einmal am Tag mit Mutationsprobe, alte Outbox-Zeile geht raus), Adapter `nexlog_adapter.py` (Mutationsprobe auf
`device-setup`), `nexsicherung_adapter.py`, `nexschluessel_adapter.py`, Ergänzungen in `nexkonten_adapter.py`
(`age_deletion`, `provider_active`, `readiness`) und `nexpost_adapter.py` (`account`, `client`). Einen Block
`AFTER_THE_CHANGE` hat nexfolk nicht (kein Bestandstest dieser Form).

**Läufe** (`einst-werkzeug/reihe.sh nexfolk`): Ausgang (`basis`) pytest 713 grün, 3 übersprungen, vitest 61 in 8
Dateien. Endlauf (`ende`, 26.11.2026): ruff sauber, pytest 815 grün, 4 übersprungen (neu: der Bereichstest der
Schlüssel, nexfolk hat keine Bereiche), lint und `tsc -b` sauber, vitest 166 grün in 16 Dateien, build sauber (nach E31 und den Vorlagen aus `5caffab`).
Playwright: nexfolk hat keine Reihe.

#### Nachgezogen auf `bauplaene-stand` 7685875 (E32 bis E38, 26.11.2026)

Alle sieben Module neu kopiert (Fassungen gleich, sicherung 1.0.1 jetzt aus `bauplaene-stand`), `check` grün. Die
Vorlagen in `frontend/src/nex*.test.ts(x)` dreiseitig nachgezogen (Basis die Vorlage beim ersten Kopieren, Ziel
7685875), erste Zeile `// Vorlage <Paket> <Fassung>` wörtlich, die Werte nexfolks bleiben.

- **Wort der App in zwei Formen:** `settings.things` „Kontakte“/„contacts“, `settings.thingsDative` „Kontakten“; an
  `SettingsNav`, `SettingsPage`, `areaText`, `LogCard`, `ApiKeysCard` beide, an `SignOutCard` und `StorageArea` die
  Grundform („Deine Kontakte bleiben, wie sie sind.“; vorher stand dort der Dativ).
- **Gesperrt und gelöscht (E38):** `KontenStore.on_shut_out`/`on_back`. nexfolk hat keine Pushes; was ein Konto von
  selbst erreicht, sind die Geburtstagsmail und der Abgleich mitgelesener Bücher. Beide nehmen nur Konten, die sich
  anmelden können (`birthdays.reached`, `readalong.links_due`); die Verbindungen bleiben, `on_back` stößt den Abgleich
  des Kontos sofort an. Vertragsadapter `push_ready` = beide nehmen das Konto. Google gleicht nexfolk noch nicht ab
  (Attrappe), CardDAV-Quellen sind die mitgelesenen Bücher.
- **E33/E34/E36/E37, soweit nexfolk dasselbe hat:** Freigaben an gelöschte Konten bleiben 30 Tage, sind aber
  unsichtbar (`folk._shares`), nicht zuweisbar wie bisher; ruhende Schlüssel nach der Regel des Moduls
  (`KontenStore.second_factor` = `required`); jedes Feld für das eigene Passwort heißt „Passwort“
  (`account.password`), „Passwort ändern“ mit `FIELDS` des Moduls; offene Passwort-Links verfallen beim Löschen
  (Modul). Alte Schlüsselwege, Browser-Mitteilungen und `unsubscribe_page`: hat nexfolk nicht.
- **sicherung:** `when` (die Zeit des Lesenden) an `StorageArea`; Fehlertext `restore_options_invalid`.
- **ui:** das Fenster mit dem Gerätepasswort (einmal gezeigt) geht nicht durch Escape oder Klick daneben zu
  (`dismissable={false}`).
- **Umwege:** keiner. Mit `b0d3618` (sicherung neu gezogen) fielen der Ausschluss von `sicherung.test.tsx` aus dem
  Typcheck und die ESLint-Ausnahme für `src/vendor/**` wieder weg; ESLint lässt wie vorher nur `src/vendor/nexoidc` aus.
- **Tests neu:** Konto draußen ohne Geburtstagsmail und Abgleich, mit Mutationsprobe; Freigabe an ein gelöschtes
  Konto unsichtbar und zurück, mit Mutationsprobe.
- **Lauf** `reihe.sh nexfolk ende`: ruff sauber, pytest 820 grün, 4 übersprungen (keiner aus Gründen eines Moduls),
  lint und `tsc -b` sauber, vitest 186 grün in 16 Dateien, build sauber.

#### E41: API-Schlüssel ruhen beim Sperren und Löschen (26.11.2026)

`KontenStore.shut_out` löscht nur noch die Tokens gekoppelter Geräte (`kind = 'device'`, wie bisher); die
API-Schlüssel des Kontos und was es sonst für Programme angelegt hat, bleiben und ruhen: `authenticate` lehnt sie ab,
solange das Konto draußen ist (`Holder.out`). Entsperren oder Zurückholen in den 30 Tagen macht sie wieder gültig;
erst `purge_account` entfernt sie (ausdrücklich und über den Fremdschlüssel). Die DAV-Gerätepasswörter bleiben und
ruhen wie bisher. Test `test_api_keys_rest_while_the_account_is_out_and_go_only_with_it_for_good` (sperren 401,
entsperren 200, löschen 401, zurückholen 200, endgültig weg), Mutationsprobe auf `shut_out` rot. Vorher verlor ein
gesperrtes Konto seine Schlüssel für immer.

#### Nachgezogen auf `bauplaene-stand` a374e3c und Verweise (E39, 26.11.2026)

post, log und konten neu kopiert, alle sieben `check` ok; in `nexkonten.cards.test.tsx` der neue Test „Gespeichert.“
erst nach echtem Speichern übernommen. Kein App-Test erreichte einen echten Mailserver (nexfolk setzt seinen Fänger
über `nexpost.use_smtp`), kein Test erwartete „Bearer ……“. Keine Umwege.

Verweise (alt → neu):

| Wo | alt | neu |
|---|---|---|
| Auf iPhone und Co, HTTPS-Hinweis | „Einstellungen, Anmeldung: öffentliche Adresse“ | „Einstellungen › Anmeldung, „Öffentliche Adresse““ |
| Fenster Teilen | „Unter Einstellungen, Konten …“ | „Unter Einstellungen › Konten …“ |
| Benachrichtigungen › Geburtstage | „(Verbindungen, nextime)“ | „(Einstellungen › Verbindungen, Karte „nextime“)“ |
| Verbindungen › nextime | „Kalender hinzufügen › Abonnieren“ | „Kalender hinzufügen › Abo-Link“ (nextimes Weg heute) |
| Verbindungen › nexmail | „in nexmail unter Kontakte ein CardDAV-Adressbuch verbinden“ | „in nexmail unter Kontakte › Adressbuch verbinden „Andere CardDAV-Adresse“ wählen, mit einem Gerätepasswort aus „Auf iPhone und Co““ |
| Geburtstagsmail, Fuß | „Einstellungen, Benachrichtigungen“ / „Settings, Notifications“ | „Einstellungen › Benachrichtigungen“ / „Settings › Notifications“ |
| Fehler `public_url_missing` | „unter Einstellungen“ / „under Settings“ | „unter Einstellungen › Anmeldung“ / „under Settings › Sign-in“ |

Die Karte „nextasks, nexpaper, nexdiary“ nennt keinen Ort in diesen Apps (die Runde kommt erst); unverändert. Test:
`settingsNav.test.tsx` „the references to other apps and places“ (Mutationsprobe rot). README nennt keine Orte.

#### Gemeinsame Runde auf `bauplaene-stand` 86a0cce (E45 bis E48, 26.11.2026)

Alle sieben Module neu kopiert, `check` ok (keine Vorlage der App betroffen; `nexoidc.spec.ts` hat nexfolk nicht).

- **E45:** neue Konten beginnen mit `theme = system` auf jedem Weg (`KontenStore.add_account` schreibt `new.theme`,
  `oidc_store.create_account` und `accounts.create_with_password` setzen `system`); Bestandskonten behalten `""` und
  übernehmen einmal den Wert, den der Browser wirklich gespeichert hat (`lib/theme.keptMode`, nur `localStorage`).
  `theme_default_before` bleibt die Vorgabe (nexfolk kannte nur „Wie das System“).
- **E46, Ortsangaben (alt → neu):**

| Wo | alt | neu |
|---|---|---|
| Auf iPhone und Co, HTTPS | „(Einstellungen › Anmeldung, „Öffentliche Adresse“)“ | „Server › Anmeldung › Öffentliche Adresse“ |
| Einrichtungsseite am Handy | „unter „Auf iPhone und Co““ | „unter Einstellungen › Mein Konto › Auf iPhone und Co“ |
| Erste Schritte (zwei Stellen) | „unter „Auf iPhone und Co““, „unter „Adressbücher und Konten““, „unter „Mitnehmen und umziehen““ | „unter Einstellungen › Mein Konto › …“ |
| Adressbuch angelegt (Meldung) | „Unter „Auf iPhone und Co““ | „Unter Einstellungen › Mein Konto › Auf iPhone und Co“ |
| Umgezogen (Fenster) | „Unter „Auf iPhone und Co““ | „Unter Einstellungen › Mein Konto › Auf iPhone und Co“ |
| Fenster Teilen | „Unter Einstellungen › Konten lädst du …“ | „Unter Einstellungen › Server › Konten lädt der Betreiber …“ |
| Benachrichtigungen › Geburtstage | „(Einstellungen › Verbindungen, Karte „nextime“)“ | „(Mein Konto › Verbindungen › nextime)“ |
| Verbindungen › nexmail | „Kontakte › Adressbuch verbinden „Andere CardDAV-Adresse“ … aus „Auf iPhone und Co““ | „Kontakte › Adressbuch verbinden › Andere CardDAV-Adresse … aus Mein Konto › Auf iPhone und Co“ |
| Geburtstagsmail, Fuß | „Einstellungen › Benachrichtigungen“ / „Settings › Notifications“ | „Einstellungen › Mein Konto › Benachrichtigungen“ / „Settings › My account › Notifications“ |
| Fehler `public_url_missing` | „Einstellungen › Anmeldung“ / „Settings › Sign-in“ | „Einstellungen › Server › Anmeldung“ / „Settings › Server › Sign-in“ |
| Hinweis nach Reset-Link | „unter „Mein Konto““ | „unter Mein Konto › Sicherheit“ |

  Wächtertest in `settingsNav.test.tsx` (kein Komma oder Pfeil zwischen Gruppe und Bereich, kein „…, Karte „…““, kein
  Bereich in Anführung nach „unter“), Mutationsprobe rot. Die Wege auf dem iPhone („Einstellungen › Apps › Kontakte“)
  bleiben, wie Apple sie schreibt.
- **„angleichen“ aus der Galerie:** „Beschreibung der Schnittstelle“ in „API-Schlüssel“ und „Schnittstellen“ (`sm`
  secondary BookOpen, wie nexnotes) führt auf `GET /api/v1/docs` (`routers/connections.py`): eine Seite für angemeldete
  Browser mit Anmeldung per Schlüssel, Fehlern und den Wegen (heute `GET /api/v1/me`), Hinweis bei abgeschalteter
  Schnittstelle; Tests (Seite, Link je Karte mit Mutationsprobe).
- **E48:** Karte „nextasks, nexpaper, nexdiary“ erlaubt; „Sprachen“ war schon wie nexnotes (Satz nennt Deutsch und
  Englisch, „Sprachcode“ mit „Sprache hochladen“, „Vorlage herunterladen“); „Über“ hat keine Zwischenüberschrift für
  Schriften (nexfolk führt sie in „Gebaut mit“ ohne eigenen Abschnitt).
- **Lauf** `reihe.sh nexfolk ende`: ruff sauber, pytest 824 grün, 4 übersprungen (wie vorher), lint und `tsc -b` sauber,
  vitest 194 grün in 16 Dateien, build sauber.

#### E49: Passkeys ohne öffentliche Adresse (`bauplaene-stand` 1ce1a8f)

konten neu kopiert, `check` ok, die Vorlage `nexkonten.cards.test.tsx` um „the box Passkeys without a public https
address“ ergänzt. `GET /api/auth/me` sagt `passkeys_can_add` (`passkeys.can_add` mit denselben Eingaben wie das
Hinzufügen: die öffentliche Adresse, wie sie gesetzt ist, `Origin`, Adresse der Anfrage; seit c0b07ab zählt eine gesetzte
Adresse allein und nur mit https, ohne Adresse nur localhost). Der Kasten „Passkeys“ unter
Mein Konto › Sicherheit zeigt `PasskeyAddition`: den Knopf, sonst dem Betreiber den Hinweis mit Verweis auf
Server › Anmeldung, einem Mitglied, dass der Betreiber die Adresse eintragen muss; vorhandene Passkeys bleiben sichtbar
und entfernbar. Tests: `test_the_security_answer_says_whether_a_passkey_can_be_added_here` und drei Fälle in
`settingsNav.test.tsx` (Mutationsprobe rot).

#### Modul `sprachen` 1.0.0 (`bauplaene-stand` 4a5bb15, dazu `schluessel` aus 4f3e75e)

sprachen kopiert, `check` ok; der Eigenbau für eigene Sprachen ist durch das Modul ersetzt.

| Teil | alt | neu |
|---|---|---|
| Server | `services/locales.py` mit eigener Prüfung, Liste, Lesen, Schreiben, Löschen; `routers/locales.py` | `services/locales.py` ruft nur `nexsprachen.configure(AppConfig(app_name="nexfolk", folder=<locales_dir>, built_in={"de", "en"}))`, `routers/locales.py` hängt `api.router(operator=require_operator, error=…)` mit nexfolks Fehlerform (`{"detail": {"code", "message", …}}`) ein |
| Wege | `GET/PUT/DELETE /api/locales[/{code}]` | dieselben Wege und Antworten; die Liste nennt zuerst die eingebauten Sprachen und hat dazu `built_in`, `own` (Felder `code`, `name`, `keys` bleiben, Test `test_the_list_names_the_built_in_languages_first_and_keeps_the_fields_of_before`); `GET /api/locales/template` antwortet 404, die Seite macht die Vorlage selbst |
| Gründe | Log nannte den Typ des Werts (`int`, `list`) | feste Wörter des Moduls („only texts and groups of texts are allowed“), nie ein Wort der Datei; die Kennungen der Gründe kommen mit eigenen Sätzen (`sprachen.*.json`), deshalb `nexsprachen` in `SHARED` von `test_texts.py`; nexfolks Satz `errors.locale_unusable` entfällt |
| Profilsprache | Vergleich mit den gelieferten Codes und der Liste | unverändert dieselbe Regel (E52): eingebaut oder Code einer brauchbaren Datei (`locales.available()`), sonst 422 `unknown_language`; `known` nur für die Auswahl. Test `test_the_old_way_takes_a_language_as_before` (10 Codes, Mutationsproben „alles annehmen“ und „nur eingebaute“ rot) |
| Karte | eigene `LanguagesCard` in `GeneralCards.tsx` mit `server.languages*`, `server.template`, `server.upload`, `server.builtIn`, `server.texts*`, `server.languageCode`, `server.languageAdded` | `LanguagesCard` des Moduls unter Server › Allgemein (`template` = nexfolks englische Texte, `fetcher` = `clientFetch` mit `X-Nexfolk-Client`, `onChange` = `own.forget`); die alten Texte sind weg |
| i18n | `addedLanguages`, `fetchAdded`, `loadTexts`, `languageOptions`, `forgetAddedLanguages`, `byName`, `templateFile` | `own = ownLanguages({ base: '/api/locales' })`, `BUILT_IN`, `useLanguages()` (= `useLanguageOptions`) im Profil; die Anmeldeseite hat kein Sprachmenü |
| Tests | | `tests/nexsprachen` mit `nexsprachen_adapter.py`, `frontend/src/nexsprachen.test.tsx` (APP-Stellen: `/api/locales`, `nexfolk`, de/en, „Deutsch und Englisch sind eingebaut.“), `order.test.ts` auf `own.options` samt Fall „Server antwortet nicht“; Mutationsproben (Reihenfolge der eingebauten Sprachen, `BUILT_IN` ohne en) rot |

Nachtrag a335909 (sprachen neu kopiert, `check` ok, beide Vorlagen von Hand): Die Wege behalten in der Beschreibung der
Schnittstelle ihre Namen von vorher (`list_locales_api_locales_get`, `read_locale_api_locales__code__get`,
`upload_locale_api_locales__code__put`, `delete_locale_api_locales__code__delete`, die vier Zusammenfassungen,
`LocaleEntry` für Liste und Hochladen), gegen die Beschreibung des Stands vor dem Modul verglichen; neu ist nur
`/api/locales/template`. nexfolk beschreibt sich unter `/api/openapi.json` nur mit `NEXFOLK_API_DOCS`; seit 68fd070
gibt `description()` im Adapter dem Vertragstest `app.openapi()` (nichts wird für Tests eingehängt). Mutationsprobe (eine operationId geändert) rot. Die
Kartenvorlage leitet den Satz der eingebauten Sprachen aus `BUILT_IN` ab.

Nachtrag e18169e (sprachen neu kopiert, `check` ok): `main.lifespan` ruft nach dem Anlegen des Sprachordners
`locales.configure()` und `locales.tidy_at_start()` (Reste eines abgebrochenen Hochladens gehen), bevor die Sprachen
gelistet werden; `restart()` im Adapter startet die App ganz (`with TestClient(app)`). Mutationsprobe (Aufruf
entfernt) macht `test_nexsprachen_tidy.py` rot.

schluessel aus 4f3e75e neu kopiert (`check` ok): „Neuer MCP-Schlüssel“ ist `md` secondary Plus; die Testvorlage
`nexschluessel.test.tsx` von Hand nachgezogen (Kopfzeile bleibt 1.0.0).

Lauf `reihe.sh nexfolk ende`: ruff sauber, pytest 890 grün, 4 übersprungen, lint und `tsc -b` sauber, vitest 216 grün
in 17 Dateien, build sauber.

#### Start mit Hintergrund, E53 (`bauplaene-stand` 0e372f1)

- **Fehler aus dem Stand `konten`:** `services/post_store.py` rief `configure()` beim Import vor der Definition von
  `run_due` (`NameError`, nur mit eingeschaltetem Hintergrund, also im Betrieb). Der Aufruf steht jetzt am Ende des
  Moduls. `tests/test_start.py` startet nexfolk in einem eigenen Prozess mit Hintergrund auf einem leeren
  Wegwerf-Datenordner (Update-Prüfung auf einen geschlossenen Port, kein Netz); mit dem alten `post_store.py` rot.
- **E53:** sicherung und sprachen neu kopiert, `check` ok. `routers/backups.py` gibt `schema_names=routes.FORMER_SCHEMAS`
  und `legacy_router(..., **routes.former_names("/api/backups"))`; der Adapter nimmt dieselben Namen und reicht
  `app.openapi()` als `description()`. `test_nexsicherung_openapi.py` grün, Mutationsproben (ohne `former_names`, ohne
  `schema_names`) rot. sprachen: nichts weiter, die Namen stehen schon seit Schritt 9.
- `openapi-namen/vergleichen.py` gegen `konten`: nur Zusätze. nexfolk hat selbst nichts umbenannt.
- `tests/test_openapi_names.py` hält die Namen von `konten` fest (`tests/openapi_names.json`: 149 Wege mit operationId,
  summary und Schema des Körpers, 73 Schemas); neue Wege dürfen dazukommen. Mutationsproben (eine summary, ein
  Schemaname) rot.
- sicherung aus 130e4e9 neu kopiert (`check` ok): die Kommentare nennen keine App mehr, `test_no_other_app_speaks_in_the_server`
  liest wieder den ganzen Server samt `vendor/` (wie vorher ohne die Module mit eigenen Sätzen, `SHARED`). Die
  Referenz-Vorlage (`make_app()`) betrifft nexfolks Adapter nicht.
- sicherung aus 155621a (`check` ok): die alten Wege unter `/api/backups` prüfen `{name}` wieder mit Muster und Länge 64
  wie auf `konten` (über `former_names`, Router unverändert); Adapter `name_pattern = True`, `test_nexsicherung_names.py`
  grün, Mutationsprobe (`name_pattern` aus) rot.
- sicherung aus 6edff85 (`check` ok, sonst nichts): neuer Vertragstest `test_nexsicherung_create.py` (Notiz bis 200
  Zeichen, ohne Sitzung 401, keine Sicherung entsteht) grün mit der Vorgabe `anonymous()`.
- Galerie-Fund 1: `components/AccountButton.tsx` gibt die Größe aus `BUTTONS` weiter (`buttonSize`, wie nexnotes); die
  sm-Knöpfe des Moduls (Verwalten, Erneut senden, Zurückziehen, Abmelden einer Sitzung, Passkey entfernen …) sind wieder
  klein. `components/AccountButton.test.tsx` prüft jeden sm-Knopf der Tabelle, Mutationsprobe (Größe weg) rot.
- ui aus f4ab8ba neu kopiert (`check` ok, E56): `Table` nimmt in `rowProps` nur `data-…`; nexfolk übergibt dort nichts,
  Code unverändert.
- Galerie-Nachfund: Profil mit 24 px zwischen den Karten (`AccountTab.tsx` `space-y-6` statt `space-y-5`), wie die
  Kartenliste des Bausatzes; andere eigene Hüllen um mehrere Karten gibt es in den Einstellungen nicht. Der Test „shows
  its cards and no others“ prüft in jedem Bereich jede Hülle um mehrere Karten auf `space-y-6`/`gap-6`; Mutationsprobe
  (`space-y-5`) rot.
- E57 (`bauplaene-stand` dcbd5d1): sprachen 1.0.1, konten 1.1.1, schluessel 1.0.1 kopiert, `check` ok; die drei
  Vorlagen (`nexsprachen.test.tsx`, `nexkonten.cards.test.tsx`, `nexschluessel.test.tsx`) von Hand nachgezogen, Werte
  der App unverändert. Entfernen einer eigenen Sprache fragt jetzt nach (`language-remove-dialog`); nexfolk hat außer
  der Vorlage keine eigenen Tests dafür. `newSignInMailHint`, `offAction`, `made` nutzt nexfolk nicht.
- schluessel 1.0.2 (35ed594) kopiert, `check` ok, Vorlage `nexschluessel.test.tsx` nachgezogen; den neuen `children`-Platz
  von `AllKeysCard` nutzt nexfolk nicht.
- E59 A5: sprachen 1.0.2 (2a565f5) kopiert, `check` ok. Adapter `offered_template()`: nexfolks englische Texte samt
  oidc, konten, post (wie `i18n/index.ts` sie zu `ENGLISH` zusammensetzt) durch `texts_only`, mit `_meta`;
  `test_nexsprachen_template.py` grün. Vorlage `nexsprachen.test.tsx` 1.0.2 mit `ENGLISH` aus `i18n`; der Cast
  `as Texts` an `ENGLISH` ist weg.
- E59 A6: konten 1.1.2 (6e13836) kopiert, `check` ok, Vorlage `nexkonten.cards.test.tsx` 1.1.2 nachgezogen. „Neues
  Passwort“ im Fenster „Passwort ändern“ (`fieldLabel('change', 'newPassword')`) und auf der Zurücksetzen-Seite
  (`fieldLabel('reset', …)`); Einrichtung und Einladung bleiben „Passwort“. Neuer Test im Fenster (Mutationsprobe
  rot), die Seite Zurücksetzen hält `nexkonten.test.ts` (Mutationsprobe rot). Der neue Anmelde-Vertragstest
  (Passwortprüfungen zählen, paarweise Zeit) ist grün; nexfolk prüft für unbekannte Namen schon gegen einen Ersatz.

### Vor dem Durchgang „Einstellungen“

Stand 25.11.2026 abends, Zweig `konten`. **Gebaut, auf den Modulen 1.0.0** (eingefroren): aus `bauplaene` (Zweig
`konten`, `3c55402`), kopiert mit `tools/sync.py copy`, `check` grün: `konten` 1.0.0, `oidc` 1.1.2, `post` 1.0.0, `ui`
1.0.0 (zuerst 0.3.9 aus dem festen Abzug `bauplaene-0.3.9`, dann 0.3.10, dann 1.0.0). Mit 1.0.0 dazu: die Mail „Neue
Anmeldung“ verlinkt die Seite Sicherheit (`kontenpost.SECURITY_PAGE`, öffentliche Adresse + `/settings/security`,
keine Netzadresse, Zeitzone des Servers: nexfolk führt keine je Person); der Vertragsadapter hat `forgot_through_route`
und `picture_status` (über `/api/auth/forgot` und `/api/avatars/{id}`), der Post-Adapter `new_sign_in_letter` (über
die echte Anmeldung); die vitest-Vorlage mit dem Abschnitt „Helpers“. `tests/bestand/faktor.py` bleibt: der
Vertragstest des Faktors würde ohne ihn jetzt überspringen, mit ihm prüft er einen echten zweiten Faktor von 0.1.0. Die
Post-Fixture des Bestands bleibt der eigene Fänger (`nexpost.testing.catch_mail` wäre gleichwertig). Voller Lauf auf 1.0.0 (Testplatz, 25.11.2026 abends): Backend `pytest -n 2` 712 grün, 4 übersprungen (mit `tests/nexkonten`, `tests/nexoidc`, `tests/nexpost` im selben Lauf), ruff sauber; Frontend vitest 61 grün in 8 Dateien, lint, `tsc -b`, build sauber; `sync.py check` aller vier Module grün. Vorlage war nexnotes 1.1.0
(dessen Änderungen gegen 1.0.1 Datei für Datei dreiseitig auf nexfolk gelegt: Basis nexnotes `v1.0.1`, Ziel nexnotes
`main`), für die Kontenliste 0.3.9 und CardDAV nextime (`nextime-wt-konten`). App-Fassung unverändert 0.1.0.

**Backend:**

| Teil | Wo |
|---|---|
| Store | `services/konten_store.py` (Store, FactorStore, PasskeyStore, SessionStore, PictureStore) über `accounts`, `invites`, `password_resets`, `auth_sessions`, `api_tokens`, `devices`, `device_setups` und die Tabellen aus `models_accounts.py` (`former_names`, `setup_claims`, `email_changes`, `passkeys`, `failed_unknown`, `mail_outbox`) |
| Neue Spalten | wie nexnotes 1.1.0 (`accounts.email_confirmed` 1, `email_proven` 0, `provider_email_from`, `totp_pending(_until)`, `avatar_source`, `passkey_handle`, `new_sign_in_mail` 1, `new_password_origin`; `auth_sessions.uid`, `remember` 1, `stage`, `kind`; `invites.display_name`, `mailed`; `password_resets.origin`), dazu **`accounts.dav_name`** |
| Wanderung | `services/konten_wanderung.py` aus `db.init_db`: `uid` für alte Sitzungen, **`dav_name = name` für jedes Konto ohne**, eindeutiger Index auf `lower(name)` erst nach Zählen, Indizes auf `lower(email)` und `former_names`. Nur ergänzend, Sicherung davor wie bisher |
| Anmelden, Einrichtung, Einladung, Passwort vergessen, Reset-Link, Profil, Sitzungen, Passkeys, zweiter Faktor, OIDC 1.1.0, Mails | wie nexnotes 1.1.0, Routen und Feldnamen gleich; Mails über `services/post_store.py` und `services/kontenpost.py`, Logo `app/mail-logo.png` (nexfolks Zeichen, 192 px aus `public/logo.svg`). Die Einladungsmail ist die des Moduls post („… lädt dich zu nexfolk ein. Mit dem Knopf legst du dein Konto an.“), keine Notizen mehr |
| Alte Fehlerkennungen | `konten_store.OLD_CODES` (`invalid_email`, `name_taken`, `invalid_account_name`) |
| Anmelden | `login.sign_in` des Moduls (0.3.10): wartet nur der Topf des Kontos oder der Eingabe, antwortet die Anmeldung wie bei falschem Passwort (401, alte Kennung), 429 nur bei vollem Absender-Topf (30 frei); „5 frei“ heißt genau 5. Fehlerantworten tragen neben der alten Kennung `account_code` des Moduls, die Seiten lesen sie über `accountErrorKeyOf` |
| Passwort vergessen | Mail geht **sofort** (`kontenpost.send_now`, `nexpost.send.deliver`), nie über den Postausgang; schlägt sie fehl, verwirft das Modul den Link |
| Betreiber | `PUT /api/accounts/{id}/name`, `/display-name`, `DELETE /api/accounts/{id}/email`; `GET /api/invites` liefert abgelaufene Einladungen mit `expired` (bleiben bis zum Zurücknehmen); `GET /api/accounts/{id}/impact` nennt `books`, `contacts`, `shared_books` (dazu eine Fassung lang `notes`, `shared` von 0.1.0). **Keine Speichergrenze mehr** (Entscheidung 25.11.2026): `PUT /api/accounts/{id}/storage-limit` antwortet noch eine Fassung lang (in der OpenAPI als veraltet markiert, mit eigenem Passwort), dann fällt sie weg; die Spalte `accounts.storage_limit` bleibt (nur ergänzend) |
| Sicherungen | zählen **Kontakte und Adressbücher** (`Manifest.notes` heißt wie in 0.1.0 und zählt die Kontakte, damit 0.1.0 die Archive liest; neu `books`); die Probe vor dem Zurückspielen nennt Kontakte dazu/geändert/weg und die ersten Namen aus den **eigenen** Adressbüchern des Fragenden (vorher las sie eine Tabelle `notes`, die es in nexfolk nicht gibt: die Liste war immer leer). Antwortfelder `contacts`, `books`, `contacts_add/_change/_remove`, `contacts_*_names` (vorher `notes*`, nur die eigene Seite liest sie) |
| Profilbilder | sehen **alle angemeldeten Konten** (Entwurf Teil 2; vorher nur das Konto selbst und der Betreiber, wie nexnotes 1.0.1) |
| Geburtstagsmail | geht über den Postausgang des Moduls post (mit Wiederholen) und **nur an eine Adresse, die zählt** (`email_confirmed`, Lücke N8); vorher `mailer._send`, das es mit post nicht mehr gibt |
| Notfallbefehl | `python -m app.emergency reset-link <Benutzername oder E-Mail> [--days 1/7/30]` (README) |
| Nothammer | `NEXFOLK_SECOND_FACTOR_OFF` (README, Warnung beim Start, Hinweis auf den Kontoseiten) |

**Adressbücher (CardDAV), wie nextime:**

- **Feste Kennung je Konto:** `accounts.dav_name` (nicht die Konto-ID, wie Abschnitt 2 noch vorschlug: so bleiben die
  gespeicherten Pfade der Testgeräte ohne zweiten Weg gültig, Frage 1 erledigt). Bestandskonten bekommen beim ersten
  Start ihren heutigen Namen (Wanderung), neue Konten ihren ersten Benutzernamen (`before_insert` in `models.py`, auf
  jedem Weg; dazu `Store.add_account`). Ein Umbenennen fasst `dav_name` nie an. Alle Adressen unter `/dav/` (Principal,
  Heim, Bücher, Karten, `DAV:owner` geteilter Bücher) und die `CardDAVPrincipalURL` neuer Profile kommen aus
  `devices.dav_name_of(account)` (leer: der Name, wie 0.1.0), je Buch mit `+<8 Zeichen der Buch-ID>`.
- **Benutzer beim DAV-Anmelden:** aktueller Benutzername, jeder frühere oder die Adresse, ohne Groß/Klein, je mit
  `+<Buch>` (`login.background_account` des Moduls); entscheidend bleibt das Geräte-Passwort, der Benutzer muss
  dasselbe Konto nennen. Keine Tabelle `account_aliases` (frühere Namen führt das Modul in `former_names`), **frühere
  Adressen zählen nicht** (Entscheidung nach nextime; Frage 2 erledigt). Eine doppelte Adresse öffnet nichts.
- **`split_user`** trennt am **letzten** `+` und nur, wenn danach 8 Zeichen einer Buch-ID (`[0-9a-f]{8}`) stehen: eine
  Adresse mit eigenem `+` (`anna+x@example.com`) ist jetzt ein gültiger Benutzer (Abschnitt 2, Punkt 4).
- **Neue Geräte** (`/api/devices`, `/api/device-setup/…`) bekommen den aktuellen Benutzernamen zum Abtippen (`user`,
  Feldname bleibt) und den Principal aus `dav_name`; die Seite „Auf iPhone und Co“ sagt schon „Benutzername“.
- **Neues Passwort, „Überall abmelden“, Betreiber-Abmelden:** Adressbuch-Programme bleiben angemeldet (Frage 4 wie
  nextime entschieden). Nach einem Link stehen sie in „Diese Geräte haben noch Zugriff“ als Zugang **`contacts`**
  (`ACCESS_CONTACTS` des Moduls, neben `device`, `api_key`, `passkey`); „Alle trennen“ nimmt sie mit samt offener
  Einrichtungslinks.
- **Umbenennen ist gleich freigeschaltet**, im Profil und unter Konten (`APP_CAPS.rename`).

**⚠️ Rückweg auf 0.1.0:** nur neue Spalten und Tabellen, also möglich. **Wer in dieser Fassung umbenannt wurde, muss
nach dem Rückweg seine Adressbücher neu einrichten:** 0.1.0 kennt `dav_name` nicht, baut die Pfade aus dem neuen Namen
und nimmt nur den aktuellen Namen oder die Adresse. Vorher `SELECT name, dav_name FROM accounts WHERE name <> dav_name`.

**Frontend:** Anmelden, Einrichten, Einladung, Passwort vergessen, neues Passwort, Adresse bestätigen (`/forgot`,
`/email/:token`), „Sitzung abgelaufen“ wie nexnotes 1.1.0 aus `SCREENS`/`PAGES` und dem Bausatz `ui`; Profil und
Sicherheit aus `PAGES`, danach nexfolks Eigenes (`APP_PAGES`: Abmelden, Anbieter). **Kontenliste aus konten 0.3.9**
(`pages/settings/AccountsTab.tsx`, `accountList.ts`, Vorlage nextime): je Konto eine Zeile mit Bild, Marken,
„Benutzername · E-Mail“ und „Verwalten“; Fenster mit Angaben, Gruppen Ändern, Zugang, Beenden.
Schalter (`APP_CAPS`): alle zehn; `NOT_ON_SELF` nimmt „Überall abmelden“ und „Lösen“ am eigenen Konto selbst weg.
**Keine eigenen Knöpfe und Angaben mehr** (Speichergrenze und Speicher entfallen, Entscheidung 25.11.2026). Lösch-Rückfrage „Es hat N Adressbücher mit N Kontakten,
davon N geteilten Adressbüchern. Ein Adressbuch, das andere ändern dürfen, geht an eine von ihnen …“, dann „30 Tage
lang kannst du es zurückholen“. Offene Einladungen als Karte des Moduls (abgelaufene bleiben), darunter nexfolks Karte
„Was du siehst“ (ersetzt den Satz der alten Liste „… aber keine Notizen“). Keine Karte für Schlüssel (Schlüssel für
Programme sind seit E1 ausgeblendet). Akzentfarbe Pflaume über `--nexui-*`, Avatar-Variablen hell und dunkel in
`styles/index.css`. Unter Sicherheit im Kasten Passwort „Zuletzt geändert am …“ bzw. „unbekannt“ (`passwordChanged`,
0.3.10). nexfolk hat **keine Personenfarbe** für Konten (die weichen Farben in `folk/ui.tsx` gehören den
Kontakten): das Ersatzbild nimmt den Farbton aus dem Namen (Modul).

**Bewusst anders als der Plan bzw. als nexnotes:**

- `dav_name` statt der Konto-ID im Pfad (siehe oben); der Name als zweiter Weg entfällt damit.
- Kein Satz „Deine Adressbuchprogramme laufen weiter“ beim Umbenennen (Frage 3, entschieden 25.11.2026: kein Hinweis).
- Mitglieder sehen weiter die Benutzernamen anderer (`people()`, `DAV:owner` mit `dav_name`) (Frage 5 offen).
- **Keine Notizen mehr in Texten** (Entscheidung 25.11.2026): alle Wortlaute DE/EN (Kontoseiten, Sicherungen,
  Schlüssel, Log, Updates, Einrichtung, Spaltenbreite, Fehler `not_allowed`), Beispieladressen (`folk.example.com`) und
  die Kommentare, die nexfolks Daten beschreiben. Bewusst geblieben: das Kontaktfeld „Notiz“ (vCard `NOTE`), die
  Hinweisfunktion `notiz()` in `folk/host.tsx` (deutsch für einen kurzen Hinweis), das Symbol „Notiz“ im Symbolwähler,
  das Feld `note` einer Sicherung (ihr Vermerk), `Manifest.notes` (siehe Sicherungen) und in Kommentaren des Rahmens
  die Verweise auf die Spezifikation von nexnotes (`NOTES-…`), aus der der Rahmen stammt.
- Die Speichergrenze war aus dem Rahmen von nexnotes geerbt und in nexfolk wirkungslos (`storage_used` immer 0);
  sie ist aus der Kontenliste entfernt (siehe Betreiber).

**Tests:** Bestand ohne `xfail` (doppelte Adresse meldet keinen an, „Passwort vergessen“ per Mail, umbenanntes Konto
behält jedes Gerät, Besitzer eines geteilten Buchs behält seinen Principal); die Post-Fixture liest aus `mail_outbox`.
Eine Zeile des Umbenennen-Tests nannte nur die Karten von „Familie“ und lief nie (strikt `xfail`): das Gerät mit der
Adresse gleicht „Arbeit“ ab (Theo); sie nennt jetzt jede Karte. Neu `tests/test_konten_dav.py` (feste Kennung, alle
Namen und die Adresse als DAV-Benutzer auch mit `+<Buch>`, Adresse mit eigenem `+`, fremde Namen nie, Besitzer eines
geteilten Buchs, Umbenennen durch den Betreiber, neues Passwort, „Überall abmelden“ und „Alle trennen“, Einrichtung und
Einladung setzen `dav_name`, Notfallbefehl; gegen die Mutation „Pfade aus dem Namen“ geprüft: 7 rot). Vertragsadapter
`tests/nexkonten_adapter.py`, `tests/nexpost_adapter.py`. Der schlanke Bestand hat keinen zweiten Faktor, der Vertrag
verlangt einen: `tests/bestand/faktor.py` richtet ihn **mit 0.1.0 selbst** für `kim` ein (`git worktree` von `96691f0`,
Routen `/api/auth/totp/begin` und `/confirm`) und legt die Spalten in `faktor-0.1.0.json.gz`; der Adapter schreibt sie
nach dem Laden des Dumps zurück, der Test „Bestand“ bleibt unberührt. vitest-Vorlagen `nexkonten.test.ts` (mit
Kontenliste), `nexpost.test.ts`, `nexui.vendored.test.ts`. Playwright hat nexfolk nicht (die Vorlage
`frontend/e2e/nexoidc.spec.ts` des oidc-Syncs ist entfernt). Mit 0.3.10 dazu: der Adapter meldet über die eigenen Routen an (`sign_in_from`) und liest die Einladungsliste (`listed_invites`); die eigenen Bremstests rechnen mit genau fünf freien Versuchen und 401 statt 429, solange nur der Topf des Kontos wartet (`test_accounts`, `test_haertung`, `test_hardening_auth`, `test_totp`); die Post-Fixture des Bestands sieht auch, was sofort hinausging („Passwort vergessen“); der Test der Profilbilder prüft „alle angemeldeten Konten“. Läufe am 25.11.2026 abends (Testplatz): Backend `pytest -n 2` 708 grün, 4 übersprungen, 1 rot (`test_totp.py::test_the_brake_slows_a_guessing_sender` rechnete noch mit sechs freien Codes; angepasst, die Datei danach einzeln 21 grün), darin Vertrag `tests/nexkonten` 232, `tests/nexpost` 25, `tests/nexoidc` 112, Bestand 33; ruff sauber; Frontend `vitest --maxWorkers=2` 60 grün in 8 Dateien, `npm run lint`, `tsc -b` und `npm run build` sauber; `sync.py check` aller vier Module grün.

**Offen:** Sichtprüfung im Browser; Testinstanz auf docker-dev mit den echten Testgeräten (iPhone-Profil, DAVx5,
Thunderbird) nach dem Aufspielen: umbenennen und prüfen, dass jedes Gerät ohne Rückfrage weiter abgleicht.

## 1. Bestand heute (0.1.0)

### Installationen

Kein Release, kein Betrieb auf live; eine **Testinstanz auf docker-dev** mit echten Geräten (iPhone per Profil,
Android/DAVx5, Thunderbird) und die Entwicklung lokal (Projektnotiz). Darum der schlanke Test „Bestand“ (Abschnitt 8),
CardDAV aber vollständig.

### Datenmodell

`accounts` wie nexnotes (`name` 64 `unique`, immer klein, unsichtbar aus Adresse oder Anzeigename erzeugt; `email`
ohne Index; `email_source`, `provider_email(_off)`; `failed_logins`, `locked_until`; `blocked_at`, `deleted_at` mit 30
Tagen Wiederherstellen, solange belegt das Konto seinen Namen). `invites`, `password_resets` (nur Betreiber, 1/7/30
Tage), `auth_sessions`, `oidc_*`, `api_tokens` (Router ausgeblendet). Eigen (`models_folk.py`), alles an der
Konto-ID: `address_books` (`owner_id`), `book_shares` (`account_id`, `read`/`write`), `contacts` (`updated_by`,
`deleted_by` als ID, `from_device` = Gerätename), `labels`, **`devices`** (Gerätepasswort als SHA-256, `books`),
`device_setups` (QR-Link, 10 min), `card_changes`, `source_links` (`user` = Login bei einem fremden Server, nicht
unser Name).

### CardDAV (`routers/dav.py`, `services/devices.py`)

| Was | Wie heute |
|---|---|
| Pfade | `/dav/principals/<user>/`, `/dav/books/<user>/`, `/dav/books/<user>/<buch-uuid>/`, `…/<karte>.vcf`; `<user>` = **Benutzername**, für ein Buch allein `<name>+<8 Zeichen der Buch-ID>` (`dav.py:165-169`, `:175-188`) |
| Prüfung | `_answer` vergleicht `parts[1]` **genau** mit `caller.user` (`dav.py:308`, `:312`), sonst 404 |
| Anmeldung | HTTP Basic; das Gerät wird über den Hash des **Gerätepassworts** gefunden (`devices.py:168`), danach muss der Teil vor `+` ohne Groß/Klein **Name oder Adresse** des Kontos sein (`devices.py:174-176`); die Adresse auch unbestätigt |
| iPhone-Profil | je Buch ein Konto: `CardDAVUsername = <name>+<slug>`, `CardDAVPrincipalURL = …/dav/principals/<name>+<slug>/` (`devices.py:228-237`) |
| Zum Abtippen | `GET/POST /api/devices`, `POST /api/device-setup/{code}/credentials` geben `user: account.name` (`routers/devices.py:80`, `:99`, `:166`); `frontend/src/folk/geraete.tsx` zeigt ihn als „Benutzername“ |
| Geteilte Bücher | `DAV:owner` = Principal des Besitzers mit **seinem** Namen (`dav.py:259`) |
| Neues Passwort | `security.end_all_sessions` beendet Browser und App-Geräte, **nicht** die CardDAV-Geräte (eigene Passwörter); gesperrt/gelöscht sind sie über `account_out` draußen und leben nach Entsperren oder Wiederherstellen wieder auf |

## 2. Wo der Benutzername mehr ist als Anzeige

Alles aus nexnotes Abschnitt 2 gilt (`by_email` mit `limit(1)`, `services/accounts.py:69-73`, **lösen**; Bremse je
eingetipptem Text, `routers/auth.py:256-264`, **lösen**; `oidc_store.py:351-379` mit `nexoidc` 1.1.0 lösen; TOTP-Bezeichnung,
Logzeilen, Antwortfelder harmlos). Eigen:

| Stelle | Rolle des Namens | Bewertung |
|---|---|---|
| `routers/dav.py:165-188`, `:308`, `:312` | Name in **jeder** DAV-Adresse, genauer Vergleich | **bricht**: iPhone, DAVx5 und Thunderbird haben Principal, Heim, Buch- und Kartenadressen gespeichert; nach dem Umbenennen 404, die Kontakte verschwinden vom Gerät |
| `services/devices.py:174-176` Basic-Benutzer = Name oder Adresse | Anmeldung des Geräts | **bricht**: das Gerät schickt den alten Namen → 401. Ebenso beim Ändern der **Adresse**, wenn sie als Benutzer eingetippt wurde (heute schon) |
| `services/devices.py:228-237` Profil | Name im Profil | **bricht** für eingerichtete iPhones (Profil liegt fest auf dem Gerät); neue bekommen, was die Lösung festlegt |
| `routers/devices.py:80`, `:99`, `:166`, `geraete.tsx:137`, `:186`, `:300` | Benutzer zum Abtippen | lösen: zeigt nach der Lösung den Anmeldenamen fürs Gerät |
| `routers/dav.py:259` `DAV:owner` | Besitzer eines geteilten Buchs auf fremden Geräten | **lösen**: zeigt anderen den Benutzernamen; nach dem Umbenennen eine andere Adresse |
| `services/devices.py:150-153` `split_user` | Teil vor dem ersten `+` | **lösen**: eine Adresse mit `+` (`anna+x@example.com`) kann sich heute nicht anmelden; mit Anmelden per Adresse wird das sichtbarer |
| `services/folk.py:198-210` `people()` | Namen aller Konten für den Teilen-Dialog | harmlos (geteilt wird an die ID), aber jeder sieht die Benutzernamen aller |
| `services/birthdays.py:222`, `:240` Geburtstagsmail an `account.email` | eigene Mail der App | lösen: künftig nur an eine **bestätigte** Adresse (Lücke N8) |
| `AccountTab.tsx:377` Dateiname der Wiederherstellungscodes, `AccountsTab.tsx:88` `data-testid` | Anzeige | harmlos |
| Bücher, Freigaben, Kontakte, Etiketten, Geburtstags-Abo (Token), fremde Quellen | an der ID | harmlos |

### Lösung (bevor nexfolk erscheint)

1. **Feste DAV-Kennung je Konto ist die Konto-ID**: neue Geräte bekommen `/dav/principals/<id>/`,
   `/dav/books/<id>/<buch>/` (Entwurf Regel 6). Das Profil nennt sie, `DAV:owner` ebenso. Nichts ändert sich mehr beim
   Umbenennen.
2. **Was Geräte schon gespeichert haben** (heute nur Testgeräte auf docker-dev): Pfade mit dem Namen bleiben als
   zweiter Weg gültig. `<user>` im Pfad darf ID, aktueller Name oder ein früherer Name des **angemeldeten** Kontos sein
   (das Gerätepasswort bestimmt das Konto; ein fremder Name öffnet nichts). Antworten nennen die Pfade so, wie das
   Gerät gefragt hat, damit gespeicherte Sync-Tokens und ETags passen. Alternative (Frage 1): die Testgeräte neu
   einrichten und den Namen in Pfaden gar nicht mehr annehmen.
3. **Basic-Benutzer**: angenommen werden aktueller Name, frühere Namen, die ID und Adressen des Kontos (heutige und
   frühere, Tabelle `account_aliases` wie bei nextime vorgeschlagen). Das Gerätepasswort (80 Bit Zufall) bleibt der
   eigentliche Schlüssel. Einfachere Alternative: den Benutzer gar nicht mehr prüfen (Frage 2).
4. `split_user` trennt am **letzten** `+` und nur, wenn danach 8 Zeichen einer Buch-ID stehen.
5. Test „Bestand“ hat dafür die strikten `xfail` „ein umbenanntes Konto behält seine Adressbuchprogramme“ (je Gerät)
   und „der Besitzer eines geteilten Buchs behält seinen Principal“.

## 3. Zuordnung, Store, Wanderung, Routen

Wie nexnotes (Abschnitte 3 bis 5 dort): Store `services/konten_store.py`, `username` = `accounts.name` (Feldname
`name` bleibt), neue Spalten `email_confirmed` (Vorgabe wahr), `avatar_source`, `invites.display_name`, Tabelle
`email_changes`, nicht eindeutiger Index auf `lower(email)`, neue Routen `POST /api/auth/forgot`,
`/api/email/{token}`, Betreiber `PUT /api/accounts/{id}/name`. Eigen:

| Store | nexfolk |
|---|---|
| `set_username` | alter Name nach `account_aliases` (DAV-Pfade und Basic-Benutzer) |
| `set_email` | alte Adresse nach `account_aliases` (Basic-Benutzer) |
| `end_sessions` | Browser und App-Geräte; ob **CardDAV-Geräte** dazugehören, entscheidet der Vertrag (Lücke L7) |

| Route | Heute | Künftig |
|---|---|---|
| `GET/POST /api/devices`, `POST /api/device-setup/{code}/credentials` | `user` = Name | Feld bleibt; Wert der aktuelle Benutzername (zum Abtippen); Adresse `…/dav/` |
| `GET /api/device-setup/{code}/profile` | Principal mit Name | Principal mit ID |
| `/dav/…` | Name im Pfad, Basic mit Name oder Adresse | ID im Pfad, Name und frühere Namen als zweiter Weg; Basic mit Name, früheren Namen, ID, Adressen |

Wanderung zusätzlich: Tabelle `account_aliases` (leer). Kein Rückweg nötig (kein Release); trotzdem nur ergänzend.

## 4. Oberfläche

Wie nexnotes (Abschnitt 6 dort): gleiche Seiten und Bausteine (`AuthFrame`, `AuthField`, `Primary`, `Problem`,
`Warning`, `PasswordConfirmField`, `ProviderButtons`, `Card`, `Field`, `Avatar`, `Dialog`, `Input`, `Select`,
`Toggle`, `MenuItem`, `CopyLink`). nexfolk ist noch nicht erschienen; hier darf es gleich so aussehen wie das Vorbild.

| Bildschirm | Heute | Künftig | Sichtbar anders |
|---|---|---|---|
| **Ersteinrichtung** | Code, „Name“, „E-Mail“, Passwort zweimal | Code, Anzeigename, **Benutzername**, E-Mail, Passwort zweimal, Sprache | ein Feld mehr |
| **Anmelden** | Feld **„E-Mail“** (`name="email"`), Passwort, „Passwort vergessen?“ mit Betreiber-Satz | „Benutzername oder E-Mail“, Passwort, „Passwort vergessen?“ (mit Mailserver zur neuen Seite) | Beschriftung |
| **Passwort vergessen**, **E-Mail bestätigen** | – | neu wie nexnotes | nur mit Mailserver |
| **Einladung annehmen** | „Name“, „E-Mail“, Passwort zweimal, Anbieter | Anzeigename, **Benutzername**, E-Mail, Passwort zweimal, Anbieter | ein Feld mehr |
| **Profil** | Bild, „Name“ und „E-Mail“, Rolle | Anzeigename, **Benutzername**, E-Mail (wartend mit „Zurücknehmen“); Passwortdialog beim Ändern; unter dem Benutzernamen, wenn Geräte da sind: „Deine Adressbuchprogramme laufen weiter.“ (nexfolk-eigen, Frage 3) | Benutzername sichtbar |
| **Konten** (Betreiber) | Anzeigename, darunter `email || name` | darunter „Benutzername · E-Mail“, Menü wie nexnotes | wie nexnotes |
| **Geräte** (`folk/geraete.tsx`) | „Adresse“, „Benutzername“, „Passwort“ | unverändert; der Benutzername ist der aktuelle | nichts |

Die Seiten unter `src/folk/` sind nur deutsch; die neuen Wortlaute kommen aus dem Modul (DE/EN).

## 5. Passwort vergessen

Wie nexnotes: beide Wege, der Weg per Mail neu. Ein neues Passwort beendet Browser und App-Geräte; **CardDAV-Geräte**
heute nicht (Frage 4). Die Einladungsmail spricht noch von Notizen (`services/mailer.py:81`, `:90`), beim Umbau
mitziehen.

## 6. Test „Bestand“ (schlank)

`backend/tests/test_bestand.py` mit `backend/tests/bestand/bestand-0.1.0.sql.gz` (gebaut von `96691f0` mit
`tests/bestand/bauen.py`, Beschreibung in `bestand-0.1.0.json`). Start:

    cd backend && .venv/Scripts/python -m pytest tests/test_bestand.py -q -n 2

Konten: `betrieb` (Einrichtung mit Code, Adresse), `jonas` (Adresse aus der Einladung, Bücher „Familie“ und „Arbeit“,
**drei Geräte**: iPhone-Profil `jonas+<buch>`, DAVx5 mit dem Namen, Thunderbird mit der Adresse für ein Buch; eine
Karte, die über CardDAV vom Telefon kam), `erika-muster` (ohne Adresse, offene Sitzung, „Familie“ von Jonas lesend
geteilt, ihr Gerät sieht Jonas als Besitzer, offener Reset-Link des Betreibers), `kim`/`lou` (dieselbe Adresse,
nachgestellter Wettlauf), `robin.sso` (nur Anbieter), offene Einladung (30 Tage). Ohne zweiten Faktor, Sperren und
Löschen (gleich nexnotes, dort geprüft).

Der Test erzwingt bei jedem Laden den echten Start (`conftest.once_per_schema` übersprang ihn sonst, weil dieselbe
Datei dieselbe Schemanummer hat).

Geprüft (26 grün): Start ergänzt nur; Konten wie vorher; Anmelden mit Name (auch groß) und eindeutiger Adresse (auch
groß); falsches Passwort; Anbieter; Sitzung; offene Einladung mit dem Formular von 0.1.0; Reset-Link; **jedes Gerät**
(mit dem gespeicherten Benutzer und in Großbuchstaben): Wurzel nennt den Principal, Principal nennt das Heim, Heim
listet das Buch (beim geteilten Buch den Besitzer), das Buch liefert Karten; die Karte vom Telefon ist da; falsches
Gerätepasswort, fremdes Gerätepasswort und fremder Pfad bleiben draußen; eine doppelte Adresse meldet per Name an.

Strikte `xfail` (7): doppelte Adresse meldet keinen an (Regel 3; heute `kim` über `limit(1)`), „Passwort vergessen“ per
Mail, **ein umbenanntes Konto behält jedes Gerät** (alter Benutzer, alte Pfade; je Gerät), der Besitzer eines geteilten
Buchs behält seinen Principal. Immer grün: eine doppelte Adresse bekommt nie einen Link.

Gegen acht Mutationen geprüft, jede Rückgabecode 1 (Skript im Scratchpad `mut_nexfolk.py`):

| Mutation | rot in |
|---|---|
| DAV-Benutzer mit Groß/Klein verglichen | Geräte in Großbuchstaben |
| DAV-Benutzer nur der Name, nicht die Adresse | Thunderbird mit Adresse |
| DAV-Pfade über die Konto-ID statt den Namen | jedes Gerät (gespeicherte Pfade) |
| Start löscht die Geräte / die Freigaben der Bücher / die Sitzungen | Start ergänzt nur, Geräte, Sitzung |
| Adresse mit Groß/Klein verglichen | Anmelden mit Adresse |
| Regel 3 vorab gebaut | das strikte `xfail` wird rot, wie es soll |

Die dritte Mutation zeigt, warum Abschnitt 2 beides braucht: ID für neue Geräte **und** den Namen als zweiten Weg für
gespeicherte.

## 7. Risiken

1. **Testgeräte auf docker-dev** verlieren ihre Kontakte, wenn Pfade nur noch über die ID gehen (Frage 1).
2. **Adresse als DAV-Benutzer**: eine Adressänderung (künftig häufiger) sperrt von Hand eingerichtete Programme aus,
   ohne Aliasse.
3. Wie nexnotes: doppelte Adressen, unsichtbare Benutzernamen (hier schon in der Geräteliste sichtbar), eindeutiger
   Adressindex nie beim Start, Betreiber ohne Passwort, Link-Dauern, Fehlerkennungen.

## 8. Offene Fragen

1. Testgeräte auf docker-dev neu einrichten (dann nur ID-Pfade) oder Namen in Pfaden dauerhaft als zweiten Weg?
2. Basic-Benutzer: frühere Namen und Adressen als Aliasse, oder den Benutzer gar nicht mehr prüfen?
3. Satz „Deine Adressbuchprogramme laufen weiter“ beim Umbenennen gewünscht?
4. Soll ein neues Passwort (Reset, Passwort ändern) die CardDAV-Geräte abmelden? Heute nein.
5. Sollen Mitglieder die Benutzernamen aller anderen sehen (`people()`, `DAV:owner`), oder nur Anzeigenamen?
6. Wie nexnotes: Betreiber nur über Anbieter, Gültigkeit 1/7/30 Tage, übernommene Anbieteradresse bestätigt.

## 9. Reihenfolge beim Bau

1. DAV auf Konto-ID mit Namen als zweitem Weg, `account_aliases`, `split_user` am letzten `+`; noch ohne
   Ändern-Knopf.
2. `nexkonten` und `nexoidc` 1.1.0, Store, Spalten, Login/Setup/Einladung/Reset über das Modul.
3. Profil (Benutzername, Adresse), Betreiberaktionen, „Passwort vergessen“ per Mail; alle `xfail` weg.
4. Oberfläche wie nexnotes zeigen und abnehmen lassen; erst dann erstes Release.

## 10. Passt das Modul?

Alle Lücken und Reibungen von nexnotes gelten hier genauso (L1 Betreiber ohne Passwort: `deps.confirm_operator` mit
frischer Anbieteranmeldung; L2 Sperre am Konto und bekannter Browser; L3 Gültigkeit 1/7/30; R4 Hinweis nach
Betreiber-Link; L5 gelöschte Konten belegen 30 Tage ihren Namen; L6 übernommene Anbieteradresse; R7 Code aus `.env`;
R9 Sprache; R10 Fehlerkennungen; R11 Reset für gesperrte; R12 Anzeigename leer). Ebenso die von nextime: L7
(Protokoll-Passwörter bei `end_sessions`: hier CardDAV) und L8 (alte Namen als Alias, hier auch alte **Adressen**).
nexfolk-eigen:

| | Was nexfolk braucht | Was die Schnittstelle hergibt | Vorschlag |
|---|---|---|---|
| **N7** | DAV-Pfade und Basic-Benutzer sind **mehr als ein Anmeldename**: ein Alias muss auch URL-Pfade abdecken, und die Adresse ist ein DAV-Benutzer, **auch unbestätigt** | Vertrag: Anmelden mit Adresse nur bestätigt und eindeutig (`resolve_login`); „Geräte hängen an der ID, nie am Namen“ ohne Haken für Apps, bei denen es heute anders ist | im Vertrag festhalten: Protokoll-Anmeldungen (CalDAV, CardDAV) prüfen über das Gerätepasswort und nehmen den Benutzer nur als Hinweis; ob dort `resolve_login`-Regeln gelten (nur bestätigte, eindeutige Adressen), entscheidet das Modul für alle DAV-Apps gleich |
| **N8** | Eigene Mails der App (Geburtstagserinnerung) an `account.email` | Vertrag kennt `email_confirmed`, sagt aber nichts zu Mails außerhalb des Moduls | Satz in SCHNITTSTELLE: Mails der App gehen nur an `email_confirmed` |
| **N9** | Entsperren und Wiederherstellen eines Kontos: gelten die CardDAV-Passwörter wieder? | nichts | zusammen mit L7 entscheiden |
| **R5** | `Mail(kind=username_changed)` soll bei nexfolk sagen, dass an den Geräten nichts zu ändern ist | Modul schickt nie | App baut den Text selbst |
