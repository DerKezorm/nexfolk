"""vCards: the standard fields nexfolk shows, read from any card, and written back without losing the rest.

A phone keeps its own lines in a card (Apple's ``X-ABLabel`` and ``X-ADDRESSING-GRAMMAR``, a crop of the photo, a
``pref`` on the first number). nexfolk keeps the card as it came and only reads the standard fields out of it. When
somebody changes a field in nexfolk, only the lines of that field are written anew; every other line stays as it was.

The fields (``Fields``) are those every address book on every phone understands alike: the name in its parts, a
nickname, company, department and position, phones (mobile, home, work, home fax, work fax, pager), mail, postal
addresses and web addresses (home or work), the birthday, a note and a photo.
"""

from __future__ import annotations

import base64
import binascii
import quopri
import re
import uuid
from dataclasses import asdict, dataclass, field
from typing import Any

PHONE_KINDS = ("mobile", "home", "work", "home_fax", "work_fax", "pager")
PLACE_KINDS = ("home", "work")

#: The groups of lines nexfolk writes anew when their field changes, by property name.
GROUPS: dict[str, tuple[str, ...]] = {
    "name": ("N", "FN"),
    "nickname": ("NICKNAME",),
    "org": ("ORG", "TITLE"),
    "phones": ("TEL",),
    "emails": ("EMAIL",),
    "addresses": ("ADR",),
    "urls": ("URL",),
    "birthday": ("BDAY",),
    "note": ("NOTE",),
    # Apple's crop and hash describe the photo there was: with a new photo (or none) they go too.
    "photo": ("PHOTO", "X-ABCROP-RECTANGLE", "X-IMAGEHASH", "X-IMAGETYPE"),
}
#: Lines that only describe another line of the same group (``item1.X-ABLabel`` beside ``item1.ADR``).
_COMPANIONS = ("X-ABLABEL", "X-ABADR")


@dataclass
class Fields:
    prefix: str = ""
    given: str = ""
    middle: str = ""
    family: str = ""
    suffix: str = ""
    nickname: str = ""
    org: str = ""
    department: str = ""
    title: str = ""
    phones: list[dict[str, str]] = field(default_factory=list)
    emails: list[dict[str, str]] = field(default_factory=list)
    addresses: list[dict[str, str]] = field(default_factory=list)
    urls: list[dict[str, str]] = field(default_factory=list)
    #: ``YYYY-MM-DD``, or ``--MM-DD`` without a year; empty without a birthday.
    birthday: str = ""
    note: str = ""
    #: The photo as JPEG or PNG bytes, base64; empty without one.
    photo: str = ""
    photo_type: str = ""

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


class VCardError(ValueError):
    pass


# ---- Lines ----


@dataclass
class Line:
    group: str
    name: str
    params: list[tuple[str, str]]
    value: str

    def types(self) -> set[str]:
        """TYPE values in upper case, from ``TYPE=a,b``, repeated ``TYPE=`` and the bare parameters of vCard 2.1."""
        found: set[str] = set()
        for key, value in self.params:
            if key == "TYPE":
                found.update(part.strip().strip('"').upper() for part in value.split(",") if part.strip())
            elif value == "" and key not in ("ENCODING", "CHARSET", "VALUE"):
                found.add(key)
        return found

    def param(self, key: str) -> str:
        return next((value for name, value in self.params if name == key), "")


def unfold(text: str) -> list[str]:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    out: list[str] = []
    for raw in text.split("\n"):
        if raw[:1] in (" ", "\t") and out:
            out[-1] += raw[1:]
        elif out and out[-1].endswith("=") and "QUOTED-PRINTABLE" in out[-1].split(":", 1)[0].upper():
            # vCard 2.1: a quoted-printable value goes on after a soft line break.
            out[-1] = out[-1][:-1] + raw
        else:
            out.append(raw)
    return [line for line in out if line.strip()]


_NAME = re.compile(r"^(?:([A-Za-z0-9-]+)\.)?([A-Za-z0-9-]+)")


def parse_line(raw: str) -> Line | None:
    # The value starts at the first colon outside a quoted parameter.
    quoted = False
    for index, char in enumerate(raw):
        if char == '"':
            quoted = not quoted
        elif char == ":" and not quoted:
            head, value = raw[:index], raw[index + 1 :]
            break
    else:
        return None
    parts = _split_params(head)
    found = _NAME.match(parts[0])
    if not found:
        return None
    params: list[tuple[str, str]] = []
    for part in parts[1:]:
        key, _, val = part.partition("=")
        params.append((key.strip().upper(), val.strip()))
    line = Line(found.group(1) or "", found.group(2).upper(), params, value)
    if line.param("ENCODING").upper() in ("QUOTED-PRINTABLE", "Q"):
        charset = line.param("CHARSET") or "utf-8"
        try:
            line.value = quopri.decodestring(line.value.encode("latin-1", "replace")).decode(charset, "replace")
        except LookupError:
            line.value = quopri.decodestring(line.value.encode("latin-1", "replace")).decode("utf-8", "replace")
        line.params = [(k, v) for k, v in line.params if k not in ("ENCODING", "CHARSET")]
    return line


