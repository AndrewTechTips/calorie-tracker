"""Whose request it is (auth.py).

A token refused is a 401, and the app signs the user out for it. Supabase not
answering is not a verdict on the token: it must not cost anyone their
session, so it is a 503. A token signed with a key Supabase publishes is
checked here, without asking; everything else is asked."""

import asyncio
import json
import time
from types import SimpleNamespace

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi import HTTPException
from jwt.algorithms import ECAlgorithm, RSAAlgorithm
from supabase_auth.errors import AuthApiError, AuthInvalidJwtError, AuthRetryableError, AuthUnknownError

import auth
from config import get_settings

USER = "7d0c6f6e-0000-4000-8000-000000000001"
KEY, OTHER_KEY = ec.generate_private_key(ec.SECP256R1()), ec.generate_private_key(ec.SECP256R1())
RSA_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def jwk(private, kid, algorithm=ECAlgorithm, alg="ES256"):
    return {**json.loads(algorithm.to_jwk(private.public_key())), "kid": kid, "alg": alg, "use": "sig"}


def token(key=KEY, kid="k1", alg="ES256", **claims):
    now = int(time.time())
    body = {
        "sub": USER, "email": "ana@example.com", "aud": "authenticated", "role": "authenticated",
        "iss": f"{get_settings().supabase_url.rstrip('/')}/auth/v1", "iat": now, "exp": now + 3600, **claims,
    }
    body = {k: v for k, v in body.items() if v is not None}
    return jwt.encode(body, key, algorithm=alg, headers={"kid": kid} if kid else {})


class World:
    """Supabase: the keys it lists, what it says of a token, and how often it
    was asked for either."""

    def __init__(self):
        self.listed = [jwk(KEY, "k1")]
        self.verdict = AssertionError("Supabase was asked")
        self.fetches = self.asked = 0
        self.now = 1000.0
        self.auth = self

    async def fetch(self):
        self.fetches += 1
        await asyncio.sleep(0)  # the network: others get their turn meanwhile
        if isinstance(self.listed, Exception):
            raise self.listed
        return self.listed

    def get_user(self, _token):
        self.asked += 1
        if isinstance(self.verdict, Exception):
            raise self.verdict
        return self.verdict


def supabase_says(user_id, email="ana@example.com"):
    return SimpleNamespace(user=SimpleNamespace(id=user_id, email=email))


@pytest.fixture
def world(monkeypatch):
    world = World()
    monkeypatch.setattr(auth, "_signing_keys", auth._SigningKeys())
    monkeypatch.setattr(auth, "_deleted", {})
    monkeypatch.setattr(auth, "_fetch_keys", world.fetch)
    monkeypatch.setattr(auth, "get_supabase_anon", lambda: world)
    monkeypatch.setattr(auth, "time", SimpleNamespace(monotonic=lambda: world.now))
    return world


def who(value):
    return asyncio.run(auth.get_current_user(f"Bearer {value}"))


def refusal(value=None, header=None):
    with pytest.raises(HTTPException) as err:
        asyncio.run(auth.get_current_user(header if value is None else f"Bearer {value}"))
    return err.value.status_code


# ---------------------------------------------------------------- checked here


def test_a_good_token_is_its_account_without_asking_supabase(world):
    for _ in range(3):
        assert who(token()) == auth.CurrentUser(id=USER, email="ana@example.com")
    assert (world.fetches, world.asked) == (1, 0)


def test_an_rsa_key_works_as_well(world):
    world.listed = [jwk(RSA_KEY, "r1", RSAAlgorithm, "RS256")]
    assert who(token(RSA_KEY, "r1", "RS256")).id == USER


def tampered():
    head, body, signature = token().split(".")
    forged = jwt.encode({"sub": "someone-else"}, "x" * 32).split(".")[1]
    return f"{head}.{forged}.{signature}"


