"""Relations go both ways: what one contact says about another, the other says back (``services/relations``)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import db as app_db
from app.db import SessionLocal
from app.models import Account
from app.models_folk import AddressBook, Contact
from app.services import folk, relations, settings_service

from .conftest import make_account, new_client

ROOT = Path(__file__).resolve().parents[2]


def _book(client: TestClient, name: str = "Familie") -> str:
    answer = client.post("/api/books", json={"name": name, "color": "#8a4f7d"})
    assert answer.status_code == 201, answer.text
    return answer.json()["id"]


def _person(client: TestClient, book: str, given: str, family: str = "Hollis", **more) -> str:
    answer = client.post("/api/contacts", json={"book": book, "fields": {"given": given, "family": family}, **more})
    assert answer.status_code == 201, answer.text
    return answer.json()["id"]


def _set(client: TestClient, contact: str, *pairs: tuple[str, str]) -> dict:
    answer = client.patch(
        f"/api/contacts/{contact}", json={"relations": [{"kind": kind, "contact": other} for kind, other in pairs]}
    )
    assert answer.status_code == 200, answer.text
    return answer.json()


def _said(client: TestClient, contact: str) -> list[tuple[str, str]]:
    found = [c for c in client.get("/api/folk").json()["contacts"] if c["id"] == contact]
    return [(r["kind"], r["contact"]) for r in found[0]["relations"]] if found else []


def _stored(contact: str) -> list[tuple[str, str]]:
    with SessionLocal() as db:
        return [(r["kind"], r["contact"]) for r in (db.get(Contact, contact).extra or {}).get("relations") or []]


# ---- The table ----


def test_the_page_and_the_server_know_the_same_kinds() -> None:
    page = json.loads((ROOT / "frontend" / "src" / "folk" / "beziehungen.json").read_text(encoding="utf-8"))
    assert page == relations.TABLE


def test_every_kind_has_an_other_side_and_no_word_means_two_kinds() -> None:
    for role, entry in relations.ROLES.items():
        assert entry["other"] in relations.ROLES, role
        # The other side of the other side is the kind itself (or one it takes as fitting).
        back = relations.ROLES[entry["other"]]
        assert back["other"] == role or role in back.get("also", []), role
        for lang in relations.LANGUAGES:
            assert len(entry[lang]) == 3, (role, lang)
    for lang in relations.LANGUAGES:
        seen: dict[str, str] = {}
        for role, entry in relations.ROLES.items():
            for word in entry[lang]:
                assert seen.setdefault(relations.key(word), role) == role, (lang, word)


@pytest.mark.parametrize(
    ("kind", "gender", "other"),
    [
        ("Ehefrau", None, "Ehepartner"),
        ("Ehefrau", "m", "Ehemann"),
        ("Ehemann", "f", "Ehefrau"),
        ("ehepartner", "m", "Ehemann"),
        ("Partnerin", "m", "Partner"),
        ("Partner", "f", "Partnerin"),
        ("Sohn", "f", "Mutter"),
        ("Tochter", None, "Elternteil"),
        ("Mutter", "m", "Sohn"),
        ("Vater", None, "Kind"),
        ("Schwester", "m", "Bruder"),
        ("Oma", "f", "Enkelin"),
        ("Tante", None, "Nichte oder Neffe"),
        ("Patenonkel", "m", "Patensohn"),
        ("Freund", None, "Freund"),
        ("Freundin", "f", "Freundin"),
        ("Kollegin", "m", "Kollege"),
        ("Vorgesetzter", None, "Mitarbeiter"),
        ("Mitarbeiterin", "f", "Vorgesetzte"),
        ("Assistent", None, "Vorgesetzter"),
        ("Großmutter", None, "Enkelkind"),
        ("Wife", "m", "Husband"),
        ("Mother", None, "Child"),
        ("Trauzeuge", "m", "Trauzeuge"),
        ("  Ex  Partner ", None, "Ex Partner"),
    ],
)
def test_the_other_side_of_a_kind(kind: str, gender: str | None, other: str) -> None:
    assert relations.counterpart(kind, gender) == other


def test_a_word_of_both_languages_follows_the_account() -> None:
    assert relations.counterpart("Partner", "f", "de") == "Partnerin"
    assert relations.counterpart("Partner", "f", "en") == "Partner"


@pytest.mark.parametrize(
    ("kind", "gender", "other"),
    [
        ("Femme", None, "Conjoint"),
        ("Femme", "m", "Mari"),
        ("Compagne", "m", "Compagnon"),
        ("Mère", "m", "Fils"),
        ("Belle-mère", "m", "Gendre"),
        ("Tante", "f", "Nièce"),
        ("Maman", None, "Enfant"),
        ("Assistant", None, "Responsable"),
    ],
)
def test_the_other_side_in_french(kind: str, gender: str | None, other: str) -> None:
    assert relations.counterpart(kind, gender, "fr") == other


@pytest.mark.parametrize(
    ("typed", "written"),
    [
        ("Soeur", "Sœur"),
        ("Belle-soeur", "Belle-sœur"),
        ("Frère ou soeur", "Frère ou sœur"),
        ("Beau-frère ou belle-soeur", "Beau-frère ou belle-sœur"),
        ("Conjoint d'un parent", "Conjoint d’un parent"),
        ("Conjointe d'un parent", "Conjointe d’un parent"),
    ],
)
def test_french_words_as_a_keyboard_types_them(typed: str, written: str) -> None:
    """Without the "œ" and with a straight apostrophe it is the same kind."""
    assert relations.read(written, "fr") is not None
    assert relations.read(typed, "fr") == relations.read(written, "fr")


def test_a_french_account_reads_french() -> None:
    assert relations.language_of(Account(language="fr")) == "fr"
    assert relations.language_of(Account(language="en")) == "en"
    assert relations.language_of(Account(language="it")) == "de"


def test_what_fits_as_the_other_side() -> None:
    assert relations.fits("Ehemann", "Ehefrau") and relations.fits("Ehepartner", "Ehefrau")
    assert relations.fits("Assistent", "Vorgesetzter") and relations.fits("Mitarbeiter", "Vorgesetzter")
    assert not relations.fits("Freund", "Ehefrau") and not relations.fits("Sohn", "Sohn")
    assert relations.fits("trauzeuge", "Trauzeuge") and not relations.fits("Freund", "Trauzeuge")


# ---- Both ways through the page's API ----


def test_markus_and_tanja(client: TestClient, operator: Account) -> None:
    """The first example: "Ehefrau – Ruth" on Herbert, and Ruth says back that Herbert is her husband (her spouse while
    nexfolk does not know Herbert's gender)."""
    book = _book(client)
    herbert, ruth = _person(client, book, "Herbert"), _person(client, book, "Ruth")
    with SessionLocal() as db:
        card, etag = db.get(Contact, ruth).vcard, db.get(Contact, ruth).etag
    _set(client, herbert, ("Ehefrau", ruth))
    assert _said(client, ruth) == [("Ehepartner", herbert)]
    assert _said(client, herbert) == [("Ehefrau", ruth)]
    # Only in nexfolk: the card the phones get stays as it was, word for word.
    with SessionLocal() as db:
        assert (db.get(Contact, ruth).vcard, db.get(Contact, ruth).etag) == (card, etag)
        assert "Ehe" not in db.get(Contact, herbert).vcard and "RELATED" not in db.get(Contact, herbert).vcard


def test_dominic_is_tanjas_son(client: TestClient, operator: Account) -> None:
    """The second example: "Sohn – Tom" on Ruth gives Tom "Mutter – Ruth" (Herbert's "Ehefrau – Ruth" tells
    that Ruth is a woman), and the other way round."""
    book = _book(client)
    herbert, ruth, tom = (_person(client, book, name) for name in ("Herbert", "Ruth", "Tom"))
    _set(client, herbert, ("Ehefrau", ruth))
    _set(client, ruth, ("Ehepartner", herbert), ("Sohn", tom))
    assert _said(client, tom) == [("Mutter", ruth)]
    # From Tom's card: Herbert is his father; Herbert gets "Sohn" (Ruth's "Sohn – Tom" tells he is a man).
    _set(client, tom, ("Mutter", ruth), ("Vater", herbert))
    assert _said(client, herbert) == [("Ehefrau", ruth), ("Sohn", tom)]
    # Without anything known of Tom, a new child of Ruth's is just a child to her.
    lea = _person(client, book, "Lea")
    _set(client, lea, ("Mutter", ruth))
    assert ("Kind", lea) in _said(client, ruth)


def test_a_known_gender_gives_the_word_of_it(client: TestClient, operator: Account) -> None:
    book = _book(client)
    herbert, ruth, tom = (_person(client, book, name) for name in ("Herbert", "Ruth", "Tom"))
    _set(client, tom, ("Vater", herbert))
    _set(client, herbert, ("Ehefrau", ruth))
    assert _said(client, ruth) == [("Ehemann", herbert)]


def test_changing_and_removing_reach_the_other_side(client: TestClient, operator: Account) -> None:
    book = _book(client)
    herbert, ruth = _person(client, book, "Herbert"), _person(client, book, "Ruth")
    _set(client, herbert, ("Ehefrau", ruth))
    _set(client, herbert, ("Partnerin", ruth))
    assert _said(client, ruth) == [("Partner", herbert)]
    _set(client, herbert)
    assert _said(client, ruth) == []


def test_a_relation_back_is_matched_not_doubled(client: TestClient, operator: Account) -> None:
    book = _book(client)
    herbert, ruth, greta = (_person(client, book, name) for name in ("Herbert", "Ruth", "Greta"))
    _set(client, ruth, ("Ehemann", herbert), ("Freundin", greta))
    # Ruth says it already: nothing doubles, her word stays.
    _set(client, herbert, ("Ehefrau", ruth))
    assert _said(client, ruth) == [("Ehemann", herbert), ("Freundin", greta)]
    # One that does not fit is replaced in its place.
    _set(client, greta, ("Schwester", ruth))
    assert _said(client, ruth) == [("Ehemann", herbert), ("Schwester", greta)]
    # Two kinds for one person: both come back, nothing twice.
    _set(client, greta, ("Schwester", ruth), ("Kollegin", ruth))
    assert _said(client, ruth) == [("Ehemann", herbert), ("Schwester", greta), ("Kollegin", greta)]


def test_a_new_contact_with_relations_gives_them_back(client: TestClient, operator: Account) -> None:
    book = _book(client)
    ruth = _person(client, book, "Ruth")
    herbert = _person(client, book, "Herbert", relations=[{"kind": "Ehefrau", "contact": ruth}])
    assert _said(client, ruth) == [("Ehepartner", herbert)]


def test_a_relation_to_itself_and_twice_is_not_kept(client: TestClient, operator: Account) -> None:
    book = _book(client)
    herbert, ruth = _person(client, book, "Herbert"), _person(client, book, "Ruth")
    _set(client, herbert, ("Freund", herbert), ("Ehefrau", ruth), ("ehefrau ", ruth))
    assert _said(client, herbert) == [("Ehefrau", ruth)]


def test_english_words_stay_english(client: TestClient, operator: Account) -> None:
    book = _book(client)
    herbert, ruth = _person(client, book, "Herbert"), _person(client, book, "Ruth")
    _set(client, herbert, ("Wife", ruth))
    assert _said(client, ruth) == [("Spouse", herbert)]
    _set(client, ruth, ("Spouse", herbert), ("Best man", herbert))
    assert _said(client, herbert) == [("Wife", ruth), ("Best man", ruth)]


def test_a_book_only_read_gets_no_other_side(client: TestClient, operator: Account) -> None:
    nora = make_account("nora")
    with new_client(nora) as other:
        theirs = _book(other, "Noras")
        ruth = _person(other, theirs, "Ruth")
        assert other.put(f"/api/books/{theirs}/shares/{operator.id}", json={"right": "read"}).status_code == 204
    herbert = _person(client, _book(client), "Herbert")
    _set(client, herbert, ("Ehefrau", ruth))
    assert _said(client, herbert) == [("Ehefrau", ruth)] and _stored(ruth) == []
    # Shared to change, it does.
    with new_client(nora) as other:
        other.put(f"/api/books/{theirs}/shares/{operator.id}", json={"right": "edit"})
    _set(client, herbert, ("Partnerin", ruth))
    assert _stored(ruth) == [("Partner", herbert)]


def test_a_book_read_along_gets_no_other_side(client: TestClient, operator: Account) -> None:
    own, along = _book(client, "Privat"), _book(client, "iCloud")
    with SessionLocal() as db:
        db.get(AddressBook, along).source_kind = "icloud"
        db.commit()
    herbert, ruth = _person(client, own, "Herbert"), _person(client, along, "Ruth")
    _set(client, herbert, ("Ehefrau", ruth))
    assert _stored(ruth) == []


def test_the_trash_hides_a_relation_and_brings_it_back(client: TestClient, operator: Account) -> None:
    book = _book(client)
    herbert, ruth, greta = (_person(client, book, name) for name in ("Herbert", "Ruth", "Greta"))
    _set(client, herbert, ("Ehefrau", ruth))
    assert client.post("/api/contacts/delete", json={"ids": [ruth]}).json() == {"deleted": 1}
    assert _said(client, herbert) == []
    # Herbert changed meanwhile: what he says of Ruth waits with her.
    _set(client, herbert, ("Freundin", greta))
    assert _stored(herbert) == [("Freundin", greta), ("Ehefrau", ruth)]
    trash = client.get("/api/trash").json()["contacts"]
    assert trash[0]["relations"] == [{"kind": "Ehepartner", "contact": herbert}]
    assert client.post(f"/api/trash/{ruth}/restore").status_code == 200
    assert set(_said(client, herbert)) == {("Freundin", greta), ("Ehefrau", ruth)}
    assert _said(client, ruth) == [("Ehepartner", herbert)]
    # Gone for good: the relation to her goes as well.
    client.post("/api/contacts/delete", json={"ids": [ruth]})
    assert client.delete(f"/api/trash/{ruth}").status_code in (200, 204)
    assert _stored(herbert) == [("Freundin", greta)]


def test_merging_moves_what_others_say(client: TestClient, operator: Account) -> None:
    book = _book(client)
    herbert = _person(client, book, "Herbert")
    ruth = _person(client, book, "Ruth", relations=[{"kind": "Ehemann", "contact": herbert}])
    twin = _person(client, book, "Ruth")
    with SessionLocal() as db:
        # A relation of before, to the twin only.
        db.get(Contact, herbert).extra = {"relations": [{"kind": "Ehefrau", "contact": twin}]}
        db.commit()
    assert client.post("/api/contacts/merge", json={"keep": ruth, "drop": twin}).status_code == 200
    assert _said(client, herbert) == [("Ehefrau", ruth)]
    assert _said(client, ruth) == [("Ehemann", herbert)]


def test_an_unchanged_relation_only_fills_a_gap(client: TestClient, operator: Account) -> None:
    book = _book(client)
    ruth, tom, greta = (_person(client, book, name) for name in ("Ruth", "Tom", "Greta"))
    with SessionLocal() as db:
        db.get(Contact, tom).extra = {"relations": [{"kind": "Mutter", "contact": ruth}]}
        db.get(Contact, greta).extra = {"relations": [{"kind": "Freundin", "contact": ruth}]}
        db.get(Contact, ruth).extra = {"relations": [{"kind": "Kollegin", "contact": greta}]}
        db.commit()
    # Saved as it is: Ruth learns about Tom (she had nothing for him), Greta's own word for Ruth stays.
    _set(client, tom, ("Mutter", ruth))
    _set(client, greta, ("Freundin", ruth))
    assert _said(client, ruth) == [("Kollegin", greta), ("Kind", tom)]


def test_only_the_fields_leave_the_relations_alone(client: TestClient, operator: Account) -> None:
    book = _book(client)
    herbert, ruth = _person(client, book, "Herbert"), _person(client, book, "Ruth")
    with SessionLocal() as db:
        db.get(Contact, herbert).extra = {"relations": [{"kind": "Ehefrau", "contact": ruth}]}
        db.commit()
    answer = client.patch(
        f"/api/contacts/{herbert}", json={"fields": {"given": "Herbert", "family": "Hollis", "note": "x"}}
    )
    assert answer.status_code == 200 and _stored(ruth) == []


# ---- What was there before 0.3.0 ----


def test_relations_of_before_get_their_other_side_once(
    client: TestClient, operator: Account, monkeypatch: pytest.MonkeyPatch
) -> None:
    book = _book(client)
    herbert, ruth, tom, greta = (_person(client, book, name) for name in ("Herbert", "Ruth", "Tom", "Greta"))
    nora = make_account("nora")
    with new_client(nora) as other:
        hers = _book(other, "Noras")
        anna = _person(other, hers, "Anna")
    with SessionLocal() as db:
        db.get(Contact, herbert).extra = {"relations": [{"kind": "Ehefrau", "contact": ruth}]}
        # Read the wrong way round maybe ("Tom is Ruth's son"): stays as it is, only the person can tell.
        db.get(Contact, tom).extra = {"relations": [{"kind": "Sohn", "contact": ruth}]}
        # Greta says it back already, in a word of her own.
        db.get(Contact, ruth).extra = {"relations": [{"kind": "Schwester", "contact": greta}]}
        db.get(Contact, greta).extra = {"relations": [{"kind": "Freundin", "contact": ruth}]}
        # Anna's book nobody who may change Herbert's book may change.
        db.get(Contact, herbert).extra["relations"].append({"kind": "Kollegin", "contact": anna})
        settings_service.save(db, {"relations_both_ways": False})
    made: list[str] = []
    monkeypatch.setattr("app.services.backups.create", lambda **kw: made.append(kw.get("note", "")))
    assert app_db._relations_both_ways() == 1
    assert made == ["before relations both ways"]
    assert _stored(ruth) == [("Schwester", greta), ("Ehepartner", herbert)]
    assert _stored(tom) == [("Sohn", ruth)] and _stored(greta) == [("Freundin", ruth)]
    assert _stored(anna) == []
    # Once only.
    with SessionLocal() as db:
        assert settings_service.get(db, "relations_both_ways") is True
        db.get(Contact, ruth).extra = {"relations": []}
        db.commit()
    assert app_db._relations_both_ways() == 0 and made == ["before relations both ways"]


def test_nothing_to_turn_makes_no_backup(
    client: TestClient, operator: Account, monkeypatch: pytest.MonkeyPatch
) -> None:
    with SessionLocal() as db:
        settings_service.save(db, {"relations_both_ways": False})
    made: list[str] = []
    monkeypatch.setattr("app.services.backups.create", lambda **kw: made.append("x"))
    assert app_db._relations_both_ways() == 0 and made == []


def test_the_api_and_mcp_hide_a_relation_into_the_trash(client: TestClient, operator: Account) -> None:
    book = _book(client)
    herbert, ruth = _person(client, book, "Herbert"), _person(client, book, "Ruth")
    _set(client, herbert, ("Ehefrau", ruth))
    client.post("/api/contacts/delete", json={"ids": [ruth]})
    with SessionLocal() as db:
        out = folk.contact_out(db.get(Contact, herbert), None)
    assert out["relations"] == []
