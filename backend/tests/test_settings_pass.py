"""The settings pass (konten 1.1.0, post 1.1.0): the theme at the account, the link that proves an address, Server ›
Sign-in with the module's rules and "Ready for the internet?", Server › Mail. The old ways answer as before."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.models import Account
from app.services import settings_service

from .conftest import PASSWORD


def test_the_theme_is_kept_at_the_account_and_the_browsers_value_taken_once(client: TestClient,
                                                                          operator: Account) -> None:
    assert client.get("/api/auth/me").json()["theme"] == ""
    # The first load after the update: the browser's value of before, once.
    assert client.post("/api/me/theme/adopt", json={"theme": "dark"}).json() == {"theme": "dark"}
    assert client.post("/api/me/theme/adopt", json={"theme": "light"}).json() == {"theme": "dark"}
    changed = client.put("/api/me/theme", json={"theme": "system"})
    assert changed.status_code == 200 and changed.json()["theme"] == "system"
    assert client.put("/api/me/theme", json={"theme": "paper"}).status_code == 422
    with SessionLocal() as db:
        assert db.get(Account, operator.id).theme == "system"


def test_a_link_proves_the_address_only_with_a_mail_server(client: TestClient, operator: Account) -> None:
    refused = client.post("/api/me/email/prove")
    assert refused.status_code == 409 and refused.json()["detail"]["code"] == "mail_off"
    assert client.get("/api/auth/me").json()["mail_server"] is False


def test_server_sign_in_has_the_modules_rules_and_the_old_way_too(client: TestClient, operator: Account) -> None:
    view = client.get("/api/server/sign-in").json()
    assert view["password_login"] is True and view["password_may_go_off"] is False
    assert view["factor_may_go_on"] is False, "the operator has no second factor of its own"
    # Without an active provider the password sign-in stays on, on both ways.
    off = client.put("/api/server/sign-in", json={"password_login": False})
    assert off.status_code == 409 and off.json()["detail"]["code"] == "provider_first"
    old = client.put("/api/settings", json={"password_login": False})
    assert old.status_code == 409 and old.json()["detail"]["code"] == "provider_first"
    # The second factor for everybody needs an own one first.
    on = client.put("/api/server/sign-in", json={"factor_required": True})
    assert on.status_code == 409 and on.json()["detail"]["code"] == "own_second_factor_first"
    # With an own second factor it goes on; off again only with the own password.
    from app.services import totp

    with SessionLocal() as db:
        db.get(Account, operator.id).totp_secret_enc = totp.seal_seed(totp.generate_seed())
        db.commit()
    assert client.get("/api/server/sign-in").json()["factor_may_go_on"] is True
    assert client.put("/api/server/sign-in", json={"factor_required": True}).json()["factor_required"] is True
    with SessionLocal() as db:
        assert settings_service.get(db, "two_factor_required") is True
    without = client.put("/api/server/sign-in", json={"factor_required": False})
    assert without.status_code in (401, 403), without.text
    done = client.put("/api/server/sign-in", json={"factor_required": False, "current_password": PASSWORD})
    assert done.status_code == 200 and done.json()["factor_required"] is False


def test_ready_for_the_internet_says_what_is_open(client: TestClient, operator: Account) -> None:
    found = client.get("/api/server/sign-in/readiness").json()
    keys = [point["key"] for point in found["points"]]
    assert keys[:3] == ["address", "factorForAll", "ownAccount"] and "brake" in keys
    assert found["state"] in ("warn", "bad") and found["open"] >= 1


def test_server_mail_shows_the_server_never_the_password(client: TestClient, operator: Account) -> None:
    saved = client.put("/api/server/mail", json={"host": "smtp.example.com", "port": 587, "security": "starttls",
                                                 "user": "folk@example.com", "password": "a-secret-of-the-server",
                                                 "sender": "folk@example.com", "sender_name": ""})
    assert saved.status_code == 200, saved.text
    assert "a-secret-of-the-server" not in saved.text
    # The old way reads the same server.
    assert client.get("/api/settings").json()["smtp_host"] == "smtp.example.com"
    member = TestClient(client.app, base_url="http://testserver")
    assert member.get("/api/server/mail").status_code == 401


def test_an_account_that_is_out_gets_no_birthday_mail_and_its_books_read_along_stand_still(client: TestClient,
                                                                                           operator: Account) -> None:
    """E38: while an account is blocked or deleted, neither the birthday mail nor the sync of its books read along
    takes it; the link stays, and both go on when it is back."""
    from app.models_folk import AddressBook, SourceLink
    from app.services import accounts, birthdays, readalong

    from .conftest import make_account

    kim = make_account("kim")
    with SessionLocal() as db:
        book = AddressBook(owner_id=kim.id, name="Read along", source_kind="carddav")
        db.add(book)
        db.flush()
        db.add(SourceLink(book_id=book.id, account_id=kim.id, kind="carddav", url="https://dav.example.com/", user="kim",
                          password_enc=""))
        db.commit()

    def taken() -> tuple[bool, bool]:
        with SessionLocal() as db:
            return (any(link.account_id == kim.id for link in readalong.links_due(db)),
                    any(row.id == kim.id for row in birthdays.reached(db)))

    assert taken() == (True, True)
    for out, back in ((accounts.block, accounts.unblock), (accounts.delete_account, accounts.restore_account)):
        with SessionLocal() as db:
            out(db, db.get(Account, kim.id))
        assert taken() == (False, False)
        with SessionLocal() as db:
            assert db.query(SourceLink).filter_by(account_id=kim.id).count() == 1, "the link stays"
            back(db, db.get(Account, kim.id))
        assert taken() == (True, True)


def test_a_share_with_a_deleted_account_is_unseen_and_comes_back_with_it(client: TestClient, operator: Account) -> None:
    """E33: a deleted account keeps its shares for its 30 days, nobody sees them, and bringing it back shows them
    again."""
    from app.models_folk import BookShare
    from app.services import accounts, folk

    from .conftest import make_account

    kim = make_account("kim")
    with SessionLocal() as db:
        owner = db.get(Account, operator.id)
        book = folk.create_book(db, owner, "Family", "#8a4f7d")
        folk.grant(db, book.id, kim.id, "edit")
        db.commit()
        book_id = book.id

    def shared() -> list[int]:
        with SessionLocal() as db:
            found = next(entry for entry in folk.books_out(db, db.get(Account, operator.id)) if entry["id"] == book_id)
            return [entry["account"] for entry in found["shares"]]

    assert shared() == [kim.id]
    with SessionLocal() as db:
        accounts.delete_account(db, db.get(Account, kim.id))
    assert shared() == []
    with SessionLocal() as db:
        assert db.query(BookShare).filter_by(account_id=kim.id).count() == 1, "the share stays for the 30 days"
        accounts.restore_account(db, db.get(Account, kim.id))
    assert shared() == [kim.id]


def test_api_keys_rest_while_the_account_is_out_and_go_only_with_it_for_good(client: TestClient,
                                                                            operator: Account) -> None:
    """E41: blocking or deleting an account lets its API keys rest (refused), unblocking or bringing it back makes them
    valid again; only removing the account for good takes them away. Paired devices' tokens end as before."""
    from datetime import timedelta

    from app.models import TOKEN_DEVICE, ApiToken, utcnow
    from app.services import accounts

    from .conftest import make_account, new_client

    kim = make_account("kim")
    with new_client(kim) as browser:
        made = browser.post("/api/connections/keys", json={"kind": "api", "name": "script", "right": "read"})
        assert made.status_code == 201, made.text
        secret = made.json()["secret"]
    with SessionLocal() as db:
        db.add(ApiToken(account_id=kim.id, kind=TOKEN_DEVICE, name="iPhone", token_hash="d" * 64, prefix="nfd_"))
        db.commit()

    def probe() -> int:
        return client.get("/api/v1/me", headers={"Authorization": f"Bearer {secret}"}).status_code

    def kinds() -> list[str]:
        with SessionLocal() as db:
            return sorted(row.kind for row in db.query(ApiToken).filter_by(account_id=kim.id))

    assert probe() == 200
    with SessionLocal() as db:
        accounts.block(db, db.get(Account, kim.id))
    assert probe() == 401 and kinds() == ["api"], "the key rests, the paired device's token ends"
    with SessionLocal() as db:
        accounts.unblock(db, db.get(Account, kim.id))
    assert probe() == 200
    with SessionLocal() as db:
        accounts.delete_account(db, db.get(Account, kim.id))
    assert probe() == 401 and kinds() == ["api"]
    with SessionLocal() as db:
        accounts.restore_account(db, db.get(Account, kim.id))
    assert probe() == 200
    with SessionLocal() as db:
        accounts.delete_account(db, db.get(Account, kim.id))
        row = db.get(Account, kim.id)
        row.deleted_at = utcnow() - timedelta(days=31)
        db.commit()
        assert accounts.purge_deleted(db) == 1
    assert probe() == 401 and kinds() == []


