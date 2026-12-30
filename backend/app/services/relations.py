"""The kinds of relation nexfolk knows, and the other side of each (``assets/relations.json``).

A relation on a contact says what the *other* person is to this contact, as Apple Contacts and the vCard's
``RELATED;TYPE`` do: on Herbert, "Ehefrau – Ruth" means Ruth is Herbert's wife. Ruth then gets the other side,
"Ehemann – Herbert" (``counterpart``): the word follows Herbert's gender when nexfolk knows it (``gender_of``), else the
neutral word ("Ehepartner"). A kind typed freely that nexfolk does not know gets itself as its other side
("Trauzeuge" ↔ "Trauzeuge"): most such kinds go both ways, and it is a word the person chose, not one made up here.

Words are read in German, English and French, whatever the language of the page; the other side is written in the language
of the word it came from. A word of several languages ("Partner", "Cousin") is read in the language of the account.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

TABLE: dict[str, Any] = json.loads(
    (Path(__file__).resolve().parent.parent / "assets" / "relations.json").read_text(encoding="utf-8")
)
ROLES: dict[str, dict[str, Any]] = TABLE["roles"]
LANGUAGES = ("de", "en", "fr")
GENDERS = ("m", "f", "n")
MALE, FEMALE = "m", "f"


@dataclass(frozen=True)
class Kind:
    role: str
    #: ``m`` or ``f`` when the word says it ("Ehefrau", "Sohn"); ``None`` for a word of every gender ("Partner").
    gender: str | None
    lang: str


def key(word: str) -> str:
    return " ".join(str(word).split()).casefold()


def _words() -> dict[str, dict[str, tuple[str, str | None]]]:
    words: dict[str, dict[str, tuple[str, str | None]]] = {}
    for role, entry in ROLES.items():
        for lang in LANGUAGES:
            forms = entry[lang]
            for word in forms:
                genders = {GENDERS[i] for i, other in enumerate(forms) if other == word}
                gender = next(iter(genders)) if len(genders) == 1 and genders != {"n"} else None
                words.setdefault(key(word), {}).setdefault(lang, (role, gender))
    for lang, aliases in TABLE["aliases"].items():
        for word, (role, gender) in aliases.items():
            words.setdefault(key(word), {}).setdefault(lang, (role, None if gender == "n" else gender))
    return words


WORDS = _words()


def language_of(account: Any) -> str:
    """The language a word of several languages is read in: the account's, else its browser's; German otherwise."""
    chosen = str(getattr(account, "language", "") or getattr(account, "browser_language", "") or "")
    base = chosen.lower()[:2]
    return base if base in LANGUAGES else "de"


def read(kind: str, prefer: str = "de") -> Kind | None:
    hits = WORDS.get(key(kind))
    if not hits:
        return None
    lang = prefer if prefer in hits else next(iter(hits))
    role, gender = hits[lang]
    return Kind(role, gender, lang)


def word(role: str, gender: str | None, lang: str) -> str:
    return str(ROLES[role][lang][GENDERS.index(gender if gender in (MALE, FEMALE) else "n")])


def counterpart(kind: str, gender: str | None, prefer: str = "de") -> str:
    """What the other person gets for this contact, when this contact says ``kind`` for them; ``gender`` is this
    contact's, when known."""
    known = read(kind, prefer)
    if known is None:
        return " ".join(str(kind).split())
    return word(ROLES[known.role]["other"], gender, known.lang)


def fits(there: str, here: str, prefer: str = "de") -> bool:
    """Whether ``there`` (on the other person, for this contact) is a fitting other side of ``here`` (on this contact,
    for the other person): of the kind's other side ("Ehemann" or "Ehepartner" for "Ehefrau"), or the same word for a
    kind nexfolk does not know."""
    mine, theirs = read(here, prefer), read(there, prefer)
    if mine is None or theirs is None:
        return mine is None and theirs is None and key(here) == key(there)
    entry = ROLES[mine.role]
    return theirs.role in {entry["other"], *entry.get("also", [])}


def symmetric(kind: str, prefer: str = "de") -> bool:
    """A kind whose other side is of the same kind (spouse, sibling, friend): the same either way round."""
    known = read(kind, prefer)
    return known is not None and ROLES[known.role]["other"] == known.role


def gender_from(kinds: list[str], prefer: str = "de") -> str | None:
    """The gender the kinds others give a person say ("Ehemann", "Vater"), when they agree; else ``None``."""
    said = {known.gender for kind in kinds if (known := read(kind, prefer)) is not None and known.gender}
    return next(iter(said)) if len(said) == 1 else None


def aligned(
    theirs: list[dict[str, str]], this_id: str, here: list[str], gender: str | None, prefer: str = "de"
) -> list[dict[str, str]]:
    """The relations of the other person with this contact's kinds for them (``here``) mirrored: a fitting relation
    of theirs to this contact stays as it is; one that does not fit is replaced in its place by the other side of a
    kind still missing; what is left over goes; what is still missing comes at the end. Nothing doubled."""
    open_kinds = list(here)
    kept: set[int] = set()
    for index, relation in enumerate(theirs):
        if relation["contact"] != this_id:
            continue
        for kind in open_kinds:
            if fits(relation["kind"], kind, prefer):
                open_kinds.remove(kind)
                kept.add(index)
                break
    result: list[dict[str, str]] = []
    for index, relation in enumerate(theirs):
        if relation["contact"] != this_id or index in kept:
            result.append(relation)
        elif open_kinds:
            result.append({"kind": counterpart(open_kinds.pop(0), gender, prefer), "contact": this_id})
    result += [{"kind": counterpart(kind, gender, prefer), "contact": this_id} for kind in open_kinds]
    seen: set[tuple[str, str]] = set()
    unique = []
    for relation in result:
        pair = (key(relation["kind"]), relation["contact"])
        if pair not in seen:
            seen.add(pair)
            unique.append(relation)
    return unique