def _split_params(head: str) -> list[str]:
    parts, current, quoted = [], "", False
    for char in head:
        if char == '"':
            quoted = not quoted
        if char == ";" and not quoted:
            parts.append(current)
            current = ""
        else:
            current += char
    parts.append(current)
    return parts


def unescape(value: str) -> str:
    out, index = [], 0
    while index < len(value):
        char = value[index]
        if char == "\\" and index + 1 < len(value):
            nxt = value[index + 1]
            out.append("\n" if nxt in "nN" else nxt)
            index += 2
        else:
            out.append(char)
            index += 1
    return "".join(out)


def split_structured(value: str) -> list[str]:
    """The parts of N, ADR and ORG: split at every ``;`` that is not escaped, each part unescaped."""
    parts, current, index = [], "", 0
    while index < len(value):
        char = value[index]
        if char == "\\" and index + 1 < len(value):
            current += value[index : index + 2]
            index += 2
            continue
        if char == ";":
            parts.append(unescape(current))
            current = ""
        else:
            current += char
        index += 1
    parts.append(unescape(current))
    return parts


def escape(value: str) -> str:
    """A value for a line of the card. Every line break, ``\\r`` alone included, becomes ``\\n``: a raw one would end
    the line, and what follows would be a property of its own (or a second card)."""
    value = value.replace("\r\n", "\n").replace("\r", "\n")
    return value.replace("\\", "\\\\").replace("\n", "\\n").replace(",", "\\,").replace(";", "\\;")


def _one_line(value: str) -> str:
    """A value written as it is (a mail address, a web address): no control character, so no line break either."""
    return "".join(char for char in value if char >= " " and char != "\x7f")


def fold(line: str) -> str:
    """Lines longer than 75 octets go on in the next line after a space, never inside a character."""
    if len(line.encode("utf-8")) <= 75:
        return line
    pieces, current, limit = [], b"", 75
    for char in line:
        encoded = char.encode("utf-8")
        if len(current) + len(encoded) > limit:
            pieces.append(current.decode("utf-8"))
            current, limit = b"", 74
        current += encoded
    pieces.append(current.decode("utf-8"))
    return "\r\n ".join(pieces)


# ---- Reading ----


def cards(text: str) -> list[list[Line]]:
    """Every card of a text (a file may hold many), each as its lines between BEGIN and END."""
    found: list[list[Line]] = []
    current: list[Line] | None = None
    for raw in unfold(text):
        line = parse_line(raw)
        if line is None:
            continue
        if line.name == "BEGIN" and line.value.strip().upper() == "VCARD":
            current = []
        elif line.name == "END" and line.value.strip().upper() == "VCARD":
            if current is not None:
                found.append(current)
            current = None
        elif current is not None:
            current.append(line)
    return found


def _phone_kind(types: set[str]) -> str:
    if "FAX" in types:
        return "work_fax" if "WORK" in types else "home_fax"
    if "PAGER" in types:
        return "pager"
    if types & {"CELL", "IPHONE", "MOBILE"}:
        return "mobile"
    if "WORK" in types:
        return "work"
    return "home"


def _place_kind(types: set[str]) -> str:
    return "work" if "WORK" in types else "home"


#: The year Apple puts into a birthday without one (``X-APPLE-OMIT-YEAR``).
OMITTED_YEAR = "1604"


def without_omitted_year(birthday: str) -> str:
    """A birthday in Apple's stand-in year (``1604-MM-DD``) is one without its year (``--MM-DD``); nobody alive was
    born then, so it counts as left out even where the card does not say so. Any other value stays as it is."""
    match = re.fullmatch(OMITTED_YEAR + r"-(\d{2})-(\d{2})", birthday or "")
    return f"--{match.group(1)}-{match.group(2)}" if match else birthday


def birthday_of(line: Line) -> str:
    value = line.value.strip()
    omit_year = line.param("X-APPLE-OMIT-YEAR")
    match = re.match(r"^(\d{4})-?(\d{2})-?(\d{2})", value)
    if match:
        year, month, day = match.groups()
        if (omit_year and omit_year == year) or year == OMITTED_YEAR:
            return f"--{month}-{day}"
        return f"{year}-{month}-{day}"
    match = re.match(r"^--(\d{2})-?(\d{2})", value)
    if match:
        return f"--{match.group(1)}-{match.group(2)}"
    return ""


