"""Devices with the address books (CardDAV): their passwords, the setup link behind the QR code, the profile for Apple
devices, and who a request to ``/dav/`` comes from.

A device password is random (four groups of four letters and digits, about 82 bits), so a plain SHA-256 is enough to
keep it, like a key; it counts nowhere but at ``/dav/``. The setup link holds the password encrypted with the
server's key for ten minutes or until the device first signs in, then it is gone.

The name a device signs in with is the account's name, or the account's name with ``+`` and the start of one book's
id: the profile for iPhone and iPad sets up one account per book that way, so that "Standard-Account" on the phone
names one book (the device test of 24.11.2026: with one account for all books, iOS chose the book of a new contact
itself).
"""

from __future__ import annotations

import base64
import hashlib
import re
import secrets
import uuid
from datetime import timedelta
from typing import Any
from xml.sax.saxutils import escape

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..errors import error
from ..models import Account, utcnow
from ..models_folk import Device, DeviceSetup
from ..security import account_out, decrypt_secret, encrypt_secret, hash_token, new_token

SETUP_MINUTES = 10
NAME_MAX = 80
#: How much of a book's id names it after the ``+`` of the sign-in name.
BOOK_SLUG = 8
_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"
#: Last use is written at most this often: a device asks many times in one sync.
_TOUCH_SECONDS = 60
#: What follows the last ``+`` of a sign-in name when it names a book: the first characters of the book's id.
_SLUG = re.compile(rf"[0-9a-f]{{{BOOK_SLUG}}}")


def dav_name_of(account: Account) -> str:
    """The account's fixed name in every CardDAV address (``accounts.dav_name``): the username it had when it was made
    (0.1.0: its name at the first start of the version with the shared account module), never changed by a rename.
    While it is empty (a database the migration has not seen yet), the name counts, as in 0.1.0."""
    return account.dav_name or account.name


def new_password() -> str:
    return "-".join("".join(secrets.choice(_ALPHABET) for _ in range(4)) for _ in range(4))


def password_hash(password: str) -> str:
    return hashlib.sha256(password.encode("utf-8")).hexdigest()


def clean_name(raw: str) -> str:
    name = (raw or "").strip()
    if not name:
        raise error("device_name_missing", "Give the device a name.", 422, field="name")
    if len(name) > NAME_MAX:
        raise error("device_name_too_long", f"At most {NAME_MAX} characters.", 422, field="name", max=NAME_MAX)
    return name


def create(db: Session, account: Account, name: str, books: list[str] | None) -> tuple[Device, str, str]:
    """A device with its own password and a setup link. Returns the device, the password (shown this once) and the
    link's token."""
    password = new_password()
    device = Device(account_id=account.id, name=clean_name(name), password_hash=password_hash(password), books=books)
    db.add(device)
    db.flush()
    token = new_token()
    db.add(
        DeviceSetup(
            token_hash=hash_token(token),
            account_id=account.id,
            device_id=device.id,
            password_enc=encrypt_secret(password, f"device-setup:{device.id}"),
            expires_at=utcnow() + timedelta(minutes=SETUP_MINUTES),
        )
    )
    db.commit()
    return device, password, token


def own(db: Session, account: Account, device_id: int) -> Device:
    device = db.get(Device, device_id)
    if device is None or device.account_id != account.id:
        raise error("not_found", "Not found.", 404)
    return device


def setup_of(db: Session, token: str) -> DeviceSetup:
    row = db.scalar(select(DeviceSetup).where(DeviceSetup.token_hash == hash_token(token or "")))
    if row is None:
        raise error("setup_invalid", "This setup link is not valid.", 404)
    if row.used_at is not None:
        raise error("setup_used", "This setup link was used already.", 410)
    if row.expires_at <= utcnow():
        row.password_enc = ""
        db.commit()
        raise error("setup_expired", "This setup link has expired.", 410)
    account = db.get(Account, row.account_id)
    device = db.get(Device, row.device_id)
    if account is None or account_out(account) or device is None:
        raise error("setup_invalid", "This setup link is not valid.", 404)
    return row


