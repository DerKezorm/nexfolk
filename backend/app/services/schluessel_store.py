"""nexfolk's side of the shared key module ``vendor/nexschluessel`` (schluessel 1.0.0): API keys of an account under
Mein Konto › Verbindungen, the operator's switch under Server › Allgemein › "Schnittstellen" and the list of every key
under Server › Konten.

nexfolk's keys are new with this module (plan "Einstellungen", E27): **read only**, for every contact the account sees,
prefix ``nf_api_`` as the frame named it. They live in the frame's table ``api_tokens`` (``kind = 'api'``) with its
columns; paired devices, MCP keys and the card's keys of the frame are no keys of the module (nexfolk never handed
any out). nexfolk has no MCP endpoint, so the only switch is the interface for members (``api_enabled``, on from the
start, as it was stored).
"""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import TOKEN_API, ApiToken
from ..models import Account as AccountRow
from ..vendor import nexschluessel
from ..vendor.nexschluessel import Area, Holder, Key, KeyChange, NewKey
from . import settings_service

CONFIG = nexschluessel.AppConfig(
    app_name="nexfolk",
    kinds=(nexschluessel.KeyKind(id=nexschluessel.KIND_API, prefix="nf_api_", rights=(nexschluessel.RIGHT_READ,)),),
    switches=(nexschluessel.SWITCH_API,),
)

#: The operator's switches under the names nexfolk stored them before the module.
SWITCH_KEYS = {nexschluessel.SWITCH_API: "api_enabled"}


def _aware(moment: datetime | None) -> datetime | None:
    if moment is None:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


class SchluesselStore:
    """``nexschluessel.Store`` over ``api_tokens`` (only ``kind = 'api'``), inside one session."""

    def __init__(self, db: Session) -> None:
        self.db = db

    @staticmethod
    def _key(row: ApiToken) -> Key:
        return Key(
            id=row.id,
            account_id=row.account_id,
            kind=nexschluessel.KIND_API,
            name=row.name,
            right=row.level or nexschluessel.RIGHT_READ,
            prefix=row.prefix,
            created_at=_aware(row.created_at),
            last_used_at=_aware(row.last_used_at),
            expires_at=_aware(row.expires_at),
            blocked_at=_aware(row.blocked_at),
            areas=None,
        )

    def _rows(self, *where: object) -> list[Key]:
        query = select(ApiToken).where(ApiToken.kind == TOKEN_API, *where).order_by(ApiToken.id.desc())
        return [self._key(row) for row in self.db.scalars(query)]

    def keys_of(self, account_id: object) -> list[Key]:
        return self._rows(ApiToken.account_id == int(account_id))  # type: ignore[call-overload]

    def all_keys(self) -> list[Key]:
        return self._rows()

    def key(self, key_id: object) -> Key | None:
        found = self._rows(ApiToken.id == int(key_id))  # type: ignore[call-overload]
        return found[0] if found else None

    def key_by_hash(self, token_hash: str) -> Key | None:
        found = self._rows(ApiToken.token_hash == token_hash)
        return found[0] if found else None

    def add_key(self, new: NewKey) -> Key:
        row = ApiToken(account_id=int(new.account_id), kind=TOKEN_API, name=new.name, level=new.right,  # type: ignore[call-overload]
                       token_hash=new.token_hash, prefix=new.prefix, created_at=new.created_at,
                       expires_at=new.expires_at, allow_mcp=False, folder_ids=None)
        self.db.add(row)
        self.db.flush()
        return self._key(row)

    def change_key(self, key_id: object, change: KeyChange) -> Key:
        row = self.db.get(ApiToken, int(key_id))  # type: ignore[call-overload]
        assert row is not None and row.kind == TOKEN_API
        if change.name is not None:
            row.name = change.name
        if change.right is not None:
            row.level = change.right
        self.db.flush()
        return self._key(row)

    def remove_key(self, key_id: object) -> None:
        row = self.db.get(ApiToken, int(key_id))  # type: ignore[call-overload]
        if row is not None and row.kind == TOKEN_API:
            self.db.delete(row)
            self.db.flush()

    def set_blocked(self, key_id: object, when: datetime | None) -> None:
        row = self.db.get(ApiToken, int(key_id))  # type: ignore[call-overload]
        if row is not None:
            row.blocked_at = when
            self.db.flush()

    def touch(self, key_id: object, when: datetime) -> None:
        row = self.db.get(ApiToken, int(key_id))  # type: ignore[call-overload]
        if row is not None:
            row.last_used_at = when
            self.db.flush()

    def holder(self, account_id: object) -> Holder | None:
        row = self.db.get(AccountRow, int(account_id))  # type: ignore[call-overload]
        if row is None:
            return None
        return Holder(id=row.id, name=row.name, display_name=row.display_name or "",
                      out=row.blocked_at is not None or row.deleted_at is not None)

    def areas_of(self, account_id: object, kind: str) -> list[Area]:
        """A key of nexfolk reaches every contact its account sees; no areas to choose."""
        return []

    def keys_wait(self, account_id: object) -> bool:
        """The account owes a second factor, by the rule of the shared account module (E33: ``factor.state`` through
        ``KontenStore.second_factor``, without a session: a provider's check for one sign-in does not count for keys;
        the emergency hammer asks nothing; a passkey is a factor)."""
        from ..vendor import nexkonten
        from .konten_store import KontenStore

        return KontenStore(self.db).second_factor(account_id) == nexkonten.SECOND_FACTOR_REQUIRED  # type: ignore[arg-type]

    def switch(self, name: str) -> bool:
        return bool(settings_service.get(self.db, SWITCH_KEYS[name]))

    def set_switch(self, name: str, on: bool) -> None:
        settings_service.save(self.db, {SWITCH_KEYS[name]: bool(on)}, commit=False)

    def commit(self) -> None:
        self.db.commit()

    def rollback(self) -> None:
        self.db.rollback()
