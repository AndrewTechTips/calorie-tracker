"""The API contract the frontend is typed against.

frontend/src/api/openapi.json is this app's OpenAPI schema, committed so the
frontend can generate TypeScript types from it (frontend/src/api/schema.d.ts,
`npm run api:types`) without running the backend. This test fails when a
route or a Pydantic model changes and the committed schema was not updated —
which is the point: a renamed or removed field must reach the frontend's type
check instead of being discovered by a user.

After a deliberate API change:
    REGENERATE_OPENAPI=1 pytest tests/test_openapi_snapshot.py
    cd ../frontend && npm run api:types && npm run typecheck
"""
import json
import os
from pathlib import Path

import main

SNAPSHOT = Path(__file__).resolve().parents[2] / "frontend" / "src" / "api" / "openapi.json"


def _current() -> dict:
    # Fresh build every time: FastAPI caches the schema on the app object.
    main.app.openapi_schema = None
    return json.loads(json.dumps(main.app.openapi(), sort_keys=True))


def test_the_committed_openapi_schema_is_current():
    current = _current()
    if os.environ.get("REGENERATE_OPENAPI") == "1":
        SNAPSHOT.write_text(json.dumps(current, indent=2, sort_keys=True, ensure_ascii=False) + "\n")
    assert SNAPSHOT.exists(), f"{SNAPSHOT} is missing — regenerate it (see this module's docstring)"
    stored = json.loads(SNAPSHOT.read_text())
    assert stored == current, (
        "The API changed but frontend/src/api/openapi.json was not regenerated. "
        "Run REGENERATE_OPENAPI=1 pytest tests/test_openapi_snapshot.py, then "
        "`npm run api:types` in frontend/ and fix whatever no longer type-checks."
    )


def test_the_schema_does_not_leak_into_the_public_api():
    """Exporting the schema for the build must not re-enable the public
    /openapi.json route, which is off on purpose (see Settings.api_docs_enabled)."""
    from fastapi.testclient import TestClient

    client = TestClient(main.app)
    assert client.get("/openapi.json").status_code == 404
    assert client.get("/docs").status_code == 404