def use(db: Session, token: str) -> tuple[Account, Device, str]:
    """The device behind the link and its password. Loading the profile again within the ten minutes is fine; the
    link is spent once the device signs in for the first time."""
    row = setup_of(db, token)
    device = db.get(Device, row.device_id)
    account = db.get(Account, row.account_id)
    assert device is not None and account is not None
    return account, device, decrypt_secret(row.password_enc, f"device-setup:{device.id}")


def spend_setups(db: Session, device_id: int) -> None:
    for row in db.scalars(select(DeviceSetup).where(DeviceSetup.device_id == device_id, DeviceSetup.used_at.is_(None))):
        row.used_at = utcnow()
        row.password_enc = ""


def forget_expired(db: Session) -> None:
    db.execute(delete(DeviceSetup).where(DeviceSetup.expires_at <= utcnow() - timedelta(days=1)))
    db.commit()


def lock_out(db: Session, account: Account, device_id: int) -> None:
    """Locked out: the device gets nothing any more, at once; the others go on."""
    db.delete(own(db, account, device_id))
    db.commit()


def program_of(user_agent: str) -> str:
    agent = user_agent or ""
    lowered = agent.lower()
    if "davx5" in lowered or "davdroid" in lowered:
        return "DAVx5"
    if "thunderbird" in lowered:
        return "Thunderbird"
    if "ipad" in lowered:
        return "iPad"
    if "dataaccessd" in lowered or "ios/" in lowered or "iphone" in lowered:
        return "iPhone"
    if "addressbook" in lowered or "macos" in lowered or "mac os" in lowered or "mac+os" in lowered:
        return "Mac"
    if "caldavsynchronizer" in lowered or "outlook" in lowered:
        return "Outlook"
    if "evolution" in lowered:
        return "Evolution"
    return agent.split(" ")[0].split("/")[0][:40]


def split_user(user: str) -> tuple[str, str]:
    """``anna+3f2a91c0`` → (``anna``, ``3f2a91c0``); a plain name has no book. Split at the **last** ``+`` and only
    when the start of a book's id follows: an address with a ``+`` of its own (``anna+x@example.com``) stays whole."""
    user = user.strip()
    name, plus, slug = user.rpartition("+")
    if plus and name and _SLUG.fullmatch(slug):
        return name, slug
    return user, ""


def authenticate(db: Session, header: str, user_agent: str) -> tuple[Account, Device, str] | None:
    """The account, device and book slug behind ``Authorization: Basic``, or ``None``. The device password decides;
    the user must name the same account: its current username, a former one, or its address (the shared account
    module, ``login.background_account``; any case), with ``+`` and a book. So a program set up before a rename goes on
    with the old name. A blocked or deleted account gets nothing."""
    if header[:6].lower() != "basic ":
        return None
    try:
        decoded = base64.b64decode(header[6:].strip(), validate=True).decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        return None
    user, _, password = decoded.partition(":")
    if not password:
        return None
    device = db.scalar(select(Device).where(Device.password_hash == password_hash(password)))
    if device is None:
        return None
    account = db.get(Account, device.account_id)
    if account is None or account_out(account):
        return None
    from ..vendor.nexkonten import login
    from .konten_store import KontenStore

    name, slug = split_user(user)
    named = login.background_account(KontenStore(db), name)
    if named is None or int(named.id) != account.id:
        return None
    now = utcnow()
    if device.last_used_at is None:
        spend_setups(db, device.id)
    program = program_of(user_agent)
    if (
        device.last_used_at is None
        or (now - device.last_used_at).total_seconds() > _TOUCH_SECONDS
        or (program and device.client != program)
    ):
        device.last_used_at = now
        if program:
            device.client = program
        db.commit()
    return account, device, slug


def device_out(row: Device) -> dict[str, Any]:
    return {
        "id": row.id,
        "name": row.name,
        "client": row.client,
        "books": row.books,
        "created_at": row.created_at.isoformat(),
        "last_used_at": row.last_used_at.isoformat() if row.last_used_at else None,
    }


