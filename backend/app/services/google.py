"""Google as a source ("Aus Google"): the operator's project in the Google Cloud, accounts connecting their Google
account with "Mit Google anmelden", and the contacts over Google's CardDAV interface with the account's token instead
of a password, moved or read along like those of iCloud.

The operator enters the client ID and the client secret of the project (``/api/server/google``); the secret is sealed
with the server's key and never goes back to a page, which learns only that it is set. Google sends the browser back to
``CALLBACK_PATH`` under the public address. An account connects one or more Google accounts (the private one, the
company's): the refresh token Google gives is kept sealed in ``google_logins``, because Google has no password to ask
again for "Neue holen" and "Zurück", and it goes (at Google too) when the account disconnects ("Trennen"). Access
tokens live only in memory, an hour at most.

Every call to Google goes through ``httpx`` with ``transport``, which the tests replace by a fake Google.
"""

from __future__ import annotations

import base64
import hashlib
import logging
import re
import secrets
import threading
import time
from typing import Any
from urllib.parse import quote, urlencode

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..errors import error
from ..models import Account
from ..models_folk import AddressBook, GoogleLogin, MoveOrigin
from ..security import decrypt_secret, encrypt_secret
from . import folk, moving, readalong, settings_service, sources

logger = logging.getLogger("nexfolk.google")

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
#: Where the search for a Google account's address books starts: its principal. The one book is ``lists/default/``.
CARDDAV_URL = "https://www.googleapis.com/carddav/v1/principals/{email}/"
CARDDAV_SCOPE = "https://www.googleapis.com/auth/carddav"
SCOPES = f"openid email {CARDDAV_SCOPE}"
CALLBACK_PATH = "/api/google/callback"
#: The tests' fake Google (token, user info and CardDAV).
transport: httpx.BaseTransport | None = None
TIMEOUT = httpx.Timeout(20.0, connect=10.0)
#: How long a started "Mit Google anmelden" may take.
STATE_SECONDS = 600
#: Where the browser comes back to when the page named no place of its own.
HOME = "/settings/books"
_PAGE = re.compile(r"^/[A-Za-z0-9/_-]{0,200}$")

_states: dict[str, dict[str, Any]] = {}
_tokens: dict[int, tuple[str, float]] = {}
_lock = threading.Lock()


def forget() -> None:
    with _lock:
        _states.clear()
        _tokens.clear()


def _http() -> httpx.Client:
    return httpx.Client(transport=transport, timeout=TIMEOUT, trust_env=False, follow_redirects=False)


# ---- The operator's project -----------------------------------------------------------------------------------------


def _client_id(db: Session) -> str:
    return str(settings_service.get(db, "google_client_id") or "")


def _client_secret(db: Session) -> str:
    return decrypt_secret(str(settings_service.get(db, "google_client_secret_enc") or ""), "google-client")


def ready(db: Session) -> bool:
    """A project is entered: accounts may connect Google."""
    return bool(_client_id(db)) and bool(_client_secret(db))


def redirect_uri(db: Session, base: str) -> str:
    """The address Google sends the browser back to: the one people reach nexfolk at from outside."""
    return (settings_service.public_url(db) or base.rstrip("/")) + CALLBACK_PATH


def members(db: Session) -> int:
    return int(db.scalar(select(func.count(func.distinct(GoogleLogin.account_id)))) or 0)


def setup_view(db: Session, base: str) -> dict[str, Any]:
    redirect = redirect_uri(db, base)
    stored = str(settings_service.get(db, "google_redirect") or "")
    return {
        "client_id": _client_id(db),
        "secret_set": bool(_client_secret(db)),
        "redirect_uri": redirect,
        "ready": ready(db),
        "members": members(db),
        # Moved or restored elsewhere: the address entered at Google is another one.
        "redirect_changed": bool(stored) and stored != redirect,
    }


