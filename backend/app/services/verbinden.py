"""Connections with other nex apps: nexfolk's side of the shared module ``vendor/nexverbinden`` (verbinden 0.3.0).

nexfolk grants ``birthdays.read``, ``people.read``, ``contacts.read``, ``contacts.write`` (catalog V2/V5) and, since
verbinden 0.3.0 (V64), ``cards.read`` for nexnotes (business cards for a contact in a note), and, since verbinden 0.1.13
(V49 to V53), uses one narrow purpose about a person at nextime, nextasks, nexmail and nexpaper for the card "In den
anderen Apps" (``services/elsewhere.py``). Its partners read here: nextime (birthdays and contacts, "Teilnehmer aus
Kontakten"), nexmail (contacts, read and change) and nexdiary (contacts, "Personen im Eintrag") and nexnotes (business
cards, "Einfügen › Kontakt"). The areas a partner may reach are address books (V16: chosen on the consent page, or in
nexfolk's card before the click). What a connection opens are nexfolk's routes under ``/api/v1`` (``routers/v1.py``);
each asks ``nexverbinden.require`` for its purpose.

Older ways stay as they are (V1 8a): the birthday calendar's secret address and the device passwords for CardDAV keep
working for nextime, nexmail and every phone; they are no connections of the module and appear in their own cards.
nexfolk made no connection with a key typed in by hand, so ``legacy`` is empty and ``forget_legacy`` has nothing to
end (verbinden 0.2.0, B9). An API key of nexfolk that a partner
typed in by hand ends itself after a new connection (``retire_key``).
"""

from __future__ import annotations

import hashlib
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .. import __version__
from ..models import TOKEN_API, ApiToken
from ..models import Account as AccountRow
from ..models_verbinden import (
    AppConnection,
    AppConnectionCode,
    AppConnectionPending,
    AppConnectionSpent,
    AppConnectionWaiting,
)
from ..security import decrypt_secret, encrypt_secret
from ..vendor import nexverbinden
from ..vendor.nexverbinden import Code, Connection, Legacy, Pending, Waiting
from . import folk, settings_service

CONFIG = nexverbinden.AppConfig(
    app_name="nexfolk",
    version=__version__,
    access_prefix="nfv_",
    refresh_prefix="nfvr_",
    code_prefix="nfvo_",
    # V20: every partner of nexfolk has a use here (CardDAV and contacts for nexmail, the birthday calendar and
    # participants for nextime, people for nexdiary; since 0.1.13 "In den anderen Apps" asks nextime, nextasks,
    # nexmail and nexpaper about the contact looked at; since verbinden 0.3.0 nexnotes reads business cards for a
    # contact in a note, V64; since verbinden 0.4.0 nexcanvas reads them for a contact as a card on a board, V65).
    in_use=("nextime", "nexmail", "nexdiary", "nextasks", "nexpaper", "nexnotes", "nexcanvas"),
)

#: The module's settings under nexfolk's names: the switch "Verbindungen mit anderen nex-Apps" (``None``: on, V1 7a),
#: the addresses of the other nex apps the operator typed in (V1 1b) and, since verbinden 0.2.0 (B16, V58), the
#: addresses another nex app passed on, kept as suggestions for the operator.
SETTINGS = {"connections": "nex_connections", "addresses": "nex_addresses", "suggestions": "nex_suggestions"}
#: Sealing context, so that a sealed token of a connection is never mistaken for another secret of nexfolk.
SEAL = "nexverbinden"


def _aware(moment: datetime | None) -> datetime | None:
    if moment is None:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