@pytest.mark.parametrize(
    "bad",
    [
        lambda: token(OTHER_KEY),  # signed by somebody else, naming our key
        tampered,
        lambda: token(exp=int(time.time()) - 120),
        lambda: token(exp=None),
        lambda: token(aud="anon"),
        lambda: token(aud=None),
        lambda: token(iss="https://evil.example/auth/v1"),
        lambda: token(iss=None),
        lambda: token(role="service_role"),
        lambda: token(role=None),
        lambda: token(sub=None),
        lambda: token(sub=""),
        lambda: token().rsplit(".", 1)[0] + ".",
        lambda: "not-a-token",
        lambda: "",
    ],
)
def test_a_bad_token_is_refused_without_asking(world, bad):
    assert refusal(bad()) == 401
    assert world.asked == 0


def test_the_public_key_cannot_be_used_as_a_shared_secret(world):
    """The classic forgery: HS256 with the published key as its secret."""
    import base64
    import hashlib
    import hmac

    pem = KEY.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    encode = lambda raw: base64.urlsafe_b64encode(raw).rstrip(b"=")  # noqa: E731
    signed = encode(b'{"alg":"HS256","kid":"k1"}') + b"." + token().split(".")[1].encode()
    forged = signed + b"." + encode(hmac.new(pem, signed, hashlib.sha256).digest())
    world.verdict = AuthApiError("invalid JWT", 403, "bad_jwt")
    assert refusal(forged.decode()) == 401
    assert world.asked == 1


def test_an_unsigned_token_is_never_believed(world):
    world.verdict = AuthApiError("invalid JWT", 403, "bad_jwt")
    assert refusal(token(key=None, alg="none")) == 401


@pytest.mark.parametrize("header", [None, "", "Basic abc", "token"])
def test_no_token_is_a_401(world, header):
    assert refusal(header=header) == 401


def test_a_clock_a_few_seconds_off_signs_nobody_out(world):
    assert who(token(exp=int(time.time()) - 5)).id == USER
    assert who(token(iat=int(time.time()) + 10)).id == USER


# -------------------------------------------------------------------- the keys


def test_a_new_key_is_picked_up(world):
    who(token())
    world.now += auth._KEYS_RETRY_SECONDS
    world.listed = [jwk(KEY, "k1"), jwk(OTHER_KEY, "k2")]
    assert who(token(OTHER_KEY, "k2")).id == USER
    assert (world.fetches, world.asked) == (2, 0)


def test_a_revoked_key_stops_working(world):
    who(token())
    world.now += auth._KEYS_FRESH_SECONDS
    world.listed = [jwk(OTHER_KEY, "k2")]
    world.verdict = AuthApiError("invalid JWT", 403, "bad_jwt")
    assert refusal(token()) == 401


def test_unknown_keys_do_not_make_us_fetch_every_time(world):
    world.verdict = AuthApiError("invalid JWT", 403, "bad_jwt")
    for n in range(20):
        assert refusal(token(OTHER_KEY, f"made-up-{n}")) == 401
    assert world.fetches == 1


def test_requests_arriving_together_fetch_the_keys_once(world):
    async def together():
        value = f"Bearer {token()}"
        return await asyncio.gather(*(auth.get_current_user(value) for _ in range(8)))

    assert {u.id for u in asyncio.run(together())} == {USER}
    assert (world.fetches, world.asked) == (1, 0)


def test_the_keys_at_hand_serve_while_they_cannot_be_fetched(world):
    who(token())
    world.listed = httpx.ConnectTimeout("slow")
    world.now += auth._KEYS_FRESH_SECONDS
    assert who(token()).id == USER
    world.now += auth._KEYS_USABLE_SECONDS
    world.verdict = supabase_says(USER)
    assert who(token()).id == USER
    assert world.asked == 1


def test_with_no_keys_at_all_supabase_is_asked(world):
    world.listed = httpx.ConnectTimeout("slow")
    world.verdict = supabase_says(USER)
    assert who(token()).id == USER
    world.verdict = httpx.ConnectTimeout("slow")
    assert refusal(token()) == 503


# ---------------------------------------------------------------- asked instead

ASKED = jwt.encode({"sub": USER}, "s" * 32, algorithm="HS256")


def test_a_token_of_another_kind_is_supabases_to_judge(world):
    world.verdict = supabase_says(USER)
    assert who(ASKED) == auth.CurrentUser(id=USER, email="ana@example.com")


