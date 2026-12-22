"""Every refusal carries a code the app has words for (errors.py)."""
import ast
import re
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

import errors
import main
from auth import CurrentUser, get_current_user
from errors import ERROR_CODES, ApiError

BACKEND = Path(__file__).resolve().parents[1]
APP_TEXTS = BACKEND.parent / "frontend" / "src" / "api" / "errorText.ts"
SOURCES = [p for folder in (".", "routers", "services") for p in sorted((BACKEND / folder).glob("*.py"))]


def test_nothing_is_refused_without_a_code():
    bare = [
        f"{path.name}:{node.lineno}"
        for path in SOURCES
        for node in ast.walk(ast.parse(path.read_text()))
        if isinstance(node, ast.Call) and getattr(node.func, "id", "") == "HTTPException"
    ]
    assert bare == []


def test_the_codes_used_are_the_codes_listed():
    text = "\n".join(p.read_text() for p in SOURCES if p.name != "errors.py") + "\n" + _handlers_source()
    unused = [code for code in ERROR_CODES if f'"{code}"' not in text]
    assert unused == []
    raised = {
        node.args[1].value
        for path in SOURCES
        for node in ast.walk(ast.parse(path.read_text()))
        if isinstance(node, ast.Call) and getattr(node.func, "id", "") == "ApiError" and isinstance(node.args[1], ast.Constant)
    }
    assert len(raised) > 20
    assert raised <= set(ERROR_CODES)


def _handlers_source() -> str:
    return (BACKEND / "errors.py").read_text().split("async def _refusal", 1)[1]


def test_the_app_has_words_for_every_code_and_no_other():
    table = APP_TEXTS.read_text().split("const TEXTS = {", 1)[1].split("} as const", 1)[0]
    assert sorted(re.findall(r"^  (\w+):", table, re.M)) == sorted(ERROR_CODES)


def test_what_a_refusal_looks_like():
    app = FastAPI()
    errors.install(app)

    @app.get("/old")
    async def old():
        raise ApiError(422, "date_too_old", "Too old", values={"days": 7}, headers={"Retry-After": "2"})

    @app.get("/gone")
    async def gone():
        raise ApiError(404, "not_found", "Not here")

    client = TestClient(app)
    answer = client.get("/old")
    assert (answer.status_code, answer.headers["retry-after"]) == (422, "2")
    assert answer.json() == {"detail": "Too old", "code": "date_too_old", "values": {"days": 7}}
    assert client.get("/gone").json() == {"detail": "Not here", "code": "not_found"}


def test_the_real_app_answers_with_codes():
    client = TestClient(main.app, raise_server_exceptions=False)
    assert client.get("/targets").json()["code"] == "session_expired"
    main.app.dependency_overrides[get_current_user] = lambda: CurrentUser(id="u", email=None)
    try:
        answer = client.post("/water", json={"amount_ml": "a lot"})
    finally:
        main.app.dependency_overrides.pop(get_current_user)
    assert (answer.status_code, answer.json()["code"]) == (422, "invalid_request")
    assert answer.json()["detail"][0]["loc"] == ["body", "amount_ml"]
