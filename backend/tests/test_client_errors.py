"""What broke in someone's app reaches the log, on one line, without them."""
import logging
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import main
from auth import get_current_user
from rate_limit import limiter

USER = SimpleNamespace(id="11111111-1111-1111-1111-111111111111", email="someone@example.com")
BROKE = {"message": "x is not a function", "stack": "at Hero (main-abc.js:1:2)\nat div", "screen": "dashboard", "build": "main-abc.js", "browser": "Chrome 140"}


@pytest.fixture
def client():
    main.app.dependency_overrides[get_current_user] = lambda: USER
    limiter.reset()
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()
    limiter.reset()


def test_it_is_one_line_that_does_not_say_whose(client, caplog):
    with caplog.at_level(logging.ERROR, "client_errors"):
        assert client.post("/client-errors", json=BROKE).status_code == 204
    [record] = [r for r in caplog.records if r.name == "client_errors"]
    line = record.getMessage()
    assert line == "x is not a function | on dashboard, build main-abc.js, Chrome 140 | at Hero (main-abc.js:1:2) at div"
    assert USER.id not in line and USER.email not in line


def test_it_cannot_write_a_line_of_its_own(client, caplog):
    with caplog.at_level(logging.ERROR, "client_errors"):
        client.post("/client-errors", json={**BROKE, "message": "a\r\n2026-01-01 ERROR main: b\u2028c\x1b[31m"})
    line = caplog.records[-1].getMessage()
    assert line.isprintable() and line.startswith("a 2026-01-01 ERROR main: b c [31m |")


def test_only_someone_signed_in_and_not_endlessly(client):
    codes = [client.post("/client-errors", json=BROKE).status_code for _ in range(4)]
    assert codes == [204, 204, 204, 429]
    main.app.dependency_overrides.clear()
    assert client.post("/client-errors", json=BROKE).status_code == 401


@pytest.mark.parametrize("wrong", [{}, {"message": ""}, {"message": "x" * 301}, {"message": "x", "stack": "x" * 1501}])
def test_it_is_bounded(client, wrong):
    assert client.post("/client-errors", json=wrong).status_code == 422
