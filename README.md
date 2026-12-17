# nexfolk

Contacts for families and small groups, on your own server. Several address books per person, shared with others to
read or to edit, on every phone through CardDAV, with birthdays in view.

> **Early days.** Everything below is built and in daily use; this is the first release, so keep a backup and open an
> issue when something is wrong.

![All contacts: the address books and labels on the left, the list in the middle, a contact with relations, gift ideas and labels on the right](docs/screenshots/contacts-dark.png)

*A contact from the shared book "Family": what reaches the phone on the left, what stays in nexfolk on the right
(relations, gift ideas only you see, your own labels). Birthdays coming up show in the list.*

## Screenshots

![Birthdays of the next weeks with the age, round ones standing out, a wedding anniversary in between](docs/screenshots/birthdays-light.png)

*Every birthday from the books you see on one page, with the age and anniversaries, reminded by mail or in the
browser, and as a calendar to subscribe to.*

![A contact being changed: name, numbers and address on the left, relations, account, favourite and labels on the right](docs/screenshots/editor-light.png)

*Changing a contact. The left side is what every phone understands; relations, anniversaries and everything personal
stay in nexfolk.*

![Sharing the address book "Family": the people of the server as pictures, one may edit it, one may read it, a third is added with a tap](docs/screenshots/share-dark.png)

*Share an address book with other accounts, to read or to edit: pick them by their profile pictures.*

![Setting up an iPhone: a QR code and three steps](docs/screenshots/devices-light.png)

*A device gets its own password and only the books chosen for it: the iPhone scans a QR code and installs a profile,
Android (DAVx5), Thunderbird and Outlook take the address.*

<p>
  <img src="docs/screenshots/duplicates-dark.png" alt="Duplicates: the same person in the books Work and Private, side by side, with Merge and Two different people" width="68%">
  <img src="docs/screenshots/phone-dark.png" alt="All contacts on a phone" width="28%">
</p>

*Duplicates found by the same number, mail address or name and company, merged with one click. On a phone nexfolk
installs from the browser as an app.*

The pictures show a made-up family.

## What is there

- **One container.** FastAPI and SQLite, the interface built in. The first account is the operator; it needs the
  setup code from the log or the one you set.
- **Address books, shared.** As many as you need (Private, Family, Emergency), each shared with other accounts to read
  or to edit (picked by their profile pictures, the same dialog in every nex app), and a default book for new contacts. Favourites, labels and gift ideas stay yours alone, also in
  shared books. Relations and anniversaries are kept beside the card; a birthday without a year reaches the phone as
  day and month (the way Apple writes it); a relation shows on
  both people (Ruth is Herbert's wife, so Herbert is Ruth's husband).
- **On every phone through CardDAV.** iPhone and iPad, Android with DAVx5, Thunderbird, Outlook (with the add-in
  CalDav Synchronizer), macOS Contacts. A QR code sets up the phone; each device gets its own password and the books
  chosen for it, and contacts made on a phone wait under "New from a phone" until you sort them in. A photo on a
  contact reaches the phone too, cut where you choose: move it and zoom in before it is saved.
