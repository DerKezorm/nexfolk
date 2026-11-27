"""Address labels as a PDF, for a book, one of the own labels or some contacts the account sees.

What goes on a label:

- Only contacts with an address. Of their addresses the first private one, else the first at all (work).
- The name: title, given names, family name and suffix; a company without a person goes by its name. A person at a
  work address gets the company as a second line.
- The country only when it is not Germany (as the contact view has it, which leaves out "Deutschland"); the names
  Germany goes by are in ``HOME_COUNTRIES``. A foreign country stands in capitals on the last line, as the post asks.
- One label per household (switchable): people at the same private address share one label. Two of the same family
  name become "Ruth and Herbert Hollis", three or more "The Hollis family"; different family names are listed
  ("Ruth Hollis and Ben Meyer"). Companies always keep a label of their own.

The sheets are common A4 sheets with their measurements in ``SHEETS``. The text is set in Inter (``assets/fonts``,
made by ``scripts/label_fonts.py``), which has the letters of Latin, Greek, Cyrillic and Vietnamese writing; a line too
long for its label is wrapped, and the text gets smaller until it fits. The log names the sheet and the counts, never
a name or an address.
"""

from __future__ import annotations

import io
import logging
import math
import re
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as pdf_canvas
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import error
from ..models import Account
from ..models_folk import Contact, ContactPersonal
from . import folk
from .mailer import language_for, one_line

logger = logging.getLogger("nexfolk.contacts")

MM = 72 / 25.4
FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
REGULAR = "nexfolk-Inter-Regular"
BOLD = "nexfolk-Inter-SemiBold"


@dataclass(frozen=True)
class Sheet:
    """A sheet of labels on A4, in millimetres: the label, how many across and down, where the first one starts and
    how far it is from one label to the next (``across``, ``down``)."""

    id: str
    name: str
    width: float
    height: float
    columns: int
    rows: int
    left: float
    top: float
    across: float
    down: float

    @property
    def per_sheet(self) -> int:
        return self.columns * self.rows

    def out(self) -> dict[str, Any]:
        return {"id": self.id, "name": self.name, "width": self.width, "height": self.height,
                "columns": self.columns, "per_sheet": self.per_sheet}


SHEETS: dict[str, Sheet] = {
    sheet.id: sheet
    for sheet in (
        Sheet("3422", "Avery Zweckform 3422", 70, 35, 3, 8, 0, 8.5, 70, 35),
        Sheet("3474", "Avery Zweckform 3474", 70, 37, 3, 8, 0, 0.5, 70, 37),
        Sheet("L7160", "Avery L7160", 63.5, 38.1, 3, 7, 7.25, 15.15, 66, 38.1),
        Sheet("L7163", "Avery L7163", 99.1, 38.1, 2, 7, 4.65, 15.15, 101.6, 38.1),
    )
}
DEFAULT_SHEET = "3422"

#: How far the text keeps from the edge of a label: a printer leaves a few millimetres at the edge of the paper, and
#: the labels of 3422 and 3474 reach it.
PAD_X = 6.0
PAD_Y = 3.0
SIZES = (10.0, 9.5, 9.0, 8.5, 8.0, 7.5, 7.0)
LEADING = 1.25

#: The ways Germany is written in a contact's address: these and an empty country are left out.
HOME_COUNTRIES = frozenset(
    {"", "deutschland", "germany", "de", "deu", "d", "brd", "bundesrepublik deutschland",
     "federal republic of germany", "allemagne"}
)

WORDS = {
    "de": {"and": "und", "family": "Familie {name}"},
    "en": {"and": "and", "family": "The {name} family"},
}


# ---- What goes on the labels ----


@dataclass
class Label:
    lines: list[str]
    #: How many of the lines at the top are the name (set in bold).
    name_lines: int = 1


def _text(value: Any) -> str:
    return one_line(str(value or ""))


def _has_address(address: dict[str, Any]) -> bool:
    return any(_text(address.get(key)) for key in ("street", "postcode", "city"))


def address_of(fields: dict[str, Any]) -> dict[str, Any] | None:
    """The address a letter goes to: the first private one, else the first one there is."""
    addresses = [a for a in fields.get("addresses") or [] if isinstance(a, dict) and _has_address(a)]
    return next((a for a in addresses if a.get("kind") == "home"), addresses[0] if addresses else None)


def _person(fields: dict[str, Any]) -> bool:
    return bool(_text(fields.get("given")) or _text(fields.get("family")))


def full_name(fields: dict[str, Any]) -> str:
    if not _person(fields):
        return _text(fields.get("org"))
    parts = (fields.get(key) for key in ("prefix", "given", "middle", "family", "suffix"))
    return " ".join(p for p in map(_text, parts) if p)


