"""In den anderen Apps (verbinden 0.1.13, V49 to V53): when a contact is opened, nexfolk asks the apps the account is
connected with what they have about the person (nextime, nextasks, nexmail, nexpaper), sends only name, mail addresses
and numbers, shows only answers with something in them, keeps them a short while, and stops with the connection."""

from __future__ import annotations

import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.models import Account
from app.services import elsewhere, verbinden
from app.services.verbinden import VerbindenStore
from app.vendor import nexverbinden

from .conftest import make_account, new_client

ALL = ("nextime", "nextasks", "nexmail", "nexpaper", "nexdiary")


@pytest.fixture(autouse=True)
def nothing_kept() -> None:
    elsewhere._kept.clear()


def _connected(account: Account, *partners: str) -> None:
    now = datetime.now(UTC)
    with SessionLocal() as db:
        store = VerbindenStore(db)
        for partner in partners:
            store.save(nexverbinden.Connection(
                id=f"c-{account.id}-{partner}", account_id=account.id, partner=partner,
                partner_base=f"https://{partner}.example.com", partner_account="kim",
                uses=nexverbinden.CATALOG.uses("nexfolk", partner), grants=(), areas_granted=None, areas_used=None,
                held="", issued_access_hash=f"a-{account.id}-{partner}", issued_refresh_hash=f"r-{account.id}-{partner}",
                issued_access_expires=now + timedelta(hours=1), created_at=now, state="connected",
            ))
        db.commit()


def _contact(client: TestClient, **fields: Any) -> str:
    book = client.post("/api/books", json={"name": "Familie", "color": "#8a4f7d"}).json()["id"]
    made = client.post("/api/contacts", json={"book": book, "fields": fields})
    assert made.status_code == 201, made.text
    return made.json()["id"]


class Partners:
    """Stand-in for ``nexverbinden.about``: the answers per partner, and who was asked about whom."""

    def __init__(self, answers: dict[str, Any]) -> None:
        self.answers = answers
        self.asked: list[tuple[str, str, nexverbinden.Person]] = []

    def __call__(self, store: Any, config: Any, account_id: Any, partner: str, purpose: str, person: Any,
                 now: datetime) -> dict[str, Any] | None:
        self.asked.append((partner, purpose, person))
        found = self.answers[partner]
        if isinstance(found, Exception):
            raise found
        return found


def _found(count: int, *, next_: tuple[str, str] | None = None, last: tuple[str, str] | None = None,
           open_: str | None = None) -> dict[str, Any]:
    return {"count": count, "next": next_ and {"title": next_[0], "at": next_[1]},
            "last": last and {"title": last[0], "at": last[1]}, "open": open_}


def test_only_connected_apps_are_asked_and_only_answers_with_something_shown(
    client: TestClient, operator: Account, monkeypatch
) -> None:
    contact = _contact(client, given="Ruth", family="Hollis", emails=[{"kind": "home", "value": "ruth@example.org"}])
    # Nothing connected: nobody is asked.
    partners = Partners({})
    monkeypatch.setattr(nexverbinden, "about", partners)
    assert client.get(f"/api/contacts/{contact}/elsewhere").json() == {"apps": []}
    assert partners.asked == []

    _connected(operator, *ALL)
    partners.answers.update({
        "nextime": _found(2, next_=("Besuch über Weihnachten", "2026-12-25"), open_="https://nextime.example.com/day"),
        "nextasks": _found(0),
        "nexmail": nexverbinden.Refused("unreachable"),
        "nexpaper": _found(3, last=("Rechnung", "2026-05-12"), open_="https://nexpaper.example.com/?sender=Hollis"),
    })
    answer = client.get(f"/api/contacts/{contact}/elsewhere")
    assert answer.status_code == 200 and answer.headers["cache-control"] == "no-store"
    assert answer.json() == {"apps": [
        {"app": "nextime", "purpose": "events.about", "count": 2, "next": {"title": "Besuch über Weihnachten",
         "at": "2026-12-25"}, "last": None, "open": "https://nextime.example.com/day"},
        {"app": "nexpaper", "purpose": "documents.about", "count": 3, "next": None,
         "last": {"title": "Rechnung", "at": "2026-05-12"}, "open": "https://nexpaper.example.com/?sender=Hollis"},
    ]}
    # Each partner with nexfolk's purpose about a person there, all at once; nexdiary has none.
    assert sorted((partner, purpose) for partner, purpose, _ in partners.asked) == [
        ("nexmail", "mails.about"), ("nexpaper", "documents.about"), ("nextasks", "tasks.about"),
        ("nextime", "events.about"),
    ]


