"""For a router that IS its feature: a table the project does not have yet is a
clear 503, not a raw 500. A route that only reads such a table in passing uses
db_tolerance.read_tolerant instead, and goes on without it."""

import functools
from collections.abc import Callable

from postgrest.exceptions import APIError

from errors import ApiError
from services.db_tolerance import UNDEFINED_TABLE_CODES


def not_set_up_as(detail: Callable[[APIError], str]):
    """The decorator; `detail` says what is missing, from the error itself."""

    def decorate(fn):
        @functools.wraps(fn)
        async def wrapper(*args, **kwargs):
            try:
                return await fn(*args, **kwargs)
            except APIError as exc:
                if exc.code in UNDEFINED_TABLE_CODES:
                    raise ApiError(503, "not_set_up", detail(exc)) from exc
                raise

        return wrapper

    return decorate
