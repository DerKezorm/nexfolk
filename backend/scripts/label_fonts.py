"""Makes the fonts of the address labels (``app/assets/fonts``) from the one the interface ships.

The interface has Inter as a variable web font (Fontsource, in ``frontend/node_modules``). A PDF needs static TrueType
files: this script fixes the weight of each cut, joins the Latin, Latin Extended, Greek, Cyrillic and Vietnamese parts
into one file, and writes them next to the licence. Inter has no Reserved Font Name and keeps its own.

Only needed when the fonts change; not part of the app. Needs ``fonttools`` and ``brotli``:

    pip install fonttools brotli
    python scripts/label_fonts.py
"""

from __future__ import annotations

import shutil
import sys
import tempfile
from pathlib import Path

from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

BACKEND = Path(__file__).resolve().parent.parent
SOURCE = BACKEND.parent / "frontend" / "node_modules" / "@fontsource-variable" / "inter"
TARGET = BACKEND / "app" / "assets" / "fonts"

#: file name -> (weight, style name)
CUTS = {"Inter-Regular.ttf": (400, "Regular"), "Inter-SemiBold.ttf": (600, "SemiBold")}
PARTS = ("latin", "latin-ext", "greek", "cyrillic", "vietnamese")


def fixed(path: Path, weight: int, out: Path) -> None:
    font = TTFont(path)
    axes = {axis.axisTag: axis.defaultValue for axis in font["fvar"].axes}
    axes["wght"] = weight
    instantiateVariableFont(font, axes, inplace=True)
    font.flavor = None
    font.save(out)


def rename(font: TTFont, style: str) -> None:
    names = font["name"]
    family = "Inter"
    full = f"{family} {style}"
    postscript = f"{family}-{style}"
    copyright_line = names.getDebugName(0) or ""
    if "STAT" in font:
        del font["STAT"]
    for record in list(names.names):
        if record.nameID in (16, 17, 21, 22, 25) or record.nameID >= 256:
            names.removeNames(nameID=record.nameID)
    ribbi = style in ("Regular", "Bold")
    entries = [(0, copyright_line), (1, family if ribbi else full), (2, style if ribbi else "Regular"),
               (3, f"nexfolk:{postscript}"), (4, full), (6, postscript)]
    if not ribbi:
        entries += [(16, family), (17, style)]
    for name_id, value in entries:
        names.setName(value, name_id, 3, 1, 0x409)
        names.setName(value, name_id, 1, 0, 0)


def main() -> int:
    if not SOURCE.is_dir():
        print("Install the frontend first (npm ci in frontend/).", file=sys.stderr)
        return 1
    TARGET.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as scratch:
        work = Path(scratch)
        for name, (weight, style) in CUTS.items():
            parts = []
            for part in PARTS:
                out = work / f"{name}.{part}.ttf"
                fixed(SOURCE / "files" / f"inter-{part}-wght-normal.woff2", weight, out)
                parts.append(str(out))
            merged = Merger().merge(parts)
            rename(merged, style)
            merged.save(TARGET / name)
            print(name, (TARGET / name).stat().st_size)
    shutil.copyfile(SOURCE / "LICENSE", TARGET / "Inter-OFL.txt")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
