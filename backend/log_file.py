"""The app's log in a file that outlives a deploy, when LOG_DIR is set
(docker-compose.yml puts it on a volume). One file a day, kept two weeks:

    docker compose exec backend tail -n 200 /var/log/ironlog/app.log

It holds what went wrong, and when the server started and stopped. The rest
stays on the console: requests, and the routine lines that quote what people
ate. The privacy page says 14 days; change both together.
"""
import logging
import os
from logging.handlers import TimedRotatingFileHandler
from pathlib import Path

KEEP_DAYS = 14


def _worth_keeping(record: logging.LogRecord) -> bool:
    return record.levelno >= logging.WARNING or record.name.startswith("uvicorn")


def start() -> logging.Handler | None:
    folder = os.environ.get("LOG_DIR", "")
    if not folder:
        return None
    try:
        handler = TimedRotatingFileHandler(
            Path(folder) / "app.log", when="midnight", backupCount=KEEP_DAYS, encoding="utf-8", utc=True
        )
    except OSError as exc:
        # The console still has it; a log is no reason not to start.
        logging.getLogger("log_file").warning("No log file in %s: %s", folder, exc)
        return None
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    handler.addFilter(_worth_keeping)
    logging.getLogger().addHandler(handler)
    # When it started and stopped; uvicorn keeps its lines from the root logger.
    logging.getLogger("uvicorn").addHandler(handler)
    return handler