@pytest.mark.parametrize(
    "verdict",
    [
        AuthApiError("invalid JWT", 403, "bad_jwt"),
        AuthApiError("session gone", 401, None),
        AuthApiError("User from sub claim does not exist", 403, "user_not_found"),
        AuthInvalidJwtError("malformed"),
        ValueError("not a token"),
        SimpleNamespace(user=None),
        None,
    ],
)
def test_a_token_supabase_refuses_is_a_401(world, verdict):
    world.verdict = verdict
    assert refusal(ASKED) == 401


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
def test_supabase_not_answering_is_a_503(world, outage):
    world.verdict = outage
    assert refusal(ASKED) == 503


# --------------------------------------------------------- what cannot be undone


@pytest.fixture
def client(world, monkeypatch):
    from fastapi.testclient import TestClient

    import main
    from rate_limit import limiter
    from routers import account

    deleted = []
    admin = SimpleNamespace(delete_user=lambda uid, should_soft_delete: deleted.append(uid))
    monkeypatch.setattr(account, "get_supabase", lambda: SimpleNamespace(auth=SimpleNamespace(admin=admin)))
    monkeypatch.setattr(limiter, "enabled", False)
    world.deleted = deleted
    return TestClient(main.app)


def delete_account(client):
    return client.request("DELETE", "/account", json={"confirm": True}, headers={"Authorization": f"Bearer {token()}"}).status_code


def test_deleting_an_account_asks_supabase_first(world, client):
    world.verdict = AuthApiError("session gone", 403, "session_not_found")
    assert delete_account(client) == 401
    world.verdict = supabase_says("somebody-else")
    assert delete_account(client) == 401
    assert world.deleted == []


def test_a_reset_asks_supabase_first(world, client):
    world.verdict = AuthApiError("session gone", 403, "session_not_found")
    answer = client.post("/account/reset", json={"confirm": True}, headers={"Authorization": f"Bearer {token()}"})
    assert answer.status_code == 401


def test_a_reset_leaves_none_of_the_history(world, client, monkeypatch):
    from routers import account

    emptied = []

    class Table:
        def __init__(self, name):
            self.name, self.deleting = name, False

        def delete(self):
            self.deleting = True
            return self

        def update(self, _values):
            return self

        def eq(self, column, value):
            if self.deleting:
                assert (column, value) == ("user_id", USER)
                emptied.append(self.name)
            return self

        def execute(self):
            return SimpleNamespace(data=[])

    monkeypatch.setattr(account, "get_supabase", lambda: SimpleNamespace(table=Table))
    world.verdict = supabase_says(USER)
    answer = client.post("/account/reset", json={"confirm": True}, headers={"Authorization": f"Bearer {token()}"})
    assert answer.status_code == 204
    # The totals outlive the meals, so they have to go by themselves, and last:
    # deleting a meal counts its day again.
    assert emptied.index("daily_logs") < emptied.index("daily_calorie_summary")
    assert {"water_logs", "weight_logs", "body_measurements", "workout_sessions", "pet_state"} <= set(emptied)
    assert not {"saved_meals", "custom_foods", "profiles"} & set(emptied)


def test_a_deleted_accounts_other_devices_are_refused_at_once(world, client):
    world.verdict = supabase_says(USER)
    assert who(token()).id == USER
    assert delete_account(client) == 204
    assert world.deleted == [USER]
    assert refusal(token()) == 401
    assert who(token(sub="another-account")).id == "another-account"


# ----------------------------------------------------------------- rate limits


def key_of(authorization):
    headers = {"authorization": authorization, "x-forwarded-for": "10.0.0.1, 203.0.113.7"}
    return auth.rate_limit_key(SimpleNamespace(headers=headers, client=None))


def test_a_new_token_does_not_bring_a_new_allowance():
    assert key_of(f"Bearer {token()}") == key_of(f"Bearer {token(iat=1)}")
    assert key_of(f"Bearer {token()}") != key_of(f"Bearer {token(sub='another-account')}")
    assert key_of("Bearer junk") == "junk"
    assert key_of("") == "203.0.113.7"
