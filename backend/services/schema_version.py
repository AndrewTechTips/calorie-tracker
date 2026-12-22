"""Does the database have every migration this code was written against?

They are applied by hand (sql/migrations/README.md), so code can go live ahead
of its migration. db_tolerance.py survives that; this says so in the log.
"""

import logging

from fastapi.concurrency import run_in_threadpool

from database import get_supabase
from services.db_tolerance import describe_db_error, is_transient_db_error

logger = logging.getLogger(__name__)

# The newest file in sql/migrations/, which the server's image does not contain
# (tests/test_migrations.py keeps the two the same).
LATEST_MIGRATION = 4


async def warn_if_behind() -> None:
    """Never raises: this is a note for whoever reads the log, not a gate."""
    try:
        rows = await run_in_threadpool(lambda: get_supabase().table("schema_migrations").select("version").execute())
        missing = sorted(set(range(1, LATEST_MIGRATION + 1)) - {row["version"] for row in rows.data})
    except Exception as err:
        if is_transient_db_error(err):
            logger.warning("Could not read which migrations are applied: %s", describe_db_error(err))
            return
        missing = list(range(1, LATEST_MIGRATION + 1))
    if missing:
        logger.error("The database is missing migrations %s: run them from sql/migrations/", missing)
