"""The mails of the shared account module, through the shared post module: the account module says what to send
(``nexkonten.Mail``), this builds the link from the public address and the token and puts the letter into the outbox
(``services/post_store.py``). The language is the account's, else its browser's at the last sign-in, else the first
operator's, else English (``mailer.language_for``).
"""

from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from ..models import Account
from ..vendor import nexkonten, nexpost
from . import mailer, settings_service
from .post_store import PostStore

logger = logging.getLogger("nexfolk.mail")

#: Where each link leads in the interface.
PAGES = {
    nexkonten.MAIL_RESET: "/reset/",
    nexkonten.MAIL_CONFIRM_EMAIL: "/email/",
}
#: The page "Security" with the signed-in devices: the button of the mail "New sign-in" (post 1.0.0), no token.
SECURITY_PAGE = "/settings/security"


def link_for(db: Session, mail: nexkonten.Mail) -> str:
    if mail.kind == nexkonten.MAIL_NEW_SIGN_IN:
        public = settings_service.public_url(db)
        return f"{public}{SECURITY_PAGE}" if public else ""
    page = PAGES.get(mail.kind)
    if not page or not mail.token:
        return ""
    return f"{settings_service.public_url(db)}{page}{mail.token}"


def can_mail(db: Session) -> bool:
    """A mail server and the public address (a link in a mail never points anywhere a request made up)."""
    return mailer.configured(db) and bool(settings_service.public_url(db))


def send_now(db: Session, mail: nexkonten.Mail | None) -> bool:
    """At once, not through the outbox: "Forgot your password?" (konten 0.3.10; a link whose mail does not go out is
    thrown away by the module). False when nothing went out."""
    if mail is None or not mailer.configured(db):
        return False
    account = db.get(Account, int(mail.account_id)) if str(mail.account_id).isdigit() else None
    language = mailer.language_for(db, account)
    store = PostStore(db)
    try:
        letter = nexpost.letters.from_account_mail(mail, language=language, link=link_for(db, mail))
        nexpost.send.deliver(store.mail_settings(), letter)
    except (nexpost.MailError, ValueError) as exc:
        logger.warning("Mail not sent kind=%s reason=%s", mail.kind, type(exc).__name__)
        nexpost.outbox._note(store, ok=False, error=getattr(exc, "code", "mail_failed"))
        db.commit()
        return False
    nexpost.outbox._note(store, ok=True)
    db.commit()
    return True


def queue(db: Session, mail: nexkonten.Mail | None, *, by: str = "", where: str = "", days: int = 0) -> bool:
    """Into the outbox (committed here); False when nothing went in (no mail, no server, an address the post module
    refuses)."""
    if mail is None or not mailer.configured(db):
        return False
    account = db.get(Account, int(mail.account_id)) if str(mail.account_id).isdigit() else None
    language = mailer.language_for(db, account)
    try:
        letter = nexpost.letters.from_account_mail(mail, language=language, link=link_for(db, mail), by=by,
                                                   where=where, days=days)
    except (nexpost.MailError, ValueError) as exc:
        logger.warning("Mail not queued kind=%s reason=%s", mail.kind, type(exc).__name__)
        return False
    nexpost.outbox.queue(PostStore(db), letter)
    db.commit()
    return True
