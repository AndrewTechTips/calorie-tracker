"""Compares the real database with what sql/ builds. Only reads.

    python3 scripts/check_schema.py      (from backend/, uses backend/.env)

Needs migration 0001, which adds the function that describes the database.
"""

import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

EXPECTED = Path(__file__).resolve().parents[2] / "sql" / "expected_schema.json"


def comparable(report: dict) -> dict:
    """Without the schema an extension happens to live in: Supabase puts some
    in `extensions`, and which ones differs by project."""
    return json.loads(re.sub(r"\b(?:extensions|public)\.(?=\w)", "", json.dumps(report)))


def differences(expected: dict, actual: dict) -> list[str]:
    expected, actual = comparable(expected), comparable(actual)
    found = []
    for kind in sorted(set(expected) | set(actual)):
        want, have = expected.get(kind) or {}, actual.get(kind) or {}
        for name in sorted(set(want) | set(have)):
            if name not in have:
                found.append(f"{kind}: {name} is missing")
            elif name not in want:
                found.append(f"{kind}: {name} is not in sql/ — {have[name]}")
            elif want[name] != have[name]:
                found.append(f"{kind}: {name}\n    sql/       {want[name]}\n    database   {have[name]}")
    return found


def main() -> int:
    from database import get_supabase

    found = differences(json.loads(EXPECTED.read_text()), get_supabase().rpc("schema_report").execute().data)
    print("\n".join(found) or "The database is exactly what sql/ builds.")
    return bool(found)


if __name__ == "__main__":
    sys.exit(main())