def read(lines: list[Line]) -> Fields:
    fields = Fields()
    fn = ""
    for line in lines:
        name = line.name
        if name == "N":
            parts = split_structured(line.value) + [""] * 5
            fields.family, fields.given, fields.middle, fields.prefix, fields.suffix = (p.strip() for p in parts[:5])
        elif name == "FN":
            fn = unescape(line.value).strip()
        elif name == "NICKNAME" and not fields.nickname:
            fields.nickname = unescape(line.value.split(",")[0]).strip()
        elif name == "ORG":
            parts = split_structured(line.value) + [""]
            fields.org, fields.department = parts[0].strip(), "; ".join(p.strip() for p in parts[1:] if p.strip())
        elif name == "TITLE":
            fields.title = unescape(line.value).strip()
        elif name == "TEL":
            value = line.value.strip()
            if value.lower().startswith("tel:"):
                value = value[4:]
            if value:
                fields.phones.append({"kind": _phone_kind(line.types()), "value": unescape(value)})
        elif name == "EMAIL":
            value = unescape(line.value).strip()
            if value.lower().startswith("mailto:"):
                value = value[7:]
            if value:
                fields.emails.append({"kind": _place_kind(line.types()), "value": value})
        elif name == "ADR":
            parts = split_structured(line.value) + [""] * 7
            street = ", ".join(p.strip() for p in (parts[1], parts[2]) if p.strip())
            address = {
                "kind": _place_kind(line.types()),
                "street": street,
                "city": parts[3].strip(),
                "region": parts[4].strip(),
                "postcode": parts[5].strip(),
                "country": parts[6].strip(),
            }
            if any(address[key] for key in ("street", "city", "region", "postcode", "country")):
                fields.addresses.append(address)
        elif name == "URL":
            value = unescape(line.value).strip()
            if value:
                fields.urls.append({"kind": _place_kind(line.types()), "value": value})
        elif name == "BDAY":
            fields.birthday = birthday_of(line)
        elif name == "NOTE":
            fields.note = unescape(line.value)
        elif name == "PHOTO" and not fields.photo:
            fields.photo, fields.photo_type = _photo_of(line)
    if not (fields.given or fields.family or fields.org) and fn:
        # A card with only FN (some exports): the whole name as the given name.
        fields.given = fn
    return fields


def _photo_of(line: Line) -> tuple[str, str]:
    value = line.value.strip()
    kind = (line.param("TYPE") or "").upper()
    if value.startswith("data:"):
        head, _, data = value.partition(",")
        kind = "PNG" if "png" in head.lower() else "JPEG"
        value = data
    elif value.startswith(("http:", "https:")):
        return "", ""
    try:
        raw = base64.b64decode(value, validate=False)
    except (binascii.Error, ValueError):
        return "", ""
    if not raw:
        return "", ""
    if raw[:8] == b"\x89PNG\r\n\x1a\n":
        kind = "PNG"
    elif raw[:2] == b"\xff\xd8":
        kind = "JPEG"
    return base64.b64encode(raw).decode("ascii"), kind or "JPEG"


def uid_of(lines: list[Line]) -> str:
    return next((line.value.strip() for line in lines if line.name == "UID"), "")


def version_of(lines: list[Line]) -> str:
    return next((line.value.strip() for line in lines if line.name == "VERSION"), "3.0")


def parse(text: str) -> tuple[list[Line], Fields]:
    """The one card of a text (what a phone sends), with its fields."""
    found = cards(text)
    if len(found) != 1:
        raise VCardError("Expected exactly one vCard.")
    return found[0], read(found[0])


# ---- Writing ----


def display_name(fields: Fields) -> str:
    person = " ".join(
        part for part in (fields.prefix, fields.given, fields.middle, fields.family, fields.suffix) if part
    )
    return person or fields.org or fields.nickname


_PHONE_TYPES = {
    "mobile": "CELL",
    "home": "HOME",
    "work": "WORK",
    "home_fax": "HOME,FAX",
    "work_fax": "WORK,FAX",
    "pager": "PAGER",
}


