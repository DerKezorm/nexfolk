"""The symbols of nexfolk from its mark (``src/components/Logo.tsx``, the card file in plum): the favicon
``public/logo.svg`` (light and dark as the system is) and the PNGs an installed web app takes (``public/icons``).

Run again after the mark changes, from ``frontend/``: ``python3 scripts/symbols.py``. Needs ``rsvg-convert`` (librsvg).
The colours are those of ``LOGO_COLORS`` in ``Logo.tsx``; a test holds both the same.
"""

from __future__ import annotations

import subprocess
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
PUBLIC = HERE / "public"

LIGHT = {"tile": "#ffffff", "border": "#8a4f7d", "border_opacity": ".4", "card": "#8a4f7d", "person": "#7a3f6d"}
DARK = {"tile": "#170f15", "border": "#c48ab5", "border_opacity": ".45", "card": "#c48ab5", "person": "#e0bfd6"}


def _inner(card: str, person: str) -> str:
    """The card on its stand, in the 64 × 64 box of the mark."""
    return (
        f'<rect x="12" y="14" width="40" height="28" rx="6" fill="none" stroke="{card}" stroke-width="4.5"/>'
        f'<path d="M22 9v7M42 9v7" stroke="{card}" stroke-width="4.5" stroke-linecap="round"/>'
        f'<circle cx="25" cy="26" r="4.5" fill="{person}"/>'
        f'<path d="M34 24h10M34 31h7" stroke="{person}" stroke-width="3.5" stroke-linecap="round"/>'
        f'<path d="M32 42v11M21 54h22" stroke="{card}" stroke-width="4.5" stroke-linecap="round"/>'
    )


def favicon() -> str:
    """The tile with its fine border; dark when the system is dark."""
    style = (
        f".t{{fill:{LIGHT['tile']}}}.b{{stroke:{LIGHT['border']};stroke-opacity:{LIGHT['border_opacity']}}}"
        f".c{{stroke:{LIGHT['card']}}}.p{{fill:{LIGHT['person']}}}.q{{stroke:{LIGHT['person']}}}"
        f"@media (prefers-color-scheme:dark){{.t{{fill:{DARK['tile']}}}.b{{stroke:{DARK['border']};"
        f"stroke-opacity:{DARK['border_opacity']}}}.c{{stroke:{DARK['card']}}}.p{{fill:{DARK['person']}}}"
        f".q{{stroke:{DARK['person']}}}}}"
    )
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">'
        f"<style>{style}</style>"
        '<rect class="t" x="2" y="2" width="60" height="60" rx="16"/>'
        '<rect class="b" x="2.75" y="2.75" width="58.5" height="58.5" rx="15.3" fill="none" stroke-width="1.5"/>'
        '<rect class="c" x="12" y="14" width="40" height="28" rx="6" fill="none" stroke-width="4.5"/>'
        '<path class="c" d="M22 9v7M42 9v7" stroke-width="4.5" stroke-linecap="round"/>'
        '<circle class="p" cx="25" cy="26" r="4.5"/>'
        '<path class="q" d="M34 24h10M34 31h7" stroke-width="3.5" stroke-linecap="round"/>'
        '<path class="c" d="M32 42v11M21 54h22" stroke-width="4.5" stroke-linecap="round"/>'
        "</svg>\n"
    )


def tile(look: dict[str, str]) -> str:
    """The tile as in the app (rounded corners, the rest see-through): the symbol "any"."""
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
        f'<rect x="2" y="2" width="60" height="60" rx="16" fill="{look["tile"]}"/>'
        f'<rect x="2.75" y="2.75" width="58.5" height="58.5" rx="15.3" fill="none" stroke="{look["border"]}" '
        f'stroke-opacity="{look["border_opacity"]}" stroke-width="1.5"/>'
        f"{_inner(look['card'], look['person'])}</svg>"
    )


def full(look: dict[str, str], scale: float) -> str:
    """The ground to every edge, the card in the middle at ``scale``: the system cuts its own shape (maskable: the
    card inside the safe circle of 80 %; iPhone rounds the corners itself)."""
    offset = 32 * (1 - scale)
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
        f'<rect width="64" height="64" fill="{look["tile"]}"/>'
        f'<g transform="translate({offset:.3f} {offset:.3f}) scale({scale})">{_inner(look["card"], look["person"])}</g>'
        "</svg>"
    )


def png(svg: str, size: int, target: Path) -> None:
    with tempfile.NamedTemporaryFile("w", suffix=".svg", delete=False) as handle:
        handle.write(svg)
    try:
        subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), "-o", str(target), handle.name], check=True)
    finally:
        Path(handle.name).unlink()


def main() -> None:
    (PUBLIC / "logo.svg").write_text(favicon(), encoding="utf-8")
    icons = PUBLIC / "icons"
    icons.mkdir(exist_ok=True)
    for size in (192, 512):
        png(tile(LIGHT), size, icons / f"icon-{size}.png")
        png(full(LIGHT, 0.7), size, icons / f"maskable-{size}.png")
    png(full(LIGHT, 0.78), 180, icons / "apple-touch-icon.png")


if __name__ == "__main__":
    main()