def test_a_partner_that_fails_hides_only_itself(client: TestClient, operator: Account, monkeypatch) -> None:
    contact = _contact(client, given="Ruth")
    _connected(operator, "nextime", "nexmail")
    monkeypatch.setattr(nexverbinden, "about", Partners({
        "nextime": RuntimeError("broken answer"), "nexmail": _found(4, last=("", "2026-11-02"))}))
    assert [found["app"] for found in client.get(f"/api/contacts/{contact}/elsewhere").json()["apps"]] == ["nexmail"]


def test_what_goes_out_is_name_mail_addresses_and_numbers(client: TestClient, operator: Account, monkeypatch) -> None:
    mails = [{"kind": "home", "value": f"Ruth{n}@Example.org"} for n in range(12)]
    contact = _contact(
        client, prefix="Dr.", given="Ruth", middle="Anna", family="Hollis", org="Hollis GmbH", note="geheim",
        emails=[*mails, {"kind": "work", "value": "ruth0@example.org"}],
        phones=[{"kind": "mobile", "value": "0151  2345"}, {"kind": "home", "value": "0561 98 76 54 ext. 12"},
                {"kind": "work", "value": "+49 (561) 98-76/54"}, {"kind": "pager", "value": "0151 2345"}],
    )
    _connected(operator, "nextime")
    partners = Partners({"nextime": _found(0)})
    monkeypatch.setattr(nexverbinden, "about", partners)
    client.get(f"/api/contacts/{contact}/elsewhere")
    (_, _, person), = partners.asked
    assert person == nexverbinden.Person(
        name="Ruth Hollis",
        mails=tuple(f"ruth{n}@example.org" for n in range(10)),
        phones=("0151 2345", "+49 (561) 98-76/54"),
    )
    # What goes out passes the module's own check of a question.
    params = nexverbinden.persons.person_params(person)
    asked = [(key, value) for key, values in params.items() for value in values]
    assert nexverbinden.persons.person_from(asked) == person

    company = _contact(client, org="Stadtwerke Kassel")
    client.get(f"/api/contacts/{company}/elsewhere")
    assert partners.asked[-1][2] == nexverbinden.Person(name="Stadtwerke Kassel")


def test_answers_are_kept_a_short_while_and_end_with_the_connection(
    client: TestClient, operator: Account, monkeypatch
) -> None:
    contact = _contact(client, given="Ruth", emails=[{"kind": "home", "value": "ruth@example.org"}])
    _connected(operator, "nextime", "nexmail")
    partners = Partners({"nextime": _found(1, next_=("Besuch", "2026-12-25")), "nexmail": _found(4)})
    monkeypatch.setattr(nexverbinden, "about", partners)
    first = client.get(f"/api/contacts/{contact}/elsewhere").json()
    assert client.get(f"/api/contacts/{contact}/elsewhere").json() == first
    assert len(partners.asked) == 2, "back and forth between contacts asks only once"

    # A changed mail address is another question.
    changed = client.patch(f"/api/contacts/{contact}", json={"fields": {
        "given": "Ruth", "emails": [{"kind": "home", "value": "ruth.hollis@example.org"}]}})
    assert changed.status_code == 200, changed.text
    client.get(f"/api/contacts/{contact}/elsewhere")
    assert len(partners.asked) == 4 and partners.asked[-1][2].mails == ("ruth.hollis@example.org",)

    # "Trennen" in nexfolk (the module calls nexfolk's hook): nexmail is not asked any more, and what was kept of it
    # is gone.
    with SessionLocal() as db:
        store = VerbindenStore(db)
        store.remove(f"c-{operator.id}-nexmail")
        verbinden.disconnected(store, operator.id, "nexmail")
        db.commit()
    assert not any(key[2] == "nexmail" for key in elsewhere._kept)
    assert [found["app"] for found in client.get(f"/api/contacts/{contact}/elsewhere").json()["apps"]] == ["nextime"]
    assert len(partners.asked) == 4

    # After a while it asks again.
    monkeypatch.setattr(elsewhere, "KEEP", -1)
    elsewhere._kept.clear()
    client.get(f"/api/contacts/{contact}/elsewhere")
    client.get(f"/api/contacts/{contact}/elsewhere")
    assert [partner for partner, _, _ in partners.asked[4:]] == ["nextime", "nextime"]


