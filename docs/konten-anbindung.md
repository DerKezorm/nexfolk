# Anbindung des Kontenmoduls (`nexkonten`) an nexfolk

Stand 24.11.2026, Zweig `konten` (ab `main` `96691f0`, Fassung 0.1.0, kein Release). Vorbereitung, noch nichts
angebunden. Maßgeblich sind der Entwurf in nexlore (`Development/nexapps/Baupläne/Entwurf Konten, Einrichtung und
Anmeldung.md`: „nexfolk von Anfang an nach diesem Entwurf“, Regel 6 „nexfolk (CardDAV) von Anfang an mit ID“) und
`bauplaene/konten/SCHNITTSTELLE.md` (Zweig `konten`, 0.1.0).

Die Kontologik von nexfolk ist **eine Abschrift von nexnotes 1.0.1** (`services/accounts.py`, `oidc_store.py`,
`routers/auth.py`, `invites.py`, `accounts.py`, `totp.py`, `security.py`, `db.py`, Frontend `AuthPages.tsx`,
`AccountTab.tsx`, `AccountsTab.tsx`; per `diff` geprüft, nur Namen und Texte anders). Alles, was im Plan von nexnotes
(`nexnotes/docs/konten-anbindung.md`, Zweig `konten`) zu Datenmodell, Store, Wanderung, Routen, Oberfläche und
„Passwort vergessen“ steht, gilt hier genauso und wird nicht wiederholt. **Das Eigene ist CardDAV**: Der Benutzername
steckt im Anmeldenamen jedes Geräts, in jedem DAV-Pfad und im iPhone-Profil. Heute sperrt ein Umbenennen jedes
eingerichtete Gerät aus.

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