class VerbindenStore:
    """``nexverbinden.Store`` over nexfolk's tables (``models_verbinden.py``), inside one session."""

    def __init__(self, db: Session) -> None:
        self.db = db

    # --- connections ---------------------------------------------------------------------------------------------

    @staticmethod
    def _connection(row: AppConnection | None) -> Connection | None:
        if row is None:
            return None
        return Connection(
            id=row.id, account_id=row.account_id, partner=row.partner, partner_base=row.partner_base,
            partner_account=row.partner_account, uses=tuple(row.uses or ()), grants=tuple(row.grants or ()),
            areas_granted=list(row.areas_granted) if row.areas_granted is not None else None,
            areas_used=list(row.areas_used) if row.areas_used is not None else None, held=row.held,
            issued_access_hash=row.issued_access_hash, issued_refresh_hash=row.issued_refresh_hash,
            issued_access_expires=_aware(row.issued_access_expires) or datetime.now(UTC),
            created_at=_aware(row.created_at) or datetime.now(UTC), used_at=_aware(row.used_at),
            ok_at=_aware(row.ok_at), state=row.state, stale_since=_aware(row.stale_since), problem=row.problem,
            partner_version=row.partner_version or "",
        )

    def connections(self, account_id: Any) -> list[Connection]:
        rows = self.db.scalars(select(AppConnection).where(AppConnection.account_id == int(account_id))
                               .order_by(AppConnection.partner))
        return [found for row in rows if (found := self._connection(row)) is not None]

    def connection(self, account_id: Any, partner: str) -> Connection | None:
        return self._connection(self.db.scalar(select(AppConnection).where(
            AppConnection.account_id == int(account_id), AppConnection.partner == partner)))

    def by_issued_access(self, token_hash: str) -> Connection | None:
        return self._connection(self.db.scalar(select(AppConnection).where(
            AppConnection.issued_access_hash == token_hash)))

    def by_issued_refresh(self, token_hash: str) -> Connection | None:
        return self._connection(self.db.scalar(select(AppConnection).where(
            AppConnection.issued_refresh_hash == token_hash)))

    def save(self, connection: Connection) -> None:
        row = self.db.get(AppConnection, connection.id)
        if row is None:
            row = AppConnection(id=connection.id)
            self.db.add(row)
        row.account_id = int(connection.account_id)
        row.partner, row.partner_base, row.partner_account = (connection.partner, connection.partner_base,
                                                              connection.partner_account)
        row.uses, row.grants = list(connection.uses), list(connection.grants)
        row.areas_granted, row.areas_used = connection.areas_granted, connection.areas_used
        row.held = connection.held
        row.issued_access_hash, row.issued_refresh_hash = connection.issued_access_hash, connection.issued_refresh_hash
        row.issued_access_expires, row.created_at = connection.issued_access_expires, connection.created_at
        row.used_at, row.ok_at, row.state = connection.used_at, connection.ok_at, connection.state
        row.stale_since, row.problem, row.partner_version = (connection.stale_since, connection.problem,
                                                             connection.partner_version)
        self.db.flush()

    def remove(self, connection_id: str) -> None:
        self.db.execute(delete(AppConnection).where(AppConnection.id == connection_id))
        self.db.execute(delete(AppConnectionSpent).where(AppConnectionSpent.connection_id == connection_id))
        self.db.flush()

    # --- started connections and codes ----------------------------------------------------------------------------

    def add_pending(self, pending: Pending) -> None:
        self.db.add(AppConnectionPending(
            state_hash=pending.state_hash, account_id=int(pending.account_id), partner=pending.partner,
            partner_base=pending.partner_base, verifier=pending.verifier, areas_granted=pending.areas_granted,
            created_at=pending.created_at))
        self.db.flush()

    def take_pending(self, state_hash: str) -> Pending | None:
        row = self.db.get(AppConnectionPending, state_hash)
        if row is None:
            return None
        found = Pending(state_hash=row.state_hash, account_id=row.account_id, partner=row.partner,
                        partner_base=row.partner_base, verifier=row.verifier,
                        areas_granted=list(row.areas_granted) if row.areas_granted is not None else None,
                        created_at=_aware(row.created_at) or datetime.now(UTC))
        self.db.delete(row)
        self.db.flush()
        return found

    def add_code(self, code: Code) -> None:
        self.db.add(AppConnectionCode(
            code_hash=code.code_hash, account_id=int(code.account_id), partner=code.partner,
            partner_base=code.partner_base, redirect_uri=code.redirect_uri, challenge=code.challenge,
            areas_granted=code.areas_granted, expires_at=code.expires_at))
        self.db.flush()

    def take_code(self, code_hash: str) -> Code | None:
        row = self.db.get(AppConnectionCode, code_hash)
        if row is None:
            return None
        found = Code(code_hash=row.code_hash, account_id=row.account_id, partner=row.partner,
                     partner_base=row.partner_base, redirect_uri=row.redirect_uri, challenge=row.challenge,
                     areas_granted=list(row.areas_granted) if row.areas_granted is not None else None,
                     expires_at=_aware(row.expires_at) or datetime.now(UTC))
        self.db.delete(row)
        self.db.flush()
        return found

    # --- spent ------------------------------------------------------------------------------------------------------

    def spend(self, connection_id: str, token_hash: str, keep: int) -> None:
        at = int(self.db.scalar(select(func.coalesce(func.max(AppConnectionSpent.at), 0))) or 0) + 1
        self.db.merge(AppConnectionSpent(token_hash=token_hash, connection_id=connection_id, at=at))
        self.db.flush()
        kept = select(AppConnectionSpent.at).where(AppConnectionSpent.connection_id == connection_id).order_by(
            AppConnectionSpent.at.desc()).limit(keep)
        self.db.execute(delete(AppConnectionSpent).where(AppConnectionSpent.connection_id == connection_id,
                                                         AppConnectionSpent.at.not_in(kept)))

    def spent_by(self, token_hash: str) -> str | None:
        row = self.db.get(AppConnectionSpent, token_hash)
        return None if row is None else row.connection_id

    # --- waiting revocations ----------------------------------------------------------------------------------------

    def revoke_later(self, account_id: Any, partner_base: str, sealed_token: str, now: datetime) -> None:
        self.db.add(AppConnectionWaiting(account_id=int(account_id), partner_base=partner_base, token=sealed_token,
                                         since=now))
        self.db.flush()

    def waiting(self) -> list[Waiting]:
        rows = self.db.scalars(select(AppConnectionWaiting).order_by(AppConnectionWaiting.id))
        return [Waiting(row.id, row.partner_base, row.token, _aware(row.since) or datetime.now(UTC)) for row in rows]

    def done_waiting(self, waiting_id: Any) -> None:
        self.db.execute(delete(AppConnectionWaiting).where(AppConnectionWaiting.id == int(waiting_id)))

    # --- the account and the app ----------------------------------------------------------------------------------

    def _account(self, account_id: Any) -> AccountRow | None:
        try:
            return self.db.get(AccountRow, int(account_id))
        except (TypeError, ValueError):
            return None

    def account_may(self, account_id: Any) -> bool:
        """False while the account is blocked or deleted, and (verbinden 0.2.1, E41 as it stands now), as for nexfolk's
        API and MCP keys (``schluessel_store.keys_wait``), while it is locked after failed sign-ins or still owes the
        second factor the operator requires: its connections rest until then, none ends."""
        row = self._account(account_id)
        if row is None or row.blocked_at is not None or row.deleted_at is not None:
            return False
        from .konten_store import KontenStore
        from .schluessel_store import SchluesselStore

        if KontenStore(self.db).is_locked(row.id):
            return False
        return not SchluesselStore(self.db).keys_wait(row.id)

    def account_name(self, account_id: Any) -> str:
        row = self._account(account_id)
        return row.name if row is not None else "?"

    def account_card(self, account_id: Any) -> dict[str, Any] | None:
        """Who is signed in on the consent page (verbinden 0.1.8, B1, V43): the shown name, the user name and the own
        profile picture at the address nexfolk's pages use (``lib/avatar.ts``, the time it was set as its version).
        nexfolk has no colour of a person."""
        row = self._account(account_id)
        if row is None:
            return None
        picture = (f"/api/avatars/{row.id}?v={quote(row.avatar_at.isoformat(), safe='')}"
                   if row.avatar_at is not None else None)
        return {"name": row.display_name or "", "username": row.name, "picture": picture, "color": None}

    def areas(self, account_id: Any) -> list[dict[str, Any]]:
        row = self._account(account_id)
        if row is None:
            return []
        return [{"id": book.id, "name": book.name} for book, _right in folk.visible_books(self.db, row)]

    def legacy(self, account_id: Any) -> list[Legacy]:
        """nexfolk never connected to another app with a key typed in by hand."""
        return []

    def forget_legacy(self, account_id: Any, partner: str) -> None:
        """verbinden 0.2.0 (B9, V56): nexfolk has no connection typed in by hand that could end here."""

    def retire_key(self, token: str) -> bool:
        """An API key of nexfolk (one a partner typed in by hand before) ends itself."""
        digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
        row = self.db.scalar(select(ApiToken).where(ApiToken.token_hash == digest, ApiToken.kind == TOKEN_API))
        if row is None:
            return False
        self.db.delete(row)
        self.db.flush()
        return True

    def setting(self, name: str) -> Any:
        return settings_service.get(self.db, SETTINGS[name])

    def set_setting(self, name: str, value: Any) -> None:
        settings_service.save(self.db, {SETTINGS[name]: value}, commit=False)

    def local_allowed(self) -> bool:
        return bool(settings_service.get(self.db, "connections_local_network"))

    def set_local_allowed(self, on: bool) -> None:
        # verbinden 0.1.4 (V36): the box in the card "Andere nex-Apps" writes the same setting as the older
        # ``PUT /api/settings`` with ``connections_local_network``; both show the same value.
        settings_service.save(self.db, {"connections_local_network": bool(on)}, commit=False)

    def seal(self, text: str) -> str:
        return encrypt_secret(text, SEAL)

    def unseal(self, sealed: str) -> str:
        return decrypt_secret(sealed, SEAL)

    def commit(self) -> None:
        self.db.commit()

    def rollback(self) -> None:
        self.db.rollback()


