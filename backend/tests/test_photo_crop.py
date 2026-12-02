"""The crop of a contact's photo (every photo, an upload as well as one from Immich) and what nexfolk does with Immich's
faces (decision 10 of the plan "Immich – Modul"): the square chosen goes into the card as it was cut, the picture it
was cut from stays beside it so the square can be moved again, and a photo from Immich starts around the contact's
face."""

from __future__ import annotations

import base64
import io

from fastapi.testclient import TestClient
from PIL import Image

from app.db import SessionLocal
from app.models import Account
from app.models_folk import Contact
from app.models_immich import ContactPhotoSource
from app.services import avatars, immich_store, vcard
from app.vendor import neximmich

from .conftest import make_account, new_client

ANNA = {"given": "Anna", "family": "Beispiel"}
#: Four quarters of a picture 800 by 400, as colours: a square cut from one of them is that colour.
RED, GREEN, BLUE, YELLOW = (220, 30, 30), (30, 200, 30), (30, 30, 220), (230, 220, 20)


def _quarters(width: int = 800, height: int = 400, kind: str = "PNG") -> bytes:
    image = Image.new("RGB", (width, height))
    for (left, top), colour in zip(((0, 0), (width // 2, 0), (0, height // 2), (width // 2, height // 2)),
                                   (RED, GREEN, BLUE, YELLOW), strict=True):
        image.paste(colour, (left, top, left + width // 2, top + height // 2))
    out = io.BytesIO()
    image.save(out, kind)
    return out.getvalue()


def _middle_colour(data: bytes) -> tuple[int, int, int]:
    with Image.open(io.BytesIO(data)) as image:
        assert image.size == (avatars.PHOTO_SIZE, avatars.PHOTO_SIZE)
        return image.convert("RGB").getpixel((avatars.PHOTO_SIZE // 2, avatars.PHOTO_SIZE // 2))


def _near(found: tuple[int, int, int], wanted: tuple[int, int, int]) -> bool:
    return all(abs(a - b) < 40 for a, b in zip(found, wanted, strict=True))


def _contact(client: TestClient, fields: dict | None = None) -> dict:
    book = client.post("/api/books", json={"name": "Familie", "color": "#8a4f7d"})
    assert book.status_code == 201, book.text
    made = client.post("/api/contacts", json={"book": book.json()["id"], "fields": fields or ANNA})
    assert made.status_code == 201, made.text
    return made.json()


def _card_photo(contact_id: str) -> bytes:
    with SessionLocal() as db:
        fields = vcard.read(vcard.cards(db.get(Contact, contact_id).vcard)[0])
    return base64.b64decode(fields.photo)


def test_the_square_chosen_is_what_the_card_carries(client: TestClient, operator: Account) -> None:
    contact = _contact(client)
    # The top right quarter of 800 x 400: left edge at the middle, the side the height (the shorter side) halved.
    put = client.put(f"/api/contacts/{contact['id']}/photo", content=_quarters(),
                     params={"x": 0.5, "y": 0, "size": 0.5})
    assert put.status_code == 200, put.text
    assert _near(_middle_colour(_card_photo(contact["id"])), GREEN)
    with SessionLocal() as db:
        card = db.get(Contact, contact["id"]).vcard
    # The card holds the square as it was cut, nothing of Apple's: every phone shows it the same.
    assert "X-ABCROP-RECTANGLE" not in card
    # Without a square the middle, as before.
    assert client.put(f"/api/contacts/{contact['id']}/photo", content=_quarters()).status_code == 200
    with Image.open(io.BytesIO(_card_photo(contact["id"]))) as image:
        left, right = image.getpixel((100, 100)), image.getpixel((412, 100))
    assert _near(left, RED) and _near(right, GREEN)


def test_a_square_over_the_edge_is_moved_in_and_a_bad_one_refused(client: TestClient, operator: Account) -> None:
    contact = _contact(client)
    # A quarter of the side, pushed past the bottom right corner: moved in, the bottom right quarter (yellow).
    put = client.put(f"/api/contacts/{contact['id']}/photo", content=_quarters(),
                     params={"x": 1, "y": 1, "size": 0.25})
    assert put.status_code == 200, put.text
    assert _near(_middle_colour(_card_photo(contact["id"])), YELLOW)
    for params in ({"x": -0.1, "y": 0, "size": 0.5}, {"x": 0, "y": 0, "size": 0}, {"x": 0, "y": 0, "size": 2}):
        refused = client.put(f"/api/contacts/{contact['id']}/photo", content=_quarters(), params=params)
        assert refused.status_code == 422, params
    assert avatars.fitted(avatars.Crop(float("nan"), 0, 0.001), 800, 400) == avatars.Crop(0.0, 0.0, avatars.MIN_CROP)


def test_the_square_can_be_moved_again_from_the_picture_it_was_cut_from(client: TestClient, operator: Account) -> None:
    contact = _contact(client)
    url = f"/api/contacts/{contact['id']}/photo"
    assert client.put(url, content=_quarters(2400, 1200, "JPEG"), params={"x": 0, "y": 0.5, "size": 0.5}).status_code == 200
    source = client.get(f"{url}/source")
    assert source.status_code == 200 and source.headers["cache-control"] == "no-store"
    body = source.json()
    # Kept smaller than it came (1600 on the longest side), with the square chosen then.
    assert (body["width"], body["height"]) == (avatars.SOURCE_SIZE, avatars.SOURCE_SIZE // 2)
    assert body["kept"] is True and body["crop"] == {"x": 0.0, "y": 0.5, "size": 0.5}
    picture = base64.b64decode(body["picture"].split(",", 1)[1])
    with Image.open(io.BytesIO(picture)) as image:
        assert image.format == "JPEG" and not image.info.get("exif")
    # Moved to the top right quarter, from the picture kept: green.
    assert client.put(url, content=picture, params={"x": 0.5, "y": 0, "size": 0.5}).status_code == 200
    assert _near(_middle_colour(_card_photo(contact["id"])), GREEN)
    assert client.get(f"{url}/source").json()["crop"] == {"x": 0.5, "y": 0.0, "size": 0.5}


def test_a_photo_a_phone_put_into_the_card_starts_from_itself(client: TestClient, operator: Account) -> None:
    contact = _contact(client)
    url = f"/api/contacts/{contact['id']}/photo"
    assert client.put(url, content=_quarters(), params={"x": 0, "y": 0, "size": 0.5}).status_code == 200
    # A phone sets another photo: the card changes, the picture kept beside it no longer belongs to it.
    other = io.BytesIO()
    Image.new("RGB", (300, 200), BLUE).save(other, "JPEG")
    with SessionLocal() as db:
        row = db.get(Contact, contact["id"])
        lines, old = vcard.parse(row.vcard)
        new = vcard.Fields(**old.as_dict())
        new.photo, new.photo_type = base64.b64encode(other.getvalue()).decode("ascii"), "JPEG"
        row.vcard = vcard.write(lines, old, new, row.uid)
        db.commit()
    body = client.get(f"{url}/source").json()
    assert body["kept"] is False and (body["width"], body["height"]) == (300, 200)
    assert body["crop"] == {"x": round(50 / 300, 5), "y": 0.0, "size": 1.0}


def test_what_was_kept_goes_with_the_photo_and_with_the_contact(client: TestClient, operator: Account) -> None:
    contact = _contact(client)
    url = f"/api/contacts/{contact['id']}/photo"
    assert client.put(url, content=_quarters()).status_code == 200
    assert client.delete(url).status_code == 200
    assert client.get(f"{url}/source").status_code == 404
    with SessionLocal() as db:
        assert db.get(ContactPhotoSource, contact["id"]) is None
    assert client.put(url, content=_quarters()).status_code == 200
    assert client.post("/api/contacts/delete", json={"ids": [contact["id"]]}).status_code == 200
    assert client.delete(f"/api/trash/{contact['id']}").status_code in (200, 204)
    with SessionLocal() as db:
        assert db.get(ContactPhotoSource, contact["id"]) is None


def test_only_who_may_change_the_contact_reads_or_sets_the_picture(client: TestClient, operator: Account) -> None:
    contact = _contact(client)
    assert client.put(f"/api/contacts/{contact['id']}/photo", content=_quarters()).status_code == 200
    stranger = new_client(make_account("fremd"))
    assert stranger.get(f"/api/contacts/{contact['id']}/photo/source").status_code == 404
    assert stranger.put(f"/api/contacts/{contact['id']}/photo", content=_quarters(),
                        params={"x": 0, "y": 0, "size": 1}).status_code == 404


# --- Decision 10: the square around the face -------------------------------------------------------------------------


def _face(x: float, y: float, w: float, h: float, name: str = "") -> neximmich.Face:
    return neximmich.Face(x=x, y=y, width=w, height=h, person_id="p" if name else "", name=name)


def test_the_square_starts_around_the_contact_s_face() -> None:
    zoe = _face(0.6, 0.2, 0.1, 0.2, "Zoë Beispiel")
    other = _face(0.1, 0.3, 0.1, 0.2, "Tom")
    found = avatars.around_face([other, zoe], 1000, 500, "  zoe   BEISPIEL ")
    assert found is not None
    side = found.size * 500
    # The face's middle in the middle across and a little above the middle down.
    assert abs(found.x * 1000 + side / 2 - 650) < 1 and abs(found.y * 500 + side * avatars.FACE_HEIGHT - 150) < 1
    assert side == 100 * avatars.AROUND_FACE
    # "Müller" is not "Mueller": then on a photo of two the middle.
    assert avatars.around_face([other, zoe], 1000, 500, "Zoe Beispiell") is None
    # The only face on a photo is taken without a name.
    assert avatars.around_face([other], 1000, 500, "Anna") is not None
    assert avatars.around_face([], 1000, 500, "Anna") is None
    # A face at the edge: the square is moved into the picture.
    edge = avatars.around_face([_face(0.95, 0.9, 0.05, 0.1)], 1000, 500, "")
    assert edge is not None and edge.size == 0.24
    assert abs(edge.x * 1000 + 120 - 1000) < 1e-6 and abs(edge.y * 500 + 120 - 500) < 1e-6
    # A face larger than the shorter side allows: the largest square.
    large = avatars.around_face([_face(0.4, 0.1, 0.3, 0.8)], 1000, 500, "")
    assert large is not None and large.size == 1.0 and large.y == 0.0


def _fetched(picture: bytes, faces: list[neximmich.Face]) -> neximmich.Fetched:
    return neximmich.Fetched(asset="a", name="IMG_1.jpg", mime="image/jpeg", size=len(picture), kind="image",
                             form="preview", file=io.BytesIO(picture), faces=faces)


def test_a_photo_from_immich_comes_to_the_page_with_its_square(client: TestClient, operator: Account) -> None:
    immich_store.configure()
    contact = _contact(client)
    viewer = immich_store.viewer_of(operator)
    with SessionLocal() as db:
        store = immich_store.ImmichStore(db)
        target = {"contact": contact["id"], "name": "Anna Beispiel"}
        answer = store.take(viewer, _fetched(_quarters(), [_face(0.7, 0.6, 0.05, 0.1, "Anna Beispiel")]), target)
        assert answer["face"] is True and (answer["width"], answer["height"]) == (800, 400)
        assert answer["picture"].startswith("data:image/jpeg;base64,")
        # Nothing kept on the server: the editor puts it into the card with "Sichern".
        assert db.get(ContactPhotoSource, contact["id"]) is None and _card_less(contact["id"])
        plain = store.take(viewer, _fetched(_quarters(), []), {"book": contact["book"]})
        assert plain["face"] is False and plain["crop"] == avatars.middle(800, 400).json()
    put = client.put(f"/api/contacts/{contact['id']}/photo",
                     content=base64.b64decode(answer["picture"].split(",", 1)[1]), params=answer["crop"])
    assert put.status_code == 200
    assert _near(_middle_colour(_card_photo(contact["id"])), YELLOW)


def _card_less(contact_id: str) -> bool:
    with SessionLocal() as db:
        return not db.get(Contact, contact_id).has_photo


def test_a_contact_only_read_takes_no_photo_from_immich(client: TestClient, operator: Account) -> None:
    immich_store.configure()
    contact = _contact(client)
    reader = make_account("leserin")
    assert client.put(f"/api/books/{contact['book']}/shares/{reader.id}", json={"right": "read"}).status_code in (
        200, 204)
    with SessionLocal() as db:
        store = immich_store.ImmichStore(db)
        for target in ({"contact": contact["id"]}, {"book": contact["book"]}):
            try:
                store.admit(immich_store.viewer_of(reader), target, "IMG_1.jpg", None)
            except Exception as refused:  # noqa: BLE001 - the app's HTTPException
                assert getattr(refused, "status_code", 0) == 403
            else:
                raise AssertionError(f"admitted {target}")
        store.admit(immich_store.viewer_of(operator), {"contact": contact["id"]}, "IMG_1.jpg", None)


def test_a_new_account_may_use_immich_until_the_operator_takes_it(client: TestClient, operator: Account) -> None:
    member = make_account("neu")
    assert member.immich_allowed is True
    with SessionLocal() as db:
        assert immich_store.ImmichStore(db).allowed(member.id) is True
        # The server's switch is off on a new server: the right alone opens nothing.
        assert immich_store.ImmichStore(db).settings().allowed is False


def test_a_file_chosen_comes_back_drawn_anew_for_the_dialog(client: TestClient, operator: Account) -> None:
    from PIL.ExifTags import Base

    image = Image.new("RGB", (400, 900), RED)
    exif = Image.Exif()
    exif[Base.Orientation] = 6  # taken on its side: upright it is 900 wide
    exif[Base.Make] = "Kamera"
    out = io.BytesIO()
    image.save(out, "JPEG", exif=exif.tobytes())
    answer = client.post("/api/photo/prepare", content=out.getvalue())
    assert answer.status_code == 200, answer.text
    body = answer.json()
    assert (body["width"], body["height"]) == (900, 400) and body["crop"] == avatars.middle(900, 400).json()
    with Image.open(io.BytesIO(base64.b64decode(body["picture"].split(",", 1)[1]))) as drawn:
        assert drawn.format == "JPEG" and not drawn.getexif()
    refused = client.post("/api/photo/prepare", content=b"<svg/>")
    assert refused.status_code == 422 and refused.json()["detail"]["code"] == "photo_not_a_picture"
    assert new_client().post("/api/photo/prepare", content=out.getvalue()).status_code == 401
