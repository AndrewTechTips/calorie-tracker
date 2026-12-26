"""What broke in someone's app, in their browser, written in the server's log
(log_file.py keeps it two weeks). What it says and what it leaves out:
frontend/src/app/errorReports.ts. The line does not say whose app it was."""
import logging

from fastapi import APIRouter, Depends, Request, Response

from auth import get_current_user, rate_limit_key
from models import ClientError
from rate_limit import limiter

router = APIRouter(prefix="/client-errors", tags=["client-errors"])
logger = logging.getLogger("client_errors")


def _one_line(text: str) -> str:
    """Nothing sent here can end the line and write one of its own."""
    return " ".join("".join(c if c.isprintable() else " " for c in text).split())


@router.post("", status_code=204)
@limiter.limit("6/minute;3/10 seconds", key_func=rate_limit_key)
async def report(request: Request, response: Response, body: ClientError, _user=Depends(get_current_user)) -> None:
    said = (body.message, body.screen, body.build, body.browser, body.stack)
    logger.error("%s | on %s, build %s, %s | %s", *(_one_line(s) or "?" for s in said))