def _check_client(client_id: str, client_secret: str, redirect: str) -> None:
    """A code that cannot be right, exchanged at Google: ``invalid_grant`` means ID and secret fit, ``invalid_client``
    names the value that does not."""
    try:
        with _http() as client:
            answer = client.post(
                TOKEN_URL,
                data={
                    "grant_type": "authorization_code",
                    "code": "nexfolk-check",
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "redirect_uri": redirect,
                },
            )
    except httpx.HTTPError:
        raise error("google_unreachable", "Google does not answer. Try again in a moment.", 502) from None
    try:
        body = answer.json()
    except ValueError:
        body = {}
    code = str(body.get("error", "")) if isinstance(body, dict) else ""
    if code in ("invalid_grant", "invalid_request") and answer.status_code < 500:
        return
    if code == "invalid_client" or answer.status_code == 401:
        described = str(body.get("error_description", "")).lower() if isinstance(body, dict) else ""
        if "not found" in described or "deleted" in described:
            raise error("google_client_id_wrong", "Google does not know this client ID.", 422, field="client_id")
        raise error(
            "google_secret_wrong", "The client secret does not fit this client ID.", 422, field="client_secret"
        )
    if answer.status_code >= 500:
        raise error("google_unreachable", "Google does not answer. Try again in a moment.", 502)


def save_setup(db: Session, base: str, *, client_id: str, client_secret: str, confirm: bool) -> dict[str, Any]:
    """The project's client ID and secret, checked at Google first. An empty secret keeps the one entered before."""
    client_id = "".join((client_id or "").split())
    client_secret = "".join((client_secret or "").split())
    if not client_id:
        raise error("google_client_id_missing", "Enter the client ID.", 422, field="client_id")
    if not client_id.endswith(".apps.googleusercontent.com"):
        raise error("google_client_id_wrong", "Google does not know this client ID.", 422, field="client_id")
    before_id = _client_id(db)
    if not client_secret and before_id == client_id:
        client_secret = _client_secret(db)
    if not client_secret:
        raise error("google_secret_missing", "Enter the client secret.", 422, field="client_secret")
    changed = client_id != before_id or client_secret != _client_secret(db)
    connected = members(db)
    if changed and before_id and connected and not confirm:
        # The tokens belong to the project: with another one, every account connects Google anew.
        raise error(
            "google_change_needs_confirm", "Every account has to connect Google again after this.", 409,
            count=connected,
        )
    redirect = redirect_uri(db, base)
    _check_client(client_id, client_secret, redirect)
    settings_service.save(
        db,
        {
            "google_client_id": client_id,
            "google_client_secret_enc": encrypt_secret(client_secret, "google-client"),
            "google_redirect": redirect,
        },
        commit=False,
    )
    if changed and before_id:
        _drop_all(db)
    db.commit()
    logger.info("Google project saved changed=%s accounts=%s", changed, connected)
    return setup_view(db, base)


def remove_setup(db: Session, base: str, *, confirm: bool) -> dict[str, Any]:
    connected = members(db)
    if connected and not confirm:
        raise error(
            "google_change_needs_confirm", "Every account has to connect Google again after this.", 409,
            count=connected,
        )
    settings_service.save(
        db, {"google_client_id": "", "google_client_secret_enc": "", "google_redirect": ""}, commit=False
    )
    _drop_all(db)
    db.commit()
    logger.info("Google project removed accounts=%s", connected)
    return setup_view(db, base)


def _drop_all(db: Session) -> None:
    for login in db.scalars(select(GoogleLogin)):
        db.delete(login)
    forget()


# ---- An account connects ("Mit Google anmelden") ---------------------------------------------------------------------


def page_of(back: str) -> str:
    """The page the browser returns to: one of nexfolk's own paths, never another site."""
    return back if _PAGE.match(back or "") and "//" not in back else HOME


