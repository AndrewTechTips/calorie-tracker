"""Who is asking.

The app sends the access token Supabase Auth gave it with every request. It is
a JWT signed with the project's private key, so its signature, checked here
against the public half, says as much as asking Supabase would, without the
round trip that used to precede every single request.

What that gives up: a token stays good until it expires (an hour at most) even
if its session was ended meanwhile. Deleting an account is known here and
refused at once; the two routes that destroy data ask Supabase itself
(get_confirmed_user).
"""

import asyncio
import logging
import time
from dataclasses import dataclass

import httpx
import jwt
from fastapi import Depends, Header, status
from fastapi.concurrency import run_in_threadpool
from supabase_auth.errors import AuthApiError, AuthRetryableError, AuthUnknownError

from config import get_settings
from database import get_supabase_anon
from errors import ApiError

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class CurrentUser:
    id: str
    email: str | None = None


# ------------------------------------------------------------- the public keys
# Supabase asks for them not to be kept longer than this: a key can be revoked.
_KEYS_FRESH_SECONDS = 600
# If they cannot be fetched again, the ones at hand serve this long.
_KEYS_USABLE_SECONDS = 24 * 3600
# At most one attempt in this long, however many tokens name a key we lack.
_KEYS_RETRY_SECONDS = 30
_KEYS_TIMEOUT = httpx.Timeout(3.0)
# Never HS256: its key is a shared secret, and a public one must not pass for it.
_ALGORITHMS = ("ES256", "RS256")
# The two clocks may differ a little.
_LEEWAY_SECONDS = 30


async def _fetch_keys() -> list[dict]:
    url = f"{get_settings().supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
    async with httpx.AsyncClient(timeout=_KEYS_TIMEOUT) as client:
        response = await client.get(url)
        response.raise_for_status()
        return response.json()["keys"]


class _SigningKeys:
    def __init__(self) -> None:
        self.keys: dict[str, jwt.PyJWK] = {}
        self.fetched_at = self.tried_at = float("-inf")
        self.lock = asyncio.Lock()

    def _wanted(self, kid: str) -> bool:
        now = time.monotonic()
        stale = kid not in self.keys or now - self.fetched_at >= _KEYS_FRESH_SECONDS
        return stale and now - self.tried_at >= _KEYS_RETRY_SECONDS

    async def get(self, kid: str) -> jwt.PyJWK | None:
        """The key of that name, or None if Supabase does not list it."""
        if self._wanted(kid):
            async with self.lock:
                if self._wanted(kid):
                    await self._refresh()
        if time.monotonic() - self.fetched_at >= _KEYS_USABLE_SECONDS:
            return None
        return self.keys.get(kid)

    async def _refresh(self) -> None:
        try:
            listed = await _fetch_keys()
            self.keys = {k["kid"]: jwt.PyJWK(k) for k in listed if k.get("alg") in _ALGORITHMS and k.get("kid")}
            self.fetched_at = time.monotonic()
        except Exception as err:
            logger.warning("Could not fetch Supabase's signing keys: %s", type(err).__name__)
        finally:
            self.tried_at = time.monotonic()


_signing_keys = _SigningKeys()


async def warm_signing_keys() -> None:
    """At startup, so the first requests do not wait for them."""
    await _signing_keys.get("")


# ------------------------------------------------------------ deleted accounts
# Their other devices still hold a token that is good for up to an hour. In
# memory is enough: there is one process, and after a restart the database
# refuses their writes anyway (every row references the account).
_deleted: dict[str, float] = {}
_DELETED_KEPT_SECONDS = 2 * 3600


def refuse_deleted_user(user_id: str) -> None:
    now = time.monotonic()
    for old in [uid for uid, at in _deleted.items() if now - at > _DELETED_KEPT_SECONDS]:
        del _deleted[old]
    _deleted[user_id] = now


# ------------------------------------------------------------------- the check
def _refused(detail: str = "Invalid or expired session, please log in again") -> ApiError:
    """The app signs the user out on a 401 (and loses whatever they were
    typing), so it may only mean that the token itself was refused."""
    return ApiError(status.HTTP_401_UNAUTHORIZED, "session_expired", detail)


def _bearer(authorization: str | None) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise _refused("Missing or malformed Authorization header")
    return authorization.removeprefix("Bearer ").strip()