def _lines_for(group: str, fields: Fields) -> list[str]:
    if group == "name":
        n = ";".join(
            escape(part) for part in (fields.family, fields.given, fields.middle, fields.prefix, fields.suffix)
        )
        return ["N:" + n, "FN:" + escape(display_name(fields))]
    if group == "nickname":
        return ["NICKNAME:" + escape(fields.nickname)] if fields.nickname else []
    if group == "org":
        out = []
        if fields.org or fields.department:
            out.append("ORG:" + escape(fields.org) + (";" + escape(fields.department) if fields.department else ""))
        if fields.title:
            out.append("TITLE:" + escape(fields.title))
        return out
    if group == "phones":
        return [
            f"TEL;TYPE={_PHONE_TYPES.get(p['kind'], 'HOME')}:{escape(p['value'])}" for p in fields.phones if p["value"]
        ]
    if group == "emails":
        return [
            f"EMAIL;TYPE=INTERNET,{'WORK' if e['kind'] == 'work' else 'HOME'}:{_one_line(e['value'])}"
            for e in fields.emails
            if e["value"]
        ]
    if group == "addresses":
        return [
            f"ADR;TYPE={'WORK' if a['kind'] == 'work' else 'HOME'}:;;{escape(a['street'])};{escape(a['city'])};"
            f"{escape(a['region'])};{escape(a['postcode'])};{escape(a['country'])}"
            for a in fields.addresses
        ]
    if group == "urls":
        return [
            f"URL;TYPE={'WORK' if u['kind'] == 'work' else 'HOME'}:{_one_line(u['value'])}"
            for u in fields.urls
            if u["value"]
        ]
    if group == "birthday":
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", fields.birthday):
            return ["BDAY:" + fields.birthday]
        # Without its year the way Apple writes it (iPhone, iPad, Mac, iCloud; DAVx5 reads it too): a stand-in year
        # the card names as left out, so that the day reaches the phone and no age is made of it.
        match = re.fullmatch(r"--(\d{2})-(\d{2})", fields.birthday)
        if match:
            return [f"BDAY;X-APPLE-OMIT-YEAR={OMITTED_YEAR}:{OMITTED_YEAR}-{match.group(1)}-{match.group(2)}"]
        return []
    if group == "note":
        return ["NOTE:" + escape(fields.note)] if fields.note else []
    if group == "photo":
        return [f"PHOTO;ENCODING=b;TYPE={fields.photo_type or 'JPEG'}:{fields.photo}"] if fields.photo else []
    raise KeyError(group)


def _comparable(fields: Fields, group: str) -> Any:
    data = fields.as_dict()
    keys = {
        "name": ("prefix", "given", "middle", "family", "suffix"),
        "org": ("org", "department", "title"),
        "photo": ("photo", "photo_type"),
    }.get(group, (group,))
    if group == "birthday":
        return data["birthday"]
    return [data[key] for key in keys]


def _raw(line: Line) -> str:
    head = (line.group + "." if line.group else "") + line.name
    for key, value in line.params:
        head += f";{key}={value}" if value != "" else f";{key}"
    return head + ":" + line.value


def write(lines: list[Line] | None, old: Fields | None, new: Fields, uid: str) -> str:
    """The card with ``new``: a new card when there is none, else the old lines with only the changed fields new."""
    if lines is None:
        body = ["VERSION:3.0", "PRODID:-//nexfolk//EN", "UID:" + uid]
        for group in GROUPS:
            body += _lines_for(group, new)
        return _card(body)
    old = old or read(lines)
    changed = {group for group in GROUPS if _comparable(old, group) != _comparable(new, group)}
    # A card without N or FN gets them, whatever else changed: both are required.
    if not any(line.name == "N" for line in lines) or not any(line.name == "FN" for line in lines):
        changed.add("name")
    dropped = {name for group in changed for name in GROUPS[group]}
    dropped_groups = {line.group for line in lines if line.group and line.name in dropped}
    kept = [
        line
        for line in lines
        if line.name not in dropped
        and not (line.group in dropped_groups and line.name in _COMPANIONS)
        and line.name not in ("REV",)
    ]
    body = [_raw(line) for line in kept]
    if not any(line.name == "UID" for line in kept):
        body.insert(0, "UID:" + uid)
    if not any(line.name == "VERSION" for line in kept):
        body.insert(0, "VERSION:3.0")
    for group in GROUPS:
        if group in changed:
            body += _lines_for(group, new)
    return _card(body)


def with_uid(text: str, uid: str) -> str:
    """The card with another UID (a copy of it): the UID line is written anew where it stood, every other line stays
    as it was, the phone's own lines and the photo included."""
    lines, fields = parse(text)
    lines = [Line(line.group, line.name, line.params, uid) if line.name == "UID" else line for line in lines]
    return write(lines, fields, fields, uid)


def _card(body: list[str]) -> str:
    from datetime import UTC, datetime

    rev = "REV:" + datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    version = [line for line in body if line.upper().startswith("VERSION:")]
    rest = [line for line in body if not line.upper().startswith("VERSION:")]
    return "\r\n".join(fold(line) for line in ["BEGIN:VCARD", *version[:1], *rest, rev, "END:VCARD"]) + "\r\n"


def new_uid() -> str:
    return str(uuid.uuid4()).upper()
