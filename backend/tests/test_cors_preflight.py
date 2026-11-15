"""CORS preflight caching.

Every API call carries an Authorization header, so the browser precedes it
with an OPTIONS request — once per distinct URL, repeated whenever the cached
answer expires. Starlette defaults that lifetime to 600s; main.py raises it to
the most Chrome will honour so a returning user does not pay a second request
behind most of the ~18 endpoints the app hits at boot.
"""
from fastapi.testclient import TestClient

import main


def _preflight(path: str, method: str = "GET"):
    origin = main.settings.cors_origins[0]
    return TestClient(main.app).options(
        path,
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )


def test_preflight_answers_are_cacheable_for_two_hours():
    response = _preflight("/logs")
    assert response.status_code == 200
    assert response.headers["access-control-max-age"] == "7200"


def test_the_longer_cache_did_not_widen_what_is_allowed():
    """A cached preflight is only safe because the answer never varies. Pin
    the answer itself, so a later loosening is a visible decision rather than
    something a two-hour cache quietly spreads."""
    response = _preflight("/logs", method="POST")
    allowed = {h.strip().lower() for h in response.headers["access-control-allow-headers"].split(",")}
    # Starlette always adds the CORS-safelisted request headers to this list.
    safelisted = {"accept", "accept-language", "content-language", "content-type"}
    assert allowed - safelisted == {"authorization"}
    assert "access-control-allow-credentials" not in response.headers


def test_an_unknown_origin_gets_no_cors_grant():
    response = TestClient(main.app).options(
        "/logs",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )
    assert "access-control-allow-origin" not in response.headers
