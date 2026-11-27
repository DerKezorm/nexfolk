"""Address labels: what they would say (the dialog's preview) and the PDF to print them on a sheet of labels.

Both take the same choice: a book the account sees, one of its own labels, or some contacts it sees; a sheet; one
label per household or not; the page's language for "and" and "family". What goes on a label is described in
``services/address_labels.py``.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator

from ..deps import Account, DbSession
from ..services import address_labels as labels

router = APIRouter(prefix="/api", tags=["contacts"])

Id = Annotated[str, Field(min_length=1, max_length=36)]


class AddressLabelsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    book: Id | None = None
    label: Id | None = None
    contacts: list[Id] | None = Field(default=None, max_length=5000)
    sheet: Literal["3422", "3474", "L7160", "L7163"] = labels.DEFAULT_SHEET
    household: bool = True
    language: Annotated[str, Field(max_length=35)] = ""

    @model_validator(mode="after")
    def _one_choice(self) -> AddressLabelsIn:
        if sum(x is not None for x in (self.book, self.label, self.contacts)) != 1:
            raise ValueError("Name one of book, label or contacts.")
        return self


def _made(payload: AddressLabelsIn, account: Any, db: Any) -> tuple[labels.Sheet, list[labels.Label], int]:
    contacts = labels.chosen_contacts(db, account, book=payload.book, label=payload.label, contacts=payload.contacts)
    found, missing = labels.make_labels(
        contacts, payload.household, labels.language_of(db, account, payload.language)
    )
    return labels.SHEETS[payload.sheet], found, missing


@router.post("/address-labels", summary="What the address labels of a book, a label or some contacts would say")
def preview(payload: AddressLabelsIn, account: Account, db: DbSession) -> dict[str, Any]:
    sheet, found, missing = _made(payload, account, db)
    return {
        "sheet": sheet.id,
        "sheets": [s.out() for s in labels.SHEETS.values()],
        "labels": [{"lines": label.lines, "name_lines": label.name_lines} for label in found],
        "pages": labels.pages_for(sheet, len(found)),
        "without_address": missing,
    }


@router.post(
    "/address-labels/pdf",
    summary="The address labels of a book, a label or some contacts as a PDF for a sheet of labels",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}}},
)
def pdf(payload: AddressLabelsIn, account: Account, db: DbSession) -> Response:
    sheet, found, missing = _made(payload, account, db)
    if not found:
        raise labels.nothing_to_print()
    body = labels.pdf(found, sheet)
    labels.made(sheet, found, missing, payload.household)
    return Response(
        body,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="address-labels.pdf"', "Cache-Control": "no-store"},
    )