def _listed(names: list[str], word: str) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} {word} {names[-1]}"


def household_name(people: list[dict[str, Any]], language: str) -> str:
    """One name for the people of one address: see the module's description."""
    words = WORDS.get(language, WORDS["en"])
    if len(people) == 1:
        return full_name(people[0])
    families = {_text(p.get("family")) for p in people}
    given = [_text(p.get("given")) for p in people]
    if len(families) == 1 and "" not in families and all(given):
        family = families.pop()
        if len(people) == 2:
            return f"{given[0]} {words['and']} {given[1]} {family}"
        return words["family"].format(name=family)
    short = [" ".join(x for x in (_text(p.get("given")), _text(p.get("family"))) if x) for p in people]
    return _listed(short, words["and"])


def _country_key(country: str) -> str:
    return " ".join(country.casefold().replace(".", " ").split())


def address_lines(address: dict[str, Any]) -> list[str]:
    street = [one_line(part) for part in str(address.get("street") or "").splitlines()]
    town = " ".join(x for x in (_text(address.get("postcode")), _text(address.get("city"))) if x)
    country = _text(address.get("country"))
    lines = [line for line in (*street, town) if line]
    if _country_key(country) not in HOME_COUNTRIES:
        lines.append(country.upper())
    return lines


def _household_key(address: dict[str, Any]) -> str:
    """The same address written a little differently ("Lindenstraße 4", "Lindenstr. 4") is still the same."""
    def norm(value: Any) -> str:
        text = _text(value).casefold().replace("ß", "ss").replace("strasse", "str")
        return re.sub(r"[\s.,-]+", "", text)

    country = _country_key(_text(address.get("country")))
    return "|".join((norm(address.get("street")), norm(address.get("postcode")), norm(address.get("city")),
                     "" if country in HOME_COUNTRIES else norm(country)))


def make_labels(contacts: list[Contact], household: bool, language: str) -> tuple[list[Label], int]:
    """The labels of the contacts (in their order) and how many had no address."""
    groups: list[tuple[dict[str, Any], list[dict[str, Any]]]] = []
    by_key: dict[str, list[dict[str, Any]]] = {}
    missing = 0
    for contact in contacts:
        fields = contact.fields or {}
        address = address_of(fields)
        if address is None:
            missing += 1
            continue
        if household and _person(fields) and address.get("kind") == "home":
            key = _household_key(address)
            if key in by_key:
                by_key[key].append(fields)
                continue
            by_key[key] = [fields]
            groups.append((address, by_key[key]))
        else:
            groups.append((address, [fields]))
    labels = []
    for address, people in groups:
        name = household_name(people, language)
        lines = [name] if name else []
        org = _text(people[0].get("org"))
        if len(people) == 1 and address.get("kind") == "work" and _person(people[0]) and org:
            lines.append(org)
        labels.append(Label([*lines, *address_lines(address)], name_lines=1 if name else 0))
    return labels, missing


# ---- Which contacts ----


def chosen_contacts(
    db: Session, account: Account, *, book: str | None, label: str | None, contacts: list[str] | None
) -> list[Contact]:
    """The contacts of a book the account sees, of one of its own labels, or the given ones; nothing it may not see
    (a book or contact of somebody else answers like one that is not there)."""
    if book is not None:
        found, _ = folk.right_of(db, account, book)
        rows = db.scalars(
            select(Contact).where(Contact.book_id == found.id, Contact.deleted_at.is_(None)).order_by(Contact.sort_name)
        ).all()
        return list(rows)
    if label is not None:
        folk._own_label(db, account, label)
        books = [b.id for b, _ in folk.visible_books(db, account)]
        if not books:
            return []
        rows = db.execute(
            select(Contact, ContactPersonal.labels)
            .join(ContactPersonal, ContactPersonal.contact_id == Contact.id)
            .where(ContactPersonal.account_id == account.id, Contact.book_id.in_(books), Contact.deleted_at.is_(None))
            .order_by(Contact.sort_name)
        ).all()
        return [contact for contact, labels in rows if labels and label in labels]
    out: dict[str, Contact] = {}
    for contact_id in contacts or []:
        contact, _ = folk.visible_contact(db, account, contact_id)
        out[contact.id] = contact
    return sorted(out.values(), key=lambda c: (c.sort_name or "", c.id))


def language_of(db: Session, account: Account, asked: str) -> str:
    """The page's language when nexfolk has words for it, else the account's (as its mails)."""
    short = asked.split("-")[0].lower()
    return short if short in WORDS else language_for(db, account)


