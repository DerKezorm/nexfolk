"""The names in nexfolk's description of its interface stay (E53): every route of the stand before the settings pass
keeps its operationId, its summary and the schema of its body, and every schema its name, so a snapshot or a client
generated from the old description keeps working. New routes and schemas may come; ``openapi_names.json`` holds the
old names (taken from the description of the stand ``konten``). nexfolk publishes the description only with
``NEXFOLK_API_DOCS``; here it is read from the app itself."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from app.main import app

FORMER = json.loads((Path(__file__).with_name("openapi_names.json")).read_text(encoding="utf-8"))


def _now() -> dict[str, Any]:
    described = app.openapi()
    found: dict[str, Any] = {}
    for path, item in described["paths"].items():
        for method, operation in item.items():
            content = operation.get("requestBody", {}).get("content", {})
            body = sorted({entry.get("schema", {}).get("$ref", "").rsplit("/", 1)[-1] for entry in content.values()}
                          - {""})
            found[f"{method.upper()} {path}"] = {"operationId": operation.get("operationId"),
                                                 "summary": operation.get("summary"), "body": body}
    return {"operations": found, "schemas": set(described.get("components", {}).get("schemas", {}))}


def test_every_route_of_before_keeps_its_names() -> None:
    now = _now()["operations"]
    changed = {route: (names, now.get(route)) for route, names in FORMER["operations"].items() if now.get(route) != names}
    assert changed == {}


def test_every_schema_of_before_keeps_its_name() -> None:
    assert sorted(set(FORMER["schemas"]) - _now()["schemas"]) == []


def test_the_list_of_before_is_whole() -> None:
    # A floor: the file holds the whole description, not a part of it.
    assert len(FORMER["operations"]) > 100 and "LocaleEntry" in FORMER["schemas"]
