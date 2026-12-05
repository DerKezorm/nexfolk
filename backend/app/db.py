"""SQLite connection and the addition of new columns at start.

There is no Alembic. New tables come from ``create_all``, new columns from ``_add_missing_columns``.
Renaming or dropping never happens automatically.
"""

from __future__ import annotations

import logging
import re
import unicodedata
from collections.abc import Iterator
from enum import Enum
from typing import Any

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from . import models_accounts  # noqa: F401  (its tables belong to the schema of every start)
from .config import get_settings
from .models import Base
from .services.storage import check_data_dir, named_data_dir

logger = logging.getLogger("nexfolk.db")

_settings = get_settings()
check_data_dir(_settings.data_dir, named=named_data_dir())

#: How long a write waits for another one to finish. Every writer keeps its transactions short; this is the margin
#: for a slow disk, not a wait anybody should see.
BUSY_SECONDS = 15

# No pool with an upper bound: with the default pool the sixteenth concurrent request would block the event
# loop waiting for a connection. Opening a SQLite connection costs a fraction of a millisecond.
engine = create_engine(
    f"sqlite:///{_settings.database_path}",
    connect_args={"check_same_thread": False, "timeout": BUSY_SECONDS},
    poolclass=NullPool,
    # A failed statement names its values in the exception, and exceptions reach the log: never contacts or hashes.
    hide_parameters=True,
)


@event.listens_for(engine, "connect")
def _pragmas(dbapi_connection: Any, _record: Any) -> None:
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.execute(f"PRAGMA busy_timeout={BUSY_SECONDS * 1000}")
    cursor.execute("PRAGMA synchronous=NORMAL")
    # What a row held is overwritten when it goes: a note locked in the vault (NOTES-16) leaves no plain text behind
    # in free pages of the file.
    cursor.execute("PRAGMA secure_delete=ON")
    cursor.close()
    # SQLite's own lower() and LIKE fold only ASCII: "Ä" never met "ä". This folds like ``paths.fold``.
    dbapi_connection.create_function("nx_fold", 1, _fold, deterministic=True)
    dbapi_connection.create_function("nx_sort", 1, _sort, deterministic=True)


def _fold(value: Any) -> str | None:
    return None if value is None else unicodedata.normalize("NFC", str(value)).casefold()


#: A run of digits, compared by its value.
_DIGITS = re.compile(r"\d+")


def sort_key(value: str) -> str:
    """A text as a reader sorts it: case and accents only break ties (`Ärger` with the A, not after `Zodiac`), and
    numbers as numbers (`Topic 2` before `Topic 10`, review P4.15)."""
    folded = unicodedata.normalize("NFKD", value.casefold())
    plain = "".join(char for char in folded if not unicodedata.combining(char)).replace("ß", "ss")
    natural = _DIGITS.sub(lambda found: found.group().zfill(20), plain)
    return f"{natural}\x00{value.casefold()}"


def _sort(value: Any) -> str | None:
    return None if value is None else sort_key(str(value))


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    with SessionLocal() as session:
        yield session


def init_db() -> None:
    Base.metadata.create_all(engine)
    added = _add_missing_columns()
    # create_all makes the indexes of new tables only; one added to an existing table comes here.
    for table in Base.metadata.sorted_tables:
        for table_index in table.indexes:
            table_index.create(engine, checkfirst=True)
    # What the shared account module needs of a database of an older version (only adding).
    from .services import konten_wanderung

    konten_wanderung.run(engine, added=added)
    _levels_of_teilen()
    _relations_both_ways()
    _symbol_names()
    _birthdays_on_cards()
    _birthdays_of_1604()


def _levels_of_teilen() -> int:
    """0.3.0 shares address books through the shared module teilen, whose level for "may change" is ``edit``; before,
    nexfolk stored ``write``. Every such share becomes ``edit`` once, at the first start of 0.3.0 (a backup of the data
    of before is made first, ``main._backup_before_update``); nothing else of the share changes, so a phone keeps the
    book with the same right and sync state. A backup of before restored later is turned at its start the same way.
    Answers how many shares it turned."""
    from .models_folk import LEGACY_WRITE, RIGHT_EDIT

    with engine.begin() as connection:
        if not inspect(connection).has_table("book_shares"):
            return 0
        turned = connection.execute(
            text('UPDATE book_shares SET "right" = :edit WHERE "right" = :write'),
            {"edit": RIGHT_EDIT, "write": LEGACY_WRITE},
        ).rowcount
    if turned:
        logger.info("Shares of address books moved to the level edit count=%s", turned)
    return int(turned or 0)


def _relations_both_ways() -> int:
    """Before 0.3.0 a relation stood only on the contact it was made on. Once, at the first start of 0.3.0, the ones
    whose other side is of the same kind (spouse, partner, sibling, cousin, friend, neighbour, colleague) get it on the
    other person, where that has no relation back yet (``folk.one_sided_relations``); a backup comes first when there
    is any. Relations with a direction (mother, son, manager) stay as they are: the field was easy to read the wrong
    way round, so "Sohn – Ruth" on Tom may mean either, and only the person can tell. They get their other side
    when they are next changed. Answers how many relations it added."""
    from .services import backups, folk, settings_service

    with SessionLocal() as db:
        if not inspect(db.get_bind()).has_table("settings") or settings_service.get(db, "relations_both_ways"):
            return 0
        plan = folk.one_sided_relations(db)
    if plan:
        backups.create(kind=backups.UPDATE, note="before relations both ways")
    with SessionLocal() as db:
        added = folk.add_other_sides(db, plan)
        settings_service.save(db, {"relations_both_ways": True})
    if added:
        logger.info("Relations given their other side count=%s", added)
    return added


