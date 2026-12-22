"""What a refused request answers with: `detail`, in English, for whoever reads
the logs or the API, and `code`, which the app turns into words in the user's
language (frontend/src/api/errorText.ts). Raise ApiError, never HTTPException;
tests/test_error_codes.py holds both sides to it.
"""
from typing import Literal, get_args

from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

ErrorCode = Literal[
    "ai_capacity", "ai_failed", "ai_timeout", "ai_unusable",
    "ai_limit_coach_chat", "ai_limit_log_correction", "ai_limit_scan", "ai_limit_scan_describe",
    "ai_limit_suggest_meals",
    "barcode_incomplete", "barcode_invalid", "barcode_not_found", "barcode_unavailable",
    "date_in_future", "date_too_old", "day_ended",
    "food_name_invalid", "food_name_taken", "food_value_invalid",
    "image_too_large", "image_unreadable",
    "invalid_request",
    "not_food_description", "not_food_name", "not_food_photo",
    "not_found",
    "not_set_up",
    "push_no_device", "push_unavailable",
    "server_busy", "server_error",
    "session_expired",
    "water_limit",
    "weight_needed",
]
ERROR_CODES: tuple[str, ...] = get_args(ErrorCode)


class ApiError(HTTPException):
    """`values` fill the placeholders in the app's text: {"days": 7}."""

    def __init__(
        self,
        status_code: int,
        code: ErrorCode,
        detail: str,
        *,
        values: dict[str, str | int | float] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(status_code=status_code, detail=detail, headers=headers)
        self.code = code
        self.values = values


async def _refusal(_request: Request, exc: ApiError) -> JSONResponse:
    body = {"detail": exc.detail, "code": exc.code}
    if exc.values:
        body["values"] = exc.values
    return JSONResponse(body, status_code=exc.status_code, headers=exc.headers)


async def _malformed(_request: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse({"detail": jsonable_encoder(exc.errors()), "code": "invalid_request"}, status_code=422)


def install(app: FastAPI) -> None:
    app.add_exception_handler(ApiError, _refusal)
    app.add_exception_handler(RequestValidationError, _malformed)
