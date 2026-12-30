"""The symbols an address book can carry, in the order the picker shows them: the catalogue of the kit (the 272 of
ui 1.7.0, ``frontend/src/vendor/nexui/symbolCatalogue.ts``), stored as lucide names (``users``, ``book-open``). A test
compares the two lists.

Before 0.6.0 nexfolk stored the short names of nexnotes (``people``, ``book`` for the open book, ``book-closed``); 89 of
them differ from the lucide name, three (``book``, ``phone``, ``key``) are lucide names that draw something else.
``migrate`` moves the stored names once, at the first start of 0.6.0. Only the browser ever saw a book's symbol
(``/api/folk``); ``/api/v1``, MCP and CardDAV name none. A page of before still open in a browser sends a short name:
``clean`` takes it as the lucide name it meant, except those three, which it takes as the lucide names they are now (a
page of before reloads itself at the next start of the server anyway)."""

from __future__ import annotations

import logging

from sqlalchemy import case, column, inspect, select, table, update
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

SYMBOLS: tuple[str, ...] = (
    "list", "list-checks", "circle-check", "star", "heart", "bookmark", "flag", "bell", "inbox", "folder",
    "archive", "archive-x", "tag", "pin", "lightbulb", "lock", "key-round", "key", "search", "funnel", "target",
    "sparkles", "zap", "infinity", "puzzle", "gem", "crown", "shield", "link", "paperclip", "trash-2", "recycle",
    "info", "circle-help", "triangle-alert", "download", "upload", "send", "calendar-check", "house", "sofa",
    "bed-double", "bath", "shower-head", "toilet", "washing-machine", "refrigerator", "lamp", "spray-can",
    "hammer", "wrench", "paintbrush", "plug", "thermometer", "flame", "door-open", "package", "mail", "shirt",
    "scissors", "armchair", "fan", "blinds", "heater", "air-vent", "warehouse", "shopping-cart", "shopping-basket",
    "shopping-bag", "store", "receipt", "barcode", "truck", "chef-hat", "utensils", "coffee", "cooking-pot",
    "carrot", "apple", "fish", "wine", "beer", "cup-soda", "glass-water", "popcorn", "microwave", "briefcase",
    "layout-dashboard", "building-2", "file-text", "clipboard", "pen", "notebook-pen", "notepad-text", "printer",
    "chart-column", "chart-pie", "phone", "message-circle", "megaphone", "signature", "id-card", "landmark",
    "calculator", "presentation", "kanban", "scale", "graduation-cap", "book", "library-big", "backpack",
    "pencil-ruler", "brain", "languages", "flask-conical", "test-tube-diagonal", "atom", "glasses", "binoculars",
    "notebook", "book-open", "book-dashed", "users", "user", "users-round", "baby", "smile", "contact", "hand",
    "thumbs-up", "user-plus", "pill", "stethoscope", "hospital", "syringe", "heart-pulse", "bandage", "eye", "ear",
    "activity", "dumbbell", "footprints", "bike", "volleyball", "trophy", "medal", "mountain", "tent", "goal",
    "music", "headphones", "guitar", "mic", "gamepad-2", "dices", "film", "play", "tv", "ticket", "camera",
    "image", "palette", "drama", "newspaper", "clapperboard", "piano", "disc-3", "car", "plane", "train-front",
    "bus", "ship", "sailboat", "fuel", "square-parking", "map", "map-pin", "compass", "luggage", "globe",
    "tree-palm", "route", "tram-front", "car-taxi-front", "plug-zap", "signpost", "hotel", "leaf", "tree-pine",
    "flower", "sun", "moon", "cloud", "cloud-rain", "snowflake", "wind", "umbrella", "droplet", "earth", "rainbow",
    "waves", "bug", "sunrise", "sunset", "cloud-sun", "cloud-lightning", "tornado", "paw-print", "dog", "cat",
    "bird", "rabbit", "turtle", "laptop", "monitor", "smartphone", "tablet", "watch", "keyboard", "mouse", "wifi",
    "server", "cpu", "battery-full", "code", "code-xml", "terminal", "database", "database-backup", "settings",
    "speaker", "qr-code", "scan", "radio", "router", "network", "hard-drive", "git-branch", "banknote",
    "credit-card", "wallet", "euro", "trending-up", "percent", "dollar-sign", "bitcoin", "trending-down",
    "calendar", "clock", "alarm-clock", "timer", "hourglass", "history", "repeat", "cake", "party-popper", "gift",
    "circle", "square", "triangle", "hexagon", "plus", "hash", "at-sign", "pentagon", "octagon", "arrow-right",
    "arrow-up", "refresh-cw", "x", "minus", "equal",
)

