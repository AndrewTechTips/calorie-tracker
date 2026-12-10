"""A token Supabase rejected is a 401, and the app signs the user out for it.
Supabase not answering is not a verdict on the token: it must not cost anyone
their session, so it is a 503."""

import asyncio

import httpx
import pytest
from fastapi import HTTPException
from supabase_auth.errors import AuthApiError, AuthInvalidJwtError, AuthRetryableError, AuthUnknownError

import auth


class FakeClient:
    def __init__(self, outcome):
        self.outcome = outcome
        self.auth = self

    def get_user(self, _token):
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


class FakeResponse:
    def __init__(self, user):
        self.user = user


def call(monkeypatch, outcome, header="Bearer token"):
    monkeypatch.setattr(auth, "get_supabase_anon", lambda: FakeClient(outcome))
    return asyncio.run(auth.get_current_user(header))


def status_of(monkeypatch, outcome, header="Bearer token"):
    with pytest.raises(HTTPException) as err:
        call(monkeypatch, outcome, header)
    return err.value.status_code


def test_a_good_token_is_its_user(monkeypatch):
    user = object()
    assert call(monkeypatch, FakeResponse(user)) is user


@pytest.mark.parametrize(
    "refusal",
    [
        AuthApiError("invalid JWT", 403, "bad_jwt"),
        AuthApiError("session gone", 401, None),
        AuthApiError("User from sub claim does not exist", 403, "user_not_found"),
        AuthInvalidJwtError("malformed"),
        ValueError("not a token"),
        FakeResponse(None),
        None,
    ],
)
def test_a_refused_token_is_a_401(monkeypatch, refusal):
    assert status_of(monkeypatch, refusal) == 401


@pytest.mark.parametrize("header", [None, "", "Basic abc", "token"])
def test_no_token_is_a_401(monkeypatch, header):
    assert status_of(monkeypatch, FakeResponse(object()), header) == 401


@pytest.mark.parametrize(
    "outage",
    [
        AuthRetryableError("timed out", 0),
        AuthRetryableError("bad gateway", 502),
        AuthApiError("boom", 500, None),
        AuthApiError("slow down", 429, "over_request_rate_limit"),
        AuthUnknownError("not JSON", ValueError("x")),
        httpx.ConnectTimeout("slow"),
        httpx.ReadTimeout("slow"),
        httpx.RemoteProtocolError("dropped"),
    ],
)
def test_supabase_not_answering_is_a_503(monkeypatch, outage):
    assert status_of(monkeypatch, outage) == 503