# ---- The layout ----


def pages_for(sheet: Sheet, count: int, skip: int = 0) -> int:
    """Sheets ``count`` labels take, the first sheet begun ``skip`` labels in (a sheet used before)."""
    return math.ceil((count + skip) / sheet.per_sheet) if count else 0


def place(sheet: Sheet, index: int) -> tuple[int, float, float]:
    """Where label ``index`` goes: its page and the left and top edge of the label in millimetres from the top left
    corner of the page."""
    page, spot = divmod(index, sheet.per_sheet)
    row, column = divmod(spot, sheet.columns)
    return page, sheet.left + column * sheet.across, sheet.top + row * sheet.down


def _cut(text: str, font: str, size: float, width: float) -> str:
    if pdfmetrics.stringWidth(text, font, size) <= width:
        return text
    while text and pdfmetrics.stringWidth(text + "…", font, size) > width:
        text = text[:-1]
    return text.rstrip() + "…"


def _wrap(text: str, font: str, size: float, width: float) -> list[str]:
    lines: list[str] = []
    current = ""
    for word in text.split(" "):
        trial = f"{current} {word}" if current else word
        if not current or pdfmetrics.stringWidth(trial, font, size) <= width:
            current = trial
        else:
            lines.append(current)
            current = word
    lines.append(current)
    return [_cut(line, font, size, width) for line in lines]


def fit(label: Label, width: float, height: float) -> tuple[float, list[tuple[str, bool]]]:
    """The size of the text and its lines (with whether each is bold) so that they fit ``width`` × ``height`` points:
    the largest of ``SIZES`` that holds every line, wrapped at spaces; at the smallest, what does not fit is cut."""
    _fonts()
    for size in SIZES:
        lines: list[tuple[str, bool]] = []
        for number, line in enumerate(label.lines):
            bold = number < label.name_lines
            lines += [(part, bold) for part in _wrap(line, BOLD if bold else REGULAR, size, width)]
        if len(lines) * size * LEADING <= height:
            return size, lines
    room = max(1, int(height // (size * LEADING)))
    if len(lines) > room:
        text, bold = lines[room - 1]
        lines = [*lines[: room - 1], (_cut(text + " …", BOLD if bold else REGULAR, size, width), bold)]
    return size, lines


_fonts_lock = threading.Lock()
_fonts_ready = False


def _fonts() -> None:
    global _fonts_ready
    with _fonts_lock:
        if not _fonts_ready:
            pdfmetrics.registerFont(TTFont(REGULAR, str(FONTS / "Inter-Regular.ttf")))
            pdfmetrics.registerFont(TTFont(BOLD, str(FONTS / "Inter-SemiBold.ttf")))
            _fonts_ready = True


def pdf(labels: list[Label], sheet: Sheet, skip: int = 0) -> bytes:
    """The labels on as many sheets as they need, along the rows; the first one ``skip`` places in, for a sheet begun
    before (those places stay empty)."""
    _fonts()
    buffer = io.BytesIO()
    _, page_height = A4
    paper = pdf_canvas.Canvas(buffer, pagesize=A4, invariant=1)
    paper.setTitle("Address labels")
    paper.setAuthor("nexfolk")
    paper.setCreator("nexfolk")
    width = (sheet.width - 2 * PAD_X) * MM
    height = (sheet.height - 2 * PAD_Y) * MM
    current = 0
    for index, label in enumerate(labels):
        page, left, top = place(sheet, index + skip)
        if page != current:
            paper.showPage()
            current = page
        size, lines = fit(label, width, height)
        leading = size * LEADING
        # The lines as a block in the middle of the label, from the top.
        block_top = page_height - (top + sheet.height / 2) * MM + len(lines) * leading / 2
        for number, (text, bold) in enumerate(lines):
            font = BOLD if bold else REGULAR
            ascent, descent = pdfmetrics.getAscentDescent(font, size)
            baseline = block_top - number * leading - (leading - (ascent - descent)) / 2 - ascent
            paper.setFont(font, size)
            paper.drawString((left + PAD_X) * MM, baseline, text)
    paper.showPage()
    paper.save()
    return buffer.getvalue()


def made(sheet: Sheet, labels: list[Label], missing: int, household: bool, skip: int = 0) -> None:
    logger.info(
        "Address labels made sheet=%s labels=%d pages=%d without_address=%d household=%s start=%d",
        sheet.id, len(labels), pages_for(sheet, len(labels), skip), missing, household, skip + 1,
    )


def nothing_to_print() -> Exception:
    return error("no_addresses", "None of these contacts has an address.", 409)