- **Photos from your [Immich](https://immich.app).** Pick a contact's photo from your own Immich with a key of your
  own: the dialog opens at the person of the same name, and the crop starts around the face Immich found. The photo
  is copied into the contact and stays when Immich is gone. Off until the operator names the one address of Immich.
- **Move from iCloud, Google or another CardDAV server, or read along.** Once, with "fetch new ones" and "back to …"
  later (the password saved encrypted; only what changed at the source since is offered, your own changes stay), or
  read along with changes written back. vCard files in and out at any time. A server in the local network
  (LAN, VPN) is asked only once the operator allows it.
- **Birthdays and anniversaries** on one page, as a reminder by mail or in the browser, and as a calendar
  subscription.
- **Address labels as PDF** for common label sheets, one label per household, starting at the first free label of a
  sheet already used.
- **Everyday.** Search over names, numbers (with or without spaces), mail addresses, places and labels (Ctrl K);
  duplicates found and merged; a trash that keeps deleted contacts for 30 days.
- **Connected with the other nex apps** with one click and one consent:
  [nextime](https://github.com/DerKezorm/nextime) reads birthdays and the people of events,
  [nexmail](https://github.com/DerKezorm/nexmail) reads and changes contacts,
  [nexdiary](https://github.com/DerKezorm/nexdiary) reads the people of entries,
  [nexnotes](https://github.com/DerKezorm/nexnotes) reads business cards to show a contact in a note (name, company,
  phone, mail, picture, nothing else), and a contact shows what
  [nextasks](https://github.com/DerKezorm/nextasks), [nextime](https://github.com/DerKezorm/nextime),
  [nexmail](https://github.com/DerKezorm/nexmail) and [nexpaper](https://github.com/DerKezorm/nexpaper) hold about
  the person. You choose which books an app sees.
- **Accounts.** Usernames, invitations, roles, blocking, deleting with 30 days to bring an account back, a second
  factor (TOTP), passkeys, a new password by a link in a mail, sign-in through OpenID Connect providers such as
  authentik or Pocket ID.
- **Operation.** Backups on a schedule and by hand, restore with a check of what comes, changes and goes; a log with
  four levels; system mail through the operator's mail server; "Ready for the internet?" checks HTTPS, the second
  factor, the brake on guessing, cookies and the proxy. Only the operator sees when a new version is out.
- **For programs.** A REST API with keys per person, each key with its own rights, and an MCP server for AI
  assistants. The operator decides who may use them.
- **Languages and appearance.** German, English and French, more as files from the operator; light, dark or like the device,
  kept with the account on every device.

## Start

```yaml
services:
  nexfolk:
    image: ghcr.io/derkezorm/nexfolk:latest
    container_name: nexfolk
    restart: unless-stopped
    ports:
      - "8660:8000"
    volumes:
      - ./data:/data
    environment:
      PUID: 1000
      PGID: 1000
      TZ: Europe/Berlin
```

Then `docker compose up -d`. Images for `linux/amd64` and `linux/arm64` are on the GitHub Container Registry and on
Docker Hub (`derkezorm/nexfolk`), one tag per release (`0.10.0`) and `latest`. The [docker-compose.yml](docker-compose.yml)
in this repository has the same service with every option explained.

Open `http://<your-host>:8660` and create the first account: it becomes the operator and needs the setup code from the
log (`docker logs nexfolk`), or the one set in `NEXFOLK_SETUP_TOKEN` (16 characters at least). Further accounts come
by invitation. People sign in with their username or their email; a forgotten password goes by mail when a mail server
is set up, otherwise the operator makes a link under Accounts.

Phones connect only over HTTPS: put nexfolk behind a reverse proxy that ends TLS, name it in
`NEXFOLK_TRUSTED_PROXIES`, and set the public address (`NEXFOLK_PUBLIC_URL` or Settings › Server › Sign-in).

Locked out as the operator? A link to set a new password comes from inside the container:

```
docker exec -u nexfolk nexfolk python -m app.emergency reset-link <username or email>
```

## Phones and programs

Each device gets its own password under **Settings › On iPhone and more › Add device**. The password works only for
the address books, never for signing in to nexfolk, and is shown once. Address book programs sign in with it; their
addresses hang on a fixed name of the account, so renaming an account, a new password or "sign out everywhere" leaves
them syncing.

- **iPhone and iPad:** scan the QR code, "Download profile", then install it under Settings. It adds a contacts
  account for each address book; under Settings › Apps › Contacts › Default Account you choose where new contacts
  from the phone go. Set `NEXFOLK_PROFILE_CERT_FILE` and `NEXFOLK_PROFILE_KEY_FILE` (the web server's certificate
  will do) and iOS shows the profile as verified.
- **Android:** install DAVx5, add an account "with URL and user name" and type the address, user name and device
  password nexfolk shows. Every address book becomes an account of its own in DAVx5.
- **Thunderbird:** Address Book › New Address Book › Add CardDAV Address Book, with the same address, user name and
  device password.
- **Outlook on Windows:** the free add-in CalDav Synchronizer, with the same address, user name and device password.

The address is `https://<your nexfolk>/dav/`; Settings › On iPhone and more shows it with the user name to copy.

## Settings

| Variable | Meaning |
|---|---|
| `NEXFOLK_DATA_DIR` | Database, photos, backups, logs, added languages. In the container `/data`. A local disk, never a network share. |
| `NEXFOLK_SETUP_TOKEN` | The code the first account needs, at least 16 characters. Without it nexfolk makes one at every start until it is set up and writes it to the log. |
| `NEXFOLK_SECOND_FACTOR_OFF` | Emergency only: `true` asks nobody for a second factor (passkey or code) until it is removed. The log warns, and the account pages say so, while it is set. |
| `NEXFOLK_PUBLIC_URL` | The address people reach nexfolk under (invitation links, phone setup, the providers' redirect). Can also be set in the interface, which wins. |
| `NEXFOLK_TRUSTED_PROXIES` | Addresses or networks of reverse proxies whose `X-Forwarded-For` and `X-Forwarded-Proto` count. |
| `NEXFOLK_OPERATOR_NETWORKS` | Networks the operator's settings may be changed from. Empty: from anywhere. |
| `NEXFOLK_SECRET_KEY` | The key for the server's own secrets. Empty: a random one in the data folder. |
| `NEXFOLK_LOG_LEVEL` | Overrides the log level set in the interface: `quiet`, `normal`, `detailed`, `trace`. |
| `NEXFOLK_PROFILE_CERT_FILE`, `NEXFOLK_PROFILE_KEY_FILE` | Certificate (with its chain) and key the iPhone profile is signed with, read anew for every profile. Empty: the profile goes out unsigned. |
| `NEXFOLK_DAV_ALLOW_HTTP` | `true` lets the address book account answer over plain HTTP too. For development only. |
| `NEXFOLK_COOKIE_SUFFIX` | Keeps the sign-ins of two instances on one host apart. |
| `NEXFOLK_API_DOCS` | `true` serves `/api/docs` and `/api/openapi.json`. |
| `TZ` | The server's time zone; backups and reminders run in it. |
| `PUID`, `PGID` | Who owns the files in the data folder. |

A variable with a wrong value stops the start with a line in the log that names it and the values it takes.

## Development

```sh
cd backend && python -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
NEXFOLK_DATA_DIR=../data .venv/bin/uvicorn app.main:app --port 8660
cd frontend && npm ci && npm run dev
```

Checks: `pytest -q -n 4` and `ruff check .` in `backend`, `npx vitest run`, `npm run lint` and `npm run build` in
`frontend`.

## Licence

AGPL-3.0, see `LICENSE`. What nexfolk ships or depends on, with its licence, is listed in
[THIRD-PARTY.md](THIRD-PARTY.md).