def start(db: Session, account: Account, base: str, back: str) -> str:
    """The address at Google the browser goes to; the answer comes back to ``CALLBACK_PATH``."""
    if not ready(db):
        raise error("google_not_ready", "Google is not set up on this server.", 409)
    verifier = secrets.token_urlsafe(48)
    state = secrets.token_urlsafe(24)
    redirect = redirect_uri(db, base)
    with _lock:
        now = time.monotonic()
        for key in [key for key, value in _states.items() if value["until"] < now]:
            _states.pop(key, None)
        _states[state] = {
            "account": account.id,
            "verifier": verifier,
            "until": now + STATE_SECONDS,
            "redirect": redirect,
            "back": page_of(back),
        }
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    query = {
        "client_id": _client_id(db),
        "redirect_uri": redirect,
        "response_type": "code",
        "scope": SCOPES,
        "access_type": "offline",
        "prompt": "consent select_account",
        "include_granted_scopes": "true",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    return AUTH_URL + "?" + urlencode(query)


def _post_token(db: Session, data: dict[str, str]) -> dict[str, Any]:
    """A request to Google's token address. Refused (a code that is used up, a token taken back): ``google_expired``."""
    data = {**data, "client_id": _client_id(db), "client_secret": _client_secret(db)}
    try:
        with _http() as client:
            answer = client.post(TOKEN_URL, data=data)
    except httpx.HTTPError as exc:
        raise sources.SourceError("google_unreachable", "Google does not answer. Try again in a moment.") from exc
    try:
        body = answer.json()
    except ValueError:
        body = None
    if answer.status_code >= 500 or answer.status_code == 429 or not isinstance(body, dict):
        raise sources.SourceError("google_unreachable", "Google does not answer. Try again in a moment.")
    if answer.status_code >= 400:
        raise sources.SourceError("google_expired", "Google no longer accepts the sign-in. Connect Google again.", 409)
    return body


def callback(db: Session, account: Account, *, code: str, state: str, problem: str) -> str:
    """Where the browser goes after Google: back to the page it came from, with the Google account to choose books
    from (``?google=<id>``) or with why nothing was connected (``denied``, ``expired``, ``failed``)."""
    with _lock:
        started = _states.pop(state, None)
    if started is None or started["account"] != account.id or started["until"] < time.monotonic():
        return HOME + "?google=expired"
    page = started["back"]
    if problem or not code:
        return page + "?google=denied"
    try:
        grant = _post_token(
            db,
            {
                "grant_type": "authorization_code",
                "code": code,
                "code_verifier": started["verifier"],
                "redirect_uri": started["redirect"],
            },
        )
    except sources.SourceError:
        return page + "?google=failed"
    if CARDDAV_SCOPE not in str(grant.get("scope", "")).split():
        # Signed in, but the contacts not granted (a box left empty on Google's page): nothing works without them.
        return page + "?google=denied"
    token = str(grant.get("access_token", ""))
    try:
        with _http() as client:
            answer = client.get(USERINFO_URL, headers={"Authorization": f"Bearer {token}"})
        email = str(answer.json().get("email", "")).strip().lower()
    except (httpx.HTTPError, ValueError, AttributeError):
        return page + "?google=failed"
    refresh = str(grant.get("refresh_token", ""))
    if not email or "/" in email:
        return page + "?google=failed"
    login = db.scalar(select(GoogleLogin).where(GoogleLogin.account_id == account.id, GoogleLogin.email == email))
    if login is None:
        if not refresh:
            return page + "?google=failed"
        login = GoogleLogin(account_id=account.id, email=email, token_enc="")
        db.add(login)
        db.flush()
    if refresh:
        login.token_enc = encrypt_secret(refresh, _place(login))
    db.commit()
    _remember(login.id, token, grant)
    logger.info("Google connected login=%s", login.id)
    return page + f"?google={login.id}"


def _place(login: GoogleLogin) -> str:
    return f"google-login:{login.id}"


def _remember(login_id: int, token: str, grant: dict[str, Any]) -> None:
    if token:
        try:
            lives = max(60, int(grant.get("expires_in", 3600) or 3600))
        except (TypeError, ValueError):
            lives = 3600
        with _lock:
            _tokens[login_id] = (token, time.monotonic() + lives - 60)


def logins(db: Session, account: Account) -> list[dict[str, Any]]:
    rows = db.scalars(select(GoogleLogin).where(GoogleLogin.account_id == account.id).order_by(GoogleLogin.email))
    return [
        {
            "id": row.id,
            "email": row.email,
            "connected_at": row.connected_at.isoformat(),
            # What "Trennen" asks about: the books read along through this Google account.
            "read_along": [{"id": book.id, "name": book.name} for book in _books_read_along(db, account, row.email)],
        }
        for row in rows
    ]


def _books_read_along(db: Session, account: Account, email: str) -> list[AddressBook]:
    from ..models_folk import SourceLink

    return list(
        db.scalars(
            select(AddressBook)
            .join(SourceLink, SourceLink.book_id == AddressBook.id)
            .where(
                AddressBook.owner_id == account.id,
                SourceLink.kind == "google",
                SourceLink.user == email,
            )
            .order_by(AddressBook.name)
        )
    )


def _keep_as_own(db: Session, book: AddressBook) -> None:
    """A book read along becomes nexfolk's own: its contacts stay as they are, nothing goes back to Google any more,
    and from now on it reaches phones like any other book."""
    from ..models_folk import Contact, RemoteDelete, SourceLink

    for link in db.scalars(select(SourceLink).where(SourceLink.book_id == book.id)):
        db.delete(link)
    for gone in db.scalars(select(RemoteDelete).where(RemoteDelete.book_id == book.id)):
        db.delete(gone)
    for contact in db.scalars(select(Contact).where(Contact.book_id == book.id)):
        contact.remote_href, contact.remote_etag, contact.remote_dirty = "", "", False
    book.source_kind = ""
    book.source_write = True
    book.origin = sources.stamp("Aus Google mitgelesen, eigenes Adressbuch seit")


def login_of(db: Session, account: Account, login_id: int) -> GoogleLogin:
    login = db.get(GoogleLogin, login_id)
    if login is None or login.account_id != account.id:
        raise error("not_found", "Not found.", 404)
    return login


def disconnect(db: Session, account: Account, login_id: int, books: str = "pause") -> None:
    """"Trennen": the token goes, here and at Google. Books moved from it stay. Books read along through it, by
    ``books``: ``keep`` makes them nexfolk's own, ``remove`` deletes them from nexfolk (at Google they stay), ``pause``
    lets them stand still until the same Google account is connected again (what an older page asked for)."""
    login = login_of(db, account, login_id)
    for book in _books_read_along(db, account, login.email):
        if books == "keep":
            _keep_as_own(db, book)
        elif books == "remove":
            folk.delete_book(db, account, book.id)
    db.commit()
    refresh = decrypt_secret(login.token_enc, _place(login))
    with _lock:
        _tokens.pop(login.id, None)
    db.delete(login)
    db.commit()
    if refresh:
        try:
            with _http() as client:
                client.post(REVOKE_URL, data={"token": refresh})
        except httpx.HTTPError:
            pass  # Taken back here is what counts; Google forgets an unused token by itself.
    logger.info("Google disconnected login=%s books=%s", login_id, books)


# ---- CardDAV with the token ------------------------------------------------------------------------------------------


def _access_token(db: Session, login: GoogleLogin, fresh: bool) -> str:
    with _lock:
        known = _tokens.get(login.id)
    if known is not None and known[1] > time.monotonic() and not fresh:
        return known[0]
    refresh = decrypt_secret(login.token_enc, _place(login))
    if not refresh:
        raise sources.SourceError("google_expired", "Google no longer accepts the sign-in. Connect Google again.", 409)
    grant = _post_token(db, {"grant_type": "refresh_token", "refresh_token": refresh})
    token = str(grant.get("access_token", ""))
    if not token:
        raise sources.SourceError("google_expired", "Google no longer accepts the sign-in. Connect Google again.", 409)
    _remember(login.id, token, grant)
    return token


def _login_by_email(db: Session, account_id: int, email: str) -> GoogleLogin:
    login = db.scalar(
        select(GoogleLogin).where(GoogleLogin.account_id == account_id, GoogleLogin.email == email.strip().lower())
    )
    if login is None:
        raise sources.SourceError(
            "google_not_connected", "This Google account is not connected. Connect it again.", 409
        )
    return login


def client(db: Session, account_id: int, email: str) -> httpx.Client:
    """The CardDAV connection for the account's Google account ``email``, with its token (``sources.client_for``)."""
    if not ready(db):
        raise sources.SourceError("google_not_ready", "Google is not set up on this server.", 409)
    login = _login_by_email(db, account_id, email)
    login_id = login.id

    def token(fresh: bool) -> str:
        # Asked anew each time: disconnected meanwhile, the connection stops here.
        row = db.get(GoogleLogin, login_id)
        if row is None:
            raise sources.SourceError(
                "google_not_connected", "This Google account is not connected. Connect it again.", 409
            )
        return _access_token(db, row, fresh)

    return sources._client(login.email, "", bearer=token, transport=transport)


def root(email: str) -> str:
    return CARDDAV_URL.format(email=quote(email, safe="@"))


def _name(remote: sources.RemoteBook) -> str:
    # Google's one book is "default" (or carries no name): in nexfolk it is "Google".
    return "Google" if remote.name.strip().lower() in ("", "default", "contacts", "my contacts") else remote.name


def find_books(db: Session, account: Account, login_id: int) -> list[sources.RemoteBook]:
    login = login_of(db, account, login_id)
    with client(db, account.id, login.email) as connection:
        found = sources._find(connection, root(login.email))
    return [sources.RemoteBook(book.url, _name(book)) for book in found]


def _chosen(db: Session, account: Account, login: GoogleLogin, book_urls: list[str]) -> list[sources.RemoteBook]:
    found = {book.url: book for book in find_books(db, account, login.id)}
    out = []
    for url in book_urls:
        book = found.get(url)
        if book is None:
            raise sources.SourceError("source_book_missing", "This address book is not there any more.", 422)
        out.append(book)
    return out


def move(
    db: Session, account: Account, login_id: int, book_urls: list[str]
) -> list[tuple[AddressBook, sources.Imported]]:
    """The chosen books of the Google account, each once into a new book of nexfolk; the move remembers the Google
    account (``MoveOrigin`` of kind ``google``), so that "Neue holen" and "Zurück" know whom to ask."""
    login = login_of(db, account, login_id)
    chosen = _chosen(db, account, login, book_urls)
    fetched = []
    with client(db, account.id, login.email) as connection:
        for remote in chosen:
            fetched.append((remote, sources.fetch_cards(connection, remote.url)))
    out = []
    for remote, cards in fetched:
        book = folk.create_book(db, account, remote.name, "#4a6491")
        book.origin = sources.stamp("Aus Google umgezogen")
        moving.remember(db, book, "google", root(login.email), login.email, remote.url, cards)
        db.commit()
        out.append((book, sources.import_cards(db, account, book, cards)))
    logger.info("Moved from Google login=%s books=%d", login.id, len(out))
    return out


def read_along(db: Session, account: Account, login_id: int, book_urls: list[str], write: bool) -> list[AddressBook]:
    """The chosen books read along: Google stays the source, the token is the Google account's (no password kept)."""
    login = login_of(db, account, login_id)
    chosen = _chosen(db, account, login, book_urls)
    return [
        readalong.connect(db, account, "google", root(login.email), login.email, "", remote, write)
        for remote in chosen
    ]


def moved_origin(db: Session, account: Account, book_id: str) -> MoveOrigin:
    """The origin of a book the account moved from Google."""
    _, origin = moving.origin_of(db, account, book_id)
    if origin.kind != "google":
        raise error("not_moved", "This address book was not moved from Google.", 404)
    return origin