async def _check_here(token: str) -> CurrentUser | None:
    """Whose token it is; None if only Supabase can tell."""
    try:
        header = jwt.get_unverified_header(token)
    except jwt.InvalidTokenError as err:
        raise _refused() from err
    kid = header.get("kid")
    if header.get("alg") not in _ALGORITHMS or not kid:
        return None
    key = await _signing_keys.get(kid)
    if key is None:
        return None
    try:
        claims = jwt.decode(
            token,
            key,
            algorithms=[key.algorithm_name],
            audience="authenticated",
            issuer=f"{get_settings().supabase_url.rstrip('/')}/auth/v1",
            leeway=_LEEWAY_SECONDS,
            options={"require": ["exp", "sub", "aud", "iss"]},
        )
    except jwt.InvalidTokenError as err:
        raise _refused() from err
    if claims.get("role") != "authenticated" or not claims["sub"]:
        raise _refused()
    return CurrentUser(id=claims["sub"], email=claims.get("email") or None)


def _is_outage(err: Exception) -> bool:
    """Supabase failed to answer, as opposed to answering "no"."""
    if isinstance(err, AuthApiError):
        return err.status == 429 or err.status >= 500
    return isinstance(err, (AuthRetryableError, AuthUnknownError, httpx.HTTPError))


async def _ask_supabase(token: str) -> CurrentUser:
    try:
        # A synchronous client (see database.py): never on the event loop.
        response = await run_in_threadpool(lambda: get_supabase_anon().auth.get_user(token))
    except Exception as err:
        if _is_outage(err):
            logger.warning("Could not verify a session, Supabase did not answer: %s", type(err).__name__)
            raise ApiError(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "server_busy",
                "The server is briefly unavailable, please try again",
                headers={"Retry-After": "2"},
            ) from err
        raise _refused() from err
    if response is None or response.user is None:
        raise _refused()
    return CurrentUser(id=response.user.id, email=response.user.email or None)


async def get_current_user(authorization: str | None = Header(default=None)) -> CurrentUser:
    """FastAPI dependency: the account a request's `Authorization: Bearer
    <Supabase access token>` belongs to. Every route that touches user data
    depends on it."""
    token = _bearer(authorization)
    user = await _check_here(token) or await _ask_supabase(token)
    if user.id in _deleted:
        raise _refused()
    return user


async def get_confirmed_user(
    authorization: str | None = Header(default=None), user: CurrentUser = Depends(get_current_user)
) -> CurrentUser:
    """For what cannot be undone: Supabase itself must still know the session."""
    confirmed = await _ask_supabase(_bearer(authorization))
    if confirmed.id != user.id:
        raise _refused()
    return confirmed


def get_client_ip(request) -> str:
    """The real visitor IP behind the reverse proxy.

    Traefik terminates TLS at the edge and forwards to this container over an
    internal Docker network (see docker-compose.yml), and uvicorn is NOT
    started with `--proxy-headers` (see backend/Dockerfile's CMD), so
    `request.client.host` is Traefik's container IP on every request, not the
    visitor's, unless `X-Forwarded-For` is read explicitly.

    Only the RIGHT-MOST entry is trusted: that is the one our own proxy
    appended just before forwarding to us. Anything to its left is whatever
    the original client (or an earlier untrusted hop) put there themselves —
    trusting the *first* entry would let a client simply lie about its own IP
    in a header it fully controls.

    This assumes exactly ONE trusted proxy hop, which is what the VPS stack
    has (Traefik, talking straight to the internet). It was written for
    Render's edge originally and the logic carried over unchanged because the
    shape is identical — but it would need adjusting if a second hop were ever
    added in front, e.g. putting Cloudflare or another CDN ahead of Traefik,
    since the right-most entry would then be Cloudflare's IP rather than the
    visitor's.
    """
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[-1].strip()
    return request.client.host if request.client else "unknown"


def rate_limit_key(request) -> str:
    """slowapi key function for the routes limited per *account* rather than
    per IP, so users behind the same network do not share a tight bucket.

    Read from the token without checking it, which is safe here and only here:
    slowapi's per-route `@limiter.limit(...)` runs after FastAPI has resolved
    `Depends(get_current_user)` for the same request, so a forged token has
    already been refused. (Not so for the app-wide default limit, which is why
    that one goes by IP — see get_client_ip.) Keyed on the account and not on
    the token, or each new token would come with a fresh allowance."""
    auth_header = request.headers.get("authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header.removeprefix("Bearer ").strip()
        try:
            return f"user:{jwt.decode(token, options={'verify_signature': False})['sub']}"
        except (jwt.InvalidTokenError, KeyError):
            return token
    return get_client_ip(request)
