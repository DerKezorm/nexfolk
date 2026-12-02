"""Profile pictures, as in the other nex apps: what comes in is a picture of any kind a phone or camera makes; what is
kept is a square WebP of ``SIZE`` pixels, drawn anew. Nothing of the file that came survives but its pixels: no place,
no device, no hidden second picture, no script in an SVG (an SVG is not taken at all).

Kept in the database next to the account (a few kilobytes), so every backup carries it, and an account deleted for
good takes it along.

Seen by every signed-in account on the server (the shared account module's decision), never by anybody without a
session.
"""

from __future__ import annotations

import io
import logging
import struct
import threading
from collections.abc import Callable

from sqlalchemy.orm import Session

from ..models import Account

logger = logging.getLogger("nexfolk.accounts")

SIZE = 256
#: Larger than any photo a phone takes; above it the file is not even opened.
MAX_BYTES = 20 * 1024 * 1024
#: Pixels of the picture that came (a 1-bit PNG can be tiny on disk and huge in memory).
MAX_PIXELS = 50_000_000
#: One picture at a time: a large photo takes a few hundred MB while it is read, and several at once would press the
#: server.
_ONE_AT_A_TIME = threading.Lock()
#: What phones and cameras make. The decoder opens more (TIFF, PSD, EPS, which would start Ghostscript): not here.
KINDS = {"jpeg", "png", "webp", "gif", "bmp", "heic", "avif"}
_AVIF = {b"avif", b"avis"}
_HEIF = {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1"}

#: The English sentence for each code, for whoever uses the API directly; the page builds its own from the code.
MESSAGES = {
    "avatar_too_large": "The picture is too large.",
    "avatar_not_a_picture": "That is not a picture nexfolk accepts (JPEG, PNG, WebP, GIF, HEIC or AVIF).",
    "photo_too_large": "The picture is too large.",
    "photo_not_a_picture": "That is not a picture nexfolk accepts (JPEG, PNG, WebP, GIF, HEIC or AVIF).",
}

#: A contact's photo goes into its card and onto every phone: a square JPEG (every phone reads it), larger than a
#: profile picture because phones show it full screen on a call, small enough to keep the card well under its limit.
PHOTO_SIZE = 512

#: Who else may see the picture of ``owner_id``: ``rule(db, viewer, owner_id)`` is true for a viewer it lets in.
#: An app that shows pictures to fewer people would add its rules here; nexfolk shows them to every signed-in account.
SeeRule = Callable[[Session, Account, int], bool]
SEE_RULES: list[SeeRule] = []


class AvatarError(ValueError):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code
        self.message = MESSAGES[code]


def sniff(head: bytes) -> str | None:
    """The kind of a file by its first bytes, never by its name."""
    if head.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    if head.startswith((b"GIF87a", b"GIF89a")):
        return "gif"
    if head.startswith(b"BM") and len(head) > 14:
        return "bmp"
    if len(head) >= 12 and head[4:8] == b"ftyp":
        size = struct.unpack(">I", head[:4])[0]
        brands = {head[8:12]} | {head[at : at + 4] for at in range(16, min(size, len(head)) - 3, 4)}
        if brands & _AVIF:
            return "avif"
        if brands & _HEIF:
            return "heic"
    return None


def make(data: bytes) -> bytes:
    """The square WebP of a picture, upright and cut to its middle. ``AvatarError`` for anything else."""
    return _square(data, SIZE, "WEBP", "avatar")


def contact_photo(data: bytes) -> bytes:
    """A contact's photo: the square JPEG of a picture, upright and cut to its middle, nothing else of the file kept
    (no place, no device). ``AvatarError`` with ``photo_…`` codes for anything else."""
    return _square(data, PHOTO_SIZE, "JPEG", "photo")


def card_photo(data: bytes, size: int) -> bytes:
    """A contact's photo for another nex app (verbinden 0.3.0, ``cards.read``): a small square JPEG drawn anew from
    the stored photo, whatever a phone put into the card. ``AvatarError`` with ``photo_…`` codes."""
    return _square(data, size, "JPEG", "photo")


def _square(data: bytes, size: int, kind: str, codes: str) -> bytes:
    if len(data) > MAX_BYTES:
        raise AvatarError(f"{codes}_too_large")
    if sniff(data[:64]) not in KINDS:
        raise AvatarError(f"{codes}_not_a_picture")
    import pillow_heif
    from PIL import Image, ImageOps

    try:
        pillow_heif.register_heif_opener()
        with _ONE_AT_A_TIME, Image.open(io.BytesIO(data)) as image:
            if image.width * image.height > MAX_PIXELS:
                raise AvatarError(f"{codes}_too_large")
            # Made small first, while reading where the format allows (a JPEG at an eighth), so that only one copy of
            # the full picture is ever in memory; turned upright and cut afterwards.
            image.draft("RGB", (size * 4, size * 4))
            image.thumbnail((size * 4, size * 4), Image.Resampling.LANCZOS)
            upright = ImageOps.exif_transpose(image)
            if kind == "JPEG":
                # No transparency in a JPEG: what was transparent turns white, as phones show it.
                rgba = upright.convert("RGBA")
                flat = Image.new("RGB", rgba.size, (255, 255, 255))
                flat.paste(rgba, mask=rgba.getchannel("A"))
                square = ImageOps.fit(flat, (size, size), Image.Resampling.LANCZOS)
                out = io.BytesIO()
                square.save(out, "JPEG", quality=85, optimize=True)
            else:
                square = ImageOps.fit(upright.convert("RGBA"), (size, size), Image.Resampling.LANCZOS)
                out = io.BytesIO()
                square.save(out, kind, quality=85, method=4, exif=b"", xmp=b"")
            return out.getvalue()
    except AvatarError:
        raise
    except Image.DecompressionBombError as exc:
        # Over Pillow's own limit: too large, not "no picture".
        raise AvatarError(f"{codes}_too_large") from exc
    except Exception as exc:
        # A broken or hostile picture fails in the decoder's own way.
        logger.info("A picture could not be read: %s", type(exc).__name__)
        raise AvatarError(f"{codes}_not_a_picture") from exc


def may_see(db: Session, viewer: Account, owner_id: int) -> bool:
    """Every signed-in account on the server (draft "Konten", part 2: "Wer sieht Profilbilder: alle angemeldeten Konten
    auf dem Server", in every app the same; the account list and shared address books show them). Never public:
    the route asks for a session. ``SEE_RULES`` stays for a stricter app; nexfolk has none."""
    del db, owner_id
    return viewer is not None