def test_the_description_of_the_interface_is_for_a_signed_in_browser(client: TestClient, operator: Account) -> None:
    """The link "Beschreibung der Schnittstelle" (E39, as nexnotes) leads to ``/api/v1/docs``: for a browser that is
    signed in, never for a key or nobody; it names every route for programs and says when the operator switched the
    interface off."""
    page = client.get("/api/v1/docs")
    assert page.status_code == 200 and "/api/v1/me" in page.text and "Bearer nf_api_" in page.text
    assert "switched the API off" not in page.text
    client.put("/api/connections/interfaces", json={"api": False})
    assert "switched the API off" in client.get("/api/v1/docs").text
    nobody = TestClient(client.app, base_url="http://testserver")
    assert nobody.get("/api/v1/docs").status_code == 401
    assert client.get("/api/v1/docs", headers={"Authorization": "Bearer nf_api_x"}).status_code == 401


def test_the_security_answer_says_whether_a_passkey_can_be_added_here(client: TestClient, operator: Account) -> None:
    """E49: without a public https address and away from localhost, the box Passkeys offers no button; a public address
    counts alone and only with https (an http one answers no, even on localhost)."""
    assert client.get("/api/auth/me").json()["passkeys_can_add"] is False
    with SessionLocal() as db:
        settings_service.save(db, {"public_url": "https://folk.example.com"})
    assert client.get("/api/auth/me", headers={"Origin": "https://folk.example.com"}).json()["passkeys_can_add"] is True
    local = TestClient(client.app, base_url="http://localhost:5661", headers=dict(client.headers))
    local.cookies.update(client.cookies)
    with SessionLocal() as db:
        settings_service.save(db, {"public_url": "http://localhost:5661"})
    assert local.get("/api/auth/me").json()["passkeys_can_add"] is False
    with SessionLocal() as db:
        settings_service.save(db, {"public_url": ""})
    assert local.get("/api/auth/me").json()["passkeys_can_add"] is True
