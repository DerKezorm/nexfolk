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
