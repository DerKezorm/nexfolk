"""nexfolk's side of the shared key module ``vendor/nexschluessel`` (schluessel 1.1.0): API keys and MCP keys of an
account under Mein Konto › Verbindungen, the operator's switches under Server › Verbindungen › "Schnittstellen" and
the
list of every key under Server › Konten.

nexfolk's API keys are new with the settings pass (plan "Einstellungen", E27): **read only**, for every contact the
account sees, prefix ``nf_api_`` as the frame named it, kind ``api`` in the frame's table ``api_tokens``. With the
module ``mcp`` (MCP plan, decisions 1 and 6) come MCP keys made by hand and the keys of programs that connected by
OAuth: kind ``mcp`` in the same table, prefix ``nf_mcp_`` (the frame's, never handed out before), ``read`` or
``write``, limited to address books where the account chooses (``folder_ids`` holds the book ids). Paired devices and
the frame's card keys are no keys of the module. The switches: the interface for members (``api_enabled``, on from the
start, as it was stored) and MCP (``mcp_enabled``, off on every installation: nexfolk had no MCP before, decision 5).
"""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..models import TOKEN_API, TOKEN_MCP, ApiToken
from ..models import Account as AccountRow
from ..vendor import nexschluessel
from ..vendor.nexschluessel import ALL_AREAS, Area, Holder, Key, KeyChange, NewKey
from . import settings_service

CONFIG = nexschluessel.AppConfig(
    app_name="nexfolk",
    kinds=(
        nexschluessel.KeyKind(id=nexschluessel.KIND_API, prefix="nf_api_", rights=(nexschluessel.RIGHT_READ,)),
        nexschluessel.KeyKind(id=nexschluessel.KIND_MCP, prefix="nf_mcp_",
                              rights=(nexschluessel.RIGHT_READ, nexschluessel.RIGHT_WRITE), areas=True,
                              switch=nexschluessel.SWITCH_MCP, programs_count=True),
    ),
    switches=(nexschluessel.SWITCH_API, nexschluessel.SWITCH_MCP),
    programs=True,
    mcp_path="/api/mcp",
)

#: The operator's switches under the names nexfolk stored them before the module.
SWITCH_KEYS = {nexschluessel.SWITCH_API: "api_enabled", nexschluessel.SWITCH_MCP: "mcp_enabled"}
#: The kinds of ``api_tokens`` that are keys of the module.
KINDS = (TOKEN_API, TOKEN_MCP)


def _aware(moment: datetime | None) -> datetime | None:
    if moment is None:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


class SchluesselStore:
    """``nexschluessel.Store`` over ``api_tokens`` (``kind`` ``api`` and ``mcp``), inside one session."""

    def __init__(self, db: Session) -> None:
        self.db = db

    @staticmethod
    def _key(row: ApiToken) -> Key:
        mcp = row.kind == TOKEN_MCP
        return Key(
            id=row.id,
            account_id=row.account_id,
            kind=nexschluessel.KIND_MCP if mcp else nexschluessel.KIND_API,
            name=row.name,
            right=row.level or nexschluessel.RIGHT_READ,
            prefix=row.prefix,
            created_at=_aware(row.created_at),
            last_used_at=_aware(row.last_used_at),
            expires_at=_aware(row.expires_at),
            blocked_at=_aware(row.blocked_at),
            areas=list(row.folder_ids) if mcp and row.folder_ids is not None else None,
            options={},
            program=mcp and row.client_id is not None,
        )

    def _rows(self, *where: object) -> list[Key]:
        query = select(ApiToken).where(ApiToken.kind.in_(KINDS), *where).order_by(ApiToken.id.desc())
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
        mcp = new.kind == nexschluessel.KIND_MCP
        row = ApiToken(account_id=int(new.account_id), kind=TOKEN_MCP if mcp else TOKEN_API, name=new.name,  # type: ignore[call-overload]
                       level=new.right, token_hash=new.token_hash, prefix=new.prefix, created_at=new.created_at,
                       expires_at=new.expires_at, allow_mcp=False,
                       folder_ids=[str(area) for area in new.areas] if mcp and new.areas is not None else None,
                       extras={} if mcp else None)
        self.db.add(row)
        self.db.flush()
        return self._key(row)

    def change_key(self, key_id: object, change: KeyChange) -> Key:
        row = self.db.get(ApiToken, int(key_id))  # type: ignore[call-overload]
        assert row is not None and row.kind in KINDS
        if change.name is not None:
            row.name = change.name
        if change.right is not None:
            row.level = change.right
        if change.areas is not None and row.kind == TOKEN_MCP:
            row.folder_ids = None if change.areas == ALL_AREAS else [str(area) for area in change.areas]
        self.db.flush()
        return self._key(row)

    def remove_key(self, key_id: object) -> None:
        row = self.db.get(ApiToken, int(key_id))  # type: ignore[call-overload]
        if row is not None and row.kind in KINDS:
            if row.kind == TOKEN_MCP:
                # What an MCP key or a program leaves besides its row: its rights per tool and what it spent.
                from ..models_mcp import McpSpent, McpToolRight

                self.db.execute(delete(McpToolRight).where(McpToolRight.key_id == row.id))
                self.db.execute(delete(McpSpent).where(McpSpent.key_id == row.id))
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
        """An API key reaches every contact its account sees; an MCP key may be limited to some of the address books
        the account sees (own and shared)."""
        if kind != nexschluessel.KIND_MCP:
            return []
        from . import folk

        account = self.db.get(AccountRow, int(account_id))  # type: ignore[call-overload]
        if account is None:
            return []
        return [Area(id=book.id, name=book.name) for book, _right in folk.visible_books(self.db, account)]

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