def test_only_a_contact_the_account_sees(client: TestClient, operator: Account, monkeypatch) -> None:
    contact = _contact(client, given="Ruth")
    nora = make_account("nora")
    _connected(nora, "nextime")
    partners = Partners({"nextime": _found(1)})
    monkeypatch.setattr(nexverbinden, "about", partners)
    with new_client(nora) as other:
        refused = other.get(f"/api/contacts/{contact}/elsewhere")
    assert refused.status_code == 404 and refused.json()["detail"]["code"] == "contact_not_found"
    assert partners.asked == []
    with new_client() as nobody:
        assert nobody.get(f"/api/contacts/{contact}/elsewhere").status_code == 401


# ---- The whole way, with the module's reference playing nextime ----

HERE = Path(__file__).resolve().parent


@pytest.fixture
def nextime(tmp_path: Path) -> Any:
    sys.path.insert(0, str(HERE / "nexverbinden"))
    try:
        import verbinden_contract as contract

        from . import nexverbinden_adapter

        adapter = nexverbinden_adapter.Adapter()
        yield from contract.world(contract.package(adapter), adapter, tmp_path, partner_name="nextime")
    finally:
        sys.path.remove(str(HERE / "nexverbinden"))


def test_the_whole_way_to_a_partner_and_back(nextime: Any) -> None:
    w = nextime
    kim = w.app.client("owner")
    book = kim.get("/api/folk").json()["books"][0]["id"]
    fields = {"org": "Garten", "emails": [{"kind": "home", "value": "gaby@example.com"}]}
    garden = kim.post("/api/contacts", json={"book": book, "fields": fields})
    assert garden.status_code == 201, garden.text
    contact = garden.json()["id"]
    # Connected, nextime giving only "Zuhause" (11): nothing about "Garten" there.
    assert w.connect("app", areas=[11]).status_code == 200
    assert kim.get(f"/api/contacts/{contact}/elsewhere").json() == {"apps": []}
    purpose, person = w.partner.asked[-1]
    assert purpose == "events.about"
    assert (person.name, person.mails, person.phones) == ("Garten", ("gaby@example.com",), ())

    # Connected anew with both of nextime's areas: the event in "Garten", to be opened in nextime.
    elsewhere._kept.clear()
    assert w.connect("app", areas=None).status_code == 200
    found = kim.get(f"/api/contacts/{contact}/elsewhere").json()["apps"]
    assert found == [{"app": "nextime", "purpose": "events.about", "count": 1,
                      "next": {"title": "Garten", "at": "2026-12-24T18:00:00+00:00"},
                      "last": {"title": "Garten", "at": "2026-11-02"},
                      "open": "https://nextime.example.com/search?q=Garten"}]


def test_only_purposes_about_a_person_are_asked(client: TestClient, operator: Account, monkeypatch) -> None:
    # Should nexfolk one day use more at nextime (say ``birthdays.read`` the other way), only the purpose about a
    # person is asked when a contact opens.
    real = nexverbinden.Catalog.uses

    def more(catalog: Any, app: str, partner: str) -> tuple[str, ...]:
        found = real(catalog, app, partner)
        return ("people.read", *found) if (app, partner) == ("nexfolk", "nextime") else found

    monkeypatch.setattr(nexverbinden.Catalog, "uses", more)
    monkeypatch.setattr(nexverbinden.Catalog, "purpose", lambda catalog, granted_by, purpose: type(
        "P", (), {"person": purpose.endswith(".about")})())
    contact = _contact(client, given="Ruth")
    _connected(operator, "nextime")
    partners = Partners({"nextime": _found(1)})
    monkeypatch.setattr(nexverbinden, "about", partners)
    client.get(f"/api/contacts/{contact}/elsewhere")
    assert [(partner, purpose) for partner, purpose, _ in partners.asked] == [("nextime", "events.about")]