def _symbol_names() -> int:
    """0.6.0 (ui 1.6.0): the symbols of address books are the lucide names of the kit's catalogue. Once, at the first
    start of 0.6.0, the short names stored before (``people``, ``book``) become them (``services.symbols.migrate``); a
    backup comes first when any book carries one. A backup of before restored later is turned at the start that swaps
    it in, since it has no mark. Answers how many books it renamed."""
    from .services import backups, settings_service, symbols

    with SessionLocal() as db:
        if not inspect(db.get_bind()).has_table("settings") or settings_service.get(db, symbols.MIGRATED):
            return 0
        due = symbols.due(db)
    if due:
        backups.create(kind=backups.UPDATE, note="before renaming symbols")
    with SessionLocal() as db:
        renamed = symbols.migrate(db) if due else 0
        settings_service.save(db, {symbols.MIGRATED: symbols.LUCIDE})
    if renamed:
        logger.info("Symbols of address books renamed to lucide names count=%s", renamed)
    return renamed


def _birthdays_on_cards() -> int:
    """After 0.7.0 a birthday without its year goes into the card (Apple's way, ``BDAY;X-APPLE-OMIT-YEAR=1604``), so
    that it reaches the phones; up to 0.7.0 it lay only beside the card. Once, at the first start of a later version,
    every card whose birthday lies only beside it gets it (``folk.birthdays_onto_cards``); a backup comes first when
    there is any. Answers how many cards changed."""
    from .services import backups, folk, settings_service

    with SessionLocal() as db:
        if not inspect(db.get_bind()).has_table("settings") or settings_service.get(db, folk.BIRTHDAYS_ON_CARDS):
            return 0
        due = bool(folk.birthdays_off_the_cards(db))
    if due:
        backups.create(kind=backups.UPDATE, note="before birthdays without year on the cards")
    with SessionLocal() as db:
        changed = folk.birthdays_onto_cards(db) if due else 0
        settings_service.save(db, {folk.BIRTHDAYS_ON_CARDS: True})
    if changed:
        logger.info("Birthdays without year written into the cards count=%s", changed)
    return changed


def _birthdays_of_1604() -> int:
    """Up to 0.8.1 a birthday Apple wrote without its year (``X-APPLE-OMIT-YEAR=1604``) could be kept as one of 1604,
    so that the pages, the API and the birthday calendar showed an age of over 400. Once, at the first start of a
    later version, every such birthday becomes one without its year (``folk.birthdays_of_1604_without_year``); the
    cards stay as they are. A backup comes first when there is any. Answers how many contacts changed."""
    from .services import backups, folk, settings_service

    with SessionLocal() as db:
        if not inspect(db.get_bind()).has_table("settings") or settings_service.get(db, folk.BIRTHDAYS_OF_1604):
            return 0
        due = bool(folk.birthdays_in_1604(db))
    if due:
        backups.create(kind=backups.UPDATE, note="before birthdays of 1604 without year")
    with SessionLocal() as db:
        changed = folk.birthdays_of_1604_without_year(db) if due else 0
        settings_service.save(db, {folk.BIRTHDAYS_OF_1604: True})
    if changed:
        logger.info("Birthdays of 1604 kept without year count=%s", changed)
    return changed


def _sql_literal(value: Any) -> str:
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, int | float):
        return str(value)
    if isinstance(value, Enum):
        value = value.value
    return "'" + str(value).replace("'", "''") + "'"


def _add_missing_columns() -> list[str]:
    """Adds the columns a newer version brings, with their defaults; answers which (``table.column``), so that a
    migration that belongs to a column runs exactly once, at the start that made it."""
    inspector = inspect(engine)
    missing = [
        column
        for table in Base.metadata.sorted_tables
        if inspector.has_table(table.name)
        for column in table.columns
        if column.name not in {existing["name"] for existing in inspector.get_columns(table.name)}
    ]
    if missing:
        # A schema change is the moment a backup is worth most: the way back if the new version goes wrong.
        from .services import backups

        backups.create(kind=backups.UPDATE, note="before adding columns")
    added: list[str] = []
    with engine.begin() as connection:
        for table in Base.metadata.sorted_tables:
            existing = {column["name"] for column in inspector.get_columns(table.name)}
            for column in table.columns:
                if column.name in existing:
                    continue
                default = None
                if column.default is not None and not callable(column.default.arg):
                    default = column.default.arg
                if not column.nullable and default is None:
                    raise RuntimeError(
                        f"Column {table.name}.{column.name} is required but has no default. "
                        "Give it a default before starting."
                    )
                column_type = column.type.compile(dialect=engine.dialect)
                statement = f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {column_type}'
                if default is not None:
                    statement += f" DEFAULT {_sql_literal(default)}"
                connection.execute(text(statement))
                logger.info("Added column name=%s", f"{table.name}.{column.name}")
                added.append(f"{table.name}.{column.name}")
    return added