#: The short names of before 1.5.0 that are not the lucide name, and the lucide name each became (the kit's
#: ``symbolFromAppName(name, 'nexnotes')``); every other short name is its lucide name.
OLD_NAMES: dict[str, str] = {
    "aircon": "air-vent", "alarm": "alarm-clock", "arrowright": "arrow-right", "arrowup": "arrow-up", "at":
    "at-sign", "authority": "landmark", "bag": "shopping-bag", "ball": "volleyball", "basket": "shopping-basket",
    "battery": "battery-full", "beach": "tree-palm", "bed": "bed-double", "bolt": "zap", "book": "book-open",
    "book-closed": "book", "books": "library-big", "branch": "git-branch", "call": "phone", "card": "credit-card",
    "charging": "plug-zap", "chart": "chart-column", "chat": "message-circle", "check": "circle-check", "checklist":
    "list-checks", "chip": "cpu", "clapper": "clapperboard", "cleaning": "spray-can", "computer": "laptop",
    "cooking": "cooking-pot", "cross": "x", "deadline": "calendar-check", "decline": "trending-down", "desktop":
    "monitor", "dice": "dices", "disc": "disc-3", "doctor": "stethoscope", "document": "file-text", "dollar":
    "dollar-sign", "door": "door-open", "drive": "hard-drive", "drop": "droplet", "family": "users-round", "filter":
    "funnel", "food": "utensils", "fridge": "refrigerator", "game": "gamepad-2", "garage": "warehouse", "growth":
    "trending-up", "health": "pill", "id": "id-card", "invite": "user-plus", "key": "key-round", "lab":
    "flask-conical", "location": "map-pin", "money": "banknote", "note": "notebook-pen", "office": "building-2",
    "paint": "paintbrush", "parking": "square-parking", "partlysunny": "cloud-sun", "party": "cake", "people":
    "users", "person": "user", "phone": "smartphone", "pie": "chart-pie", "popper": "party-popper", "pulse":
    "heart-pulse", "qr": "qr-code", "question": "circle-help", "rain": "cloud-rain", "refresh": "refresh-cw",
    "ruler": "pencil-ruler", "run": "footprints", "shower": "shower-head", "snow": "snowflake", "storm":
    "cloud-lightning", "suitcase": "luggage", "takeaway": "cup-soda", "taxi": "car-taxi-front", "theater": "drama",
    "thumbsup": "thumbs-up", "tools": "hammer", "train": "train-front", "tram": "tram-front", "trash": "trash-2",
    "tree": "tree-pine", "warning": "triangle-alert", "washer": "washing-machine", "water": "glass-water",
}

#: Old short names a page of before may still send that are no lucide name: they arrive as the lucide name they meant.
#: ``book``, ``phone`` and ``key`` are lucide names too and stay what they say now.
_FROM_PAGE_OF_BEFORE: dict[str, str] = {old: new for old, new in OLD_NAMES.items() if old not in SYMBOLS}

_KNOWN = frozenset(SYMBOLS)

#: The setting that says the stored names are lucide names (``migrate``, once).
MIGRATED = "symbol_names"
LUCIDE = "lucide"


def clean(name: str) -> str | None:
    """The lucide name to store for ``name``: itself when it is one of the catalogue, the lucide name a short name of
    before meant, ``""`` for none; None for anything else."""
    if name == "":
        return ""
    if name in _KNOWN:
        return name
    return _FROM_PAGE_OF_BEFORE.get(name)


def migrate(db: Session) -> int:
    """Renames the stored symbols of address books to lucide names, once; the setting ``symbol_names`` marks it done.
    One statement reads each name once, so ``book`` (the open book, now ``book-open``) and ``book-closed`` (now
    ``book``) cannot run into each other. A name neither list knows stays as it is (the page draws the book for it).
    Answers how many books changed; the caller makes a backup first when ``due`` says there is anything."""
    books = table("address_books", column("icon"))
    statement = update(books).where(books.c.icon.in_(OLD_NAMES)).values(icon=case(OLD_NAMES, value=books.c.icon))
    moved = db.execute(statement)
    db.commit()
    return int(getattr(moved, "rowcount", 0) or 0)


def due(db: Session) -> int:
    """How many address books still carry a short name of before (0 without the table)."""
    if not inspect(db.get_bind()).has_table("address_books"):
        return 0
    books = table("address_books", column("icon"))
    return len(db.execute(select(books.c.icon).where(books.c.icon.in_(OLD_NAMES))).all())