def listing(db: Session, account: Account) -> list[dict[str, Any]]:
    rows = db.scalars(select(Device).where(Device.account_id == account.id).order_by(Device.created_at, Device.id))
    return [device_out(row) for row in rows]


# ---- The profile for Apple devices ----


def mobileconfig(
    *,
    host: str,
    port: int,
    https: bool,
    base: str,
    account: Account,
    device: Device,
    password: str,
    books: list[tuple[str, str]],
) -> bytes:
    """An unsigned configuration profile with one CardDAV account per book (``books``: id and name). iOS shows it as
    "not verified", which is usual for such profiles; the setup page says so."""
    payload_id = f"nexfolk.carddav.{uuid.uuid4()}"
    accounts = ""
    for book_id, book_name in books:
        # The user to sign in with is today's username; the principal is built from the fixed ``dav_name``.
        user = f"{account.name}+{book_id[:BOOK_SLUG]}"
        principal = f"{dav_name_of(account)}+{book_id[:BOOK_SLUG]}"
        accounts += f"""
    <dict>
      <key>CardDAVAccountDescription</key><string>{escape(book_name)}</string>
      <key>CardDAVHostName</key><string>{escape(host)}</string>
      <key>CardDAVPort</key><integer>{port}</integer>
      <key>CardDAVUseSSL</key>{"<true/>" if https else "<false/>"}
      <key>CardDAVUsername</key><string>{escape(user)}</string>
      <key>CardDAVPassword</key><string>{escape(password)}</string>
      <key>CardDAVPrincipalURL</key><string>{escape(f"{base}/dav/principals/{principal}/")}</string>
      <key>PayloadDescription</key><string>{escape(book_name)}</string>
      <key>PayloadDisplayName</key><string>{escape(book_name)}</string>
      <key>PayloadIdentifier</key><string>{escape(payload_id)}.{escape(book_id[:BOOK_SLUG])}</string>
      <key>PayloadType</key><string>com.apple.carddav.account</string>
      <key>PayloadUUID</key><string>{str(uuid.uuid4()).upper()}</string>
      <key>PayloadVersion</key><integer>1</integer>
    </dict>"""
    text = f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>{accounts}
  </array>
  <key>PayloadDescription</key><string>{escape(device.name)}</string>
  <key>PayloadDisplayName</key><string>nexfolk</string>
  <key>PayloadIdentifier</key><string>{escape(payload_id)}</string>
  <key>PayloadRemovalDisallowed</key><false/>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadUUID</key><string>{str(uuid.uuid4()).upper()}</string>
  <key>PayloadVersion</key><integer>1</integer>
</dict>
</plist>
"""
    return text.encode("utf-8")


def sign_profile(body: bytes) -> bytes:
    """The profile signed (CMS, DER) with the operator's certificate, when one is set; else as it is. A certificate
    that cannot be read leaves the profile unsigned and says so in the log, the setup goes on."""
    import logging
    from pathlib import Path

    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.serialization import pkcs7

    from ..config import get_settings

    settings = get_settings()
    if not settings.profile_cert_file or not settings.profile_key_file:
        return body
    try:
        chain = x509.load_pem_x509_certificates(Path(settings.profile_cert_file).read_bytes())
        key = serialization.load_pem_private_key(Path(settings.profile_key_file).read_bytes(), password=None)
        builder = pkcs7.PKCS7SignatureBuilder().set_data(body).add_signer(chain[0], key, hashes.SHA256())  # type: ignore[arg-type]
        for extra in chain[1:]:
            builder = builder.add_certificate(extra)
        return builder.sign(serialization.Encoding.DER, [pkcs7.PKCS7Options.Binary])
    except (OSError, ValueError, TypeError) as exc:
        logging.getLogger("nexfolk.devices").warning(
            "Profile left unsigned: the certificate could not be used (%s)", type(exc).__name__
        )
        return body