def disconnected(store: VerbindenStore, account_id: Any, partner: str) -> None:
    """A connection ended here (verbinden 0.1.4, V39): by "Trennen" in nexfolk or because the partner ended it.

    nexfolk keeps no rows of its own for a connection: CardDAV and the birthday feed through a
    connection read the module's token on each call, and the device passwords and the secret feed address are not tied
    to it. What "In den anderen Apps" kept of the partner's answers goes (``elsewhere.forget``)."""
    from . import elsewhere

    elsewhere.forget(account_id, partner)


#: The states in which a connection still stands: "unreachable" says only that nexfolk did not reach the partner the
#: last time; the partner still reads here. "refused" and "off" (the partner refuses or is switched off) do not count.
STANDING = ("connected", "unreachable")


def birthdays_in_nextime(db: Session, account: AccountRow) -> dict[str, bool]:
    """How the account's birthdays reach nextime, for the page "Geburtstage" and a contact's birthday (N10): through a
    connection with nextime that may read them here (``birthdays.read``) and still stands, the card "nextime" in
    Mein Konto › Verbindungen. ``age``: whether the calendar's titles carry the age, the setting the calendar is made
    with for the connection as for the secret address (``birthdays.ics``)."""
    from . import birthdays

    row = db.scalar(select(AppConnection).where(AppConnection.account_id == account.id,
                                                AppConnection.partner == "nextime"))
    connected = row is not None and "birthdays.read" in (row.grants or ()) and row.state in STANDING
    return {"connected": connected, "age": bool(birthdays.feed_of(account).get("age", True))}


def end_all_of(db: Session, account_id: int) -> None:
    """The account is gone for good: its connections end, the partners hear it (or later, ``retry_waiting``)."""
    nexverbinden.end_all(VerbindenStore(db), CONFIG, account_id, datetime.now(UTC))
