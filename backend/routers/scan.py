import asyncio
import json
import logging
from io import BytesIO

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from PIL import Image
from pydantic import ValidationError

from auth import get_current_user, rate_limit_key
from errors import ApiError, ErrorCode
from models import DescriptionScanRequest, IngredientItem, ScanResult
from rate_limit import limiter
from services import ai_usage_service, quota_service
from services.gemini_service import (
    InvalidFoodInputError,
    ModelResponseUnusableError,
    ProviderCapacityError,
    VISION_PROVIDER_KEY,
    VISION_PROVIDER_PRIMARY,
    analyze_food_image,
    estimate_from_description,
)

logger = logging.getLogger("scan")

router = APIRouter(prefix="/scan", tags=["scan"])

ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic"}
# Stock Pillow (no extra codec plugin) can't decode HEIC, so we only run a real
# pixel-level verification on the formats it actually supports. HEIC is still
# gated by content-type + size above, same as before — not weaker than it was.
PIL_VERIFIABLE_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_IMAGE_BYTES = 8 * 1024 * 1024  # 8 MB
# 300, not a looser number: gemini_service.analyze_food_image truncates this to
# 300 chars anyway before it ever reaches Gemini, so a bigger cap here only
# used to invite a confusing "why was the rest of my context ignored" gap
# between what the frontend accepted and what actually got used.
MAX_CONTEXT_CHARS = 300
# Matches DescriptionScanRequest.attached_items' own max_length in models.py —
# repeated here because this multipart path parses its own JSON-encoded copy
# of the same shape rather than going through that Pydantic model directly.
MAX_ATTACHED_ITEMS = 3

# Every "no answer was produced" outcome on these routes is a 503, and they
# are NOT the same situation to the user: only AI_ERROR_CAPACITY means "stop
# for now". The frontend used to render EVERY 503 as "AI scanning is at
# capacity for today" — so a Gemini deadline on a long description told a
# user with 5 of 5 scans left that the app was done for the day (2026-09-30
# report). The cause travels in a header rather than the body so `detail`
# stays the plain string every existing caller and test reads; main.py's CORS
# config exposes it to the browser.
AI_ERROR_HEADER = "X-AI-Error"
AI_ERROR_CAPACITY = "capacity"   # ProviderCapacityError / the pool pre-check
AI_ERROR_TIMEOUT = "timeout"     # a stage deadline expired
AI_ERROR_UNUSABLE = "unusable"   # the provider answered, but not usably
AI_ERROR_FAILED = "failed"       # any other non-answer (provider chain exhausted)

# Present ("1") only when a failed attempt was NOT given back — the user's
# daily refund allowance (ai_usage_service._DAILY_REFUND_LIMIT) was already
# used up, or the refund itself failed. The frontend's retry copy promises
# "it didn't count against your scans"; this header is what stops it making
# that promise when it is not true. Exposed to the browser in main.py.
AI_CHARGED_HEADER = "X-AI-Charged"


_AI_ERROR_CODES: dict[str, ErrorCode] = {
    AI_ERROR_CAPACITY: "ai_capacity",
    AI_ERROR_TIMEOUT: "ai_timeout",
    AI_ERROR_UNUSABLE: "ai_unusable",
    AI_ERROR_FAILED: "ai_failed",
}


def ai_unavailable(cause: str, detail: str, *, charged: bool = False) -> ApiError:
    headers = {AI_ERROR_HEADER: cause}
    if charged:
        headers[AI_CHARGED_HEADER] = "1"
    return ApiError(503, _AI_ERROR_CODES[cause], detail, headers=headers)


async def refund_failed_attempt(consumed: bool, user_id: str, feature: str, *, capped: bool = True) -> bool:
    """Gives back the unit a failed attempt spent, if it spent one. Returns
    True when the user ends up CHARGED for this failure anyway — the daily
    refund cap was reached or the refund itself failed — so the caller can
    say so via ai_unavailable(charged=...). An attempt that never spent
    anything (consumed=False) is not charged and refunds nothing.

    capped=False only for ProviderCapacityError — no provider call was made,
    so there is nothing to bound (see ai_usage_service.refund)."""
    if not consumed:
        return False
    return not await ai_usage_service.refund(user_id, feature, capped=capped)


# ---------------------------------------------------------------------------
# Barcode-attachment merge — shared by both AI paths below. Deliberately NOT
# routed through Gemini for the arithmetic: the attached item(s) already carry
# exact, user-confirmed macros from a barcode lookup (frontend scales them to
# the confirmed weight before sending, same "known values, not a guess"
# convention as DailyLogCorrection in models.py), so summing them in here is
# strictly more reliable than trusting a second model call to add them up
# correctly. Gemini is still told about these items (see attached_item_names
# passed into analyze_food_image/estimate_from_description) so it excludes
# them from its own estimate instead of double-counting a component it can
# also see/read in the photo or description text.
# ---------------------------------------------------------------------------
def _merge_attached_items(data: dict, attached: list[IngredientItem]) -> dict:
    if not attached:
        return data
    extra = [item.model_dump() for item in attached]
    # ScanResult.ingredients caps at 15 total — leave room for the attached
    # items rather than risk exceeding it (Gemini's own list is already
    # schema-capped at 12, so this rarely trims anything in practice).
    ai_ingredients = (data.get("ingredients") or [])[: max(0, 15 - len(extra))]
    data["ingredients"] = ai_ingredients + extra
    data["weight_g"] = round(data.get("weight_g", 0) + sum(i.weight_g for i in attached), 1)
    # Calories are kept as whole integers everywhere (matches the top-level
    # meal circle UI and IngredientItem.calories/ScanResult.calories's own
    # int type) — unlike the macro fields below, which keep 1-decimal
    # precision.
    data["calories"] = round(data.get("calories", 0) + sum(i.calories for i in attached))
    data["protein"] = round(data.get("protein", 0) + sum(i.protein for i in attached), 1)
    data["carbs"] = round(data.get("carbs", 0) + sum(i.carbs for i in attached), 1)
    data["fats"] = round(data.get("fats", 0) + sum(i.fats for i in attached), 1)
    data["fiber"] = round(data.get("fiber", 0) + sum(i.fiber for i in attached), 1)
    data["sugar"] = round(data.get("sugar", 0) + sum(i.sugar for i in attached), 1)
    data["sodium"] = round(data.get("sodium", 0) + sum(i.sodium for i in attached), 1)
    return data


def _sum_attached_items(attached: list[IngredientItem]) -> dict:
    """The no-AI-call path: the user attached barcode item(s) but left the
    description blank (POST /scan/describe only — POST /scan always has an
    image, so it always calls Gemini). Purely deterministic, costs no Gemini
    quota, and returns the exact same ScanResult shape either way."""
    return {
        "food_name": " + ".join(item.food_name for item in attached),
        "weight_g": round(sum(i.weight_g for i in attached), 1),
        # Whole integer, same reasoning as _merge_attached_items above.
        "calories": round(sum(i.calories for i in attached)),
        "protein": round(sum(i.protein for i in attached), 1),
        "carbs": round(sum(i.carbs for i in attached), 1),
        "fats": round(sum(i.fats for i in attached), 1),
        "fiber": round(sum(i.fiber for i in attached), 1),
        "sugar": round(sum(i.sugar for i in attached), 1),
        "sodium": round(sum(i.sodium for i in attached), 1),
        "confidence_note": None,
        "ingredients": [item.model_dump() for item in attached],
    }


def _parse_attached_items_form(raw: str) -> list[IngredientItem]:
    """Parses POST /scan's JSON-encoded attached_items form field into the
    same shape DescriptionScanRequest.attached_items validates directly —
    multipart form data has no native way to carry a nested array, so the
    frontend JSON-encodes it into one text field instead."""
    try:
        raw_items = json.loads(raw or "[]")
        if not isinstance(raw_items, list):
            raise ValueError("attached_items must be a JSON array")
        return [IngredientItem.model_validate(item) for item in raw_items[:MAX_ATTACHED_ITEMS]]
    except (json.JSONDecodeError, ValidationError, ValueError) as exc:
        raise ApiError(422, "invalid_request", "Invalid attached item data.") from exc


@router.post("", response_model=ScanResult)
# Two clauses, not one: "10/minute" is the sustained/quota-aware ceiling
# (unchanged); "3/10 seconds" is the burst clause. A route-level
# @limiter.limit(...) decorator replaces rate_limit.py's app-wide defaults
# for this route rather than adding to them (see that file's long comment on
# why) — without a burst clause re-stated here, THIS endpoint specifically
# (the one that spends real Gemini quota per call) would be the one route
# with no flood protection at all.
@limiter.limit("10/minute;3/10 seconds", key_func=rate_limit_key)
# `response: Response` is required, not optional — see correct_log's own
# comment in routers/logs.py for why every key_func=rate_limit_key route
# needs this now that rate_limit.py sets headers_enabled=True.
async def scan_food(
    request: Request,
    response: Response,
    image: UploadFile = File(...),
    context_text: str = Form(default="", max_length=MAX_CONTEXT_CHARS),
    attached_items: str = Form(default="[]"),
    language: str = Form(default="en", max_length=5),
    user=Depends(get_current_user),
):
    parsed_attached_items = _parse_attached_items_form(attached_items)

    # Checked before touching the image at all: if the shared Gemini quota is
    # already spent, there's no point making the user upload/wait first.
    if not quota_service.has_capacity("gemini"):
        raise ai_unavailable(
            AI_ERROR_CAPACITY,
            "AI scanning is at capacity for today — try again tomorrow, or log this meal manually.",
        )

    if image.content_type not in ALLOWED_MIME_TYPES:
        raise ApiError(415, "image_unreadable", "Unsupported image type")

    # Content-Length covers the whole multipart body, not just the image part,
    # hence the small buffer — this is a cheap early rejection before we ever
    # read the body into memory; the authoritative check is still the actual
    # byte count below (a missing/wrong header can't be used to bypass it).
    content_length = request.headers.get("content-length")
    if content_length and content_length.isdigit() and int(content_length) > MAX_IMAGE_BYTES + 65_536:
        raise ApiError(413, "image_too_large", "Image too large (max 8MB)")

    # Everything below either talks to Supabase (ai_usage_service) or reads
    # the multipart body over the network (image.read()) — both can fail for
    # reasons that have nothing to do with the request's validity (a dropped
    # mobile connection mid-upload, a transient Supabase blip), and neither
    # was previously wrapped in a try/except. An exception raised here used
    # to propagate all the way past this route's own error handling to the
    # app-level generic handler — which, being wired into Starlette's
    # outermost ServerErrorMiddleware, returns a response with no CORS
    # headers (see main.py's unhandled_exception_handler for the full
    # explanation). The browser then can't read that response at all and
    # reports it as a bare network failure, which is exactly what read to
    # users as "can't contact the server" for a photo scan specifically —
    # image uploads are larger and take longer than every other request this
    # app makes, so they're the ones most likely to hit a connection drop
    # mid-flight on a weak mobile connection. Wrapping the whole body here
    # means every one of those failure modes now resolves to the same
    # friendly, already-localized 500 path below instead of an opaque
    # connection failure — deliberate defense-in-depth on top of (not a
    # replacement for) main.py's own fix, since it also gets this route a
    # properly logged, feature-specific error instead of the generic handler's
    # one-size-fits-all message.
    #
    # `consumed` gates every refund below. The handlers cover the whole block,
    # including the has_capacity() pre-check and the image read that run
    # BEFORE try_consume(), so without it a failure there would refund a unit
    # this request never spent — handing back a scan the user had legitimately
    # used earlier today.
    consumed = False
    try:
        # Per-user daily ceiling on top of the shared provider capacity check
        # above (services/ai_usage_service.py) — that one protects the shared
        # Gemini key from every user combined; this one protects it from any
        # single user monopolizing it. Also checked before touching the image.
        if not await ai_usage_service.has_capacity(user.id, "scan"):
            raise ApiError(429, "ai_limit_scan", await ai_usage_service.quota_message(user.id, "scan"))

        image_bytes = await image.read()
        if len(image_bytes) > MAX_IMAGE_BYTES:
            raise ApiError(413, "image_too_large", "Image too large (max 8MB)")

        # Defense-in-depth: the content-type header is client-supplied and can
        # be spoofed, so confirm the bytes actually decode as the image they
        # claim to be before spending a Gemini call on them.
        if image.content_type in PIL_VERIFIABLE_TYPES:
            try:
                with Image.open(BytesIO(image_bytes)) as img:
                    img.verify()
            except Exception:
                raise ApiError(415, "image_unreadable", "That file doesn't look like a valid image")

        # Atomic check-and-spend right before the real attempt (mirrors
        # quota_service.record_call's own positioning) — this, not the earlier
        # has_capacity() pre-check, is the airtight gate: see ai_usage_service's
        # module docstring for why the earlier check alone can't safely stop a
        # burst of concurrent requests from the same user.
        if not await ai_usage_service.try_consume(user.id, "scan"):
            raise ApiError(429, "ai_limit_scan", await ai_usage_service.quota_message(user.id, "scan"))
        consumed = True

        # context_text is free user input — it is treated as untrusted data
        # inside gemini_service, never concatenated into the system prompt itself.
        result = await analyze_food_image(
            image_bytes,
            image.content_type,
            context_text,
            attached_item_names=[item.food_name for item in parsed_attached_items],
            language="ro" if language == "ro" else "en",
            # Lets Stage 2 price an ingredient from this user's OWN saved
            # figures before consulting USDA/Open Food Facts or the model —
            # see gemini_service._resolve_ingredient's trust order.
            user_id=user.id,
        )
    except HTTPException:
        raise
    except ModelResponseUnusableError:
        # MUST stay above the InvalidFoodInputError clause below — it is a
        # subclass, so the base clause would otherwise swallow it and this
        # branch would be dead code.
        #
        # The provider answered, but the answer was truncated / malformed /
        # the wrong shape, so nothing ever judged this photo. Two things were
        # wrong here before, and they compounded:
        #   * the user was told "Couldn't identify food in that image" about a
        #     perfectly good photo. Unactionable — there is nothing to fix by
        #     retaking it, because the photo was never the problem.
        #   * the scan was charged anyway, because the refund logic below
        #     deliberately skips InvalidFoodInputError (a verdict IS an
        #     answer, so it stays billed) and could not tell the two apart.
        # This is the same "no answer was produced" contract as the timeout
        # and capacity branches below: refund, and return something the user
        # can act on by simply trying again.
        logger.warning("Stage 1 returned an unusable response for POST /scan; refunding the scan")
        charged = await refund_failed_attempt(consumed, user.id, "scan")
        raise ai_unavailable(
            AI_ERROR_UNUSABLE,
            "The AI couldn't read a result for that photo. Please try again in a moment.",
            charged=charged,
        )
    except InvalidFoodInputError:
        raise ApiError(
            422,
            "not_food_photo",
            "Couldn't identify food in that image. Try a clearer photo of your plate.",
        )
    except asyncio.TimeoutError:
        # A stage deadline expiring is a service-availability condition, not
        # a server fault, and it deserves copy that tells the user what to do
        # rather than the generic "something went wrong" a 500 implies. The
        # quota refund is the same as the branch below: no answer was
        # produced, so no scan is spent.
        logger.warning("Scan exceeded its stage deadline before any provider answered")
        charged = await refund_failed_attempt(consumed, user.id, "scan")
        raise ai_unavailable(
            AI_ERROR_TIMEOUT,
            "The AI is taking too long right now. Try again in a moment, or log this meal manually.",
            charged=charged,
        )
    except ProviderCapacityError:
        # The account-wide spend ceiling engaged mid-request (config.py's
        # gemini_model_rpd). No provider call was made, so the unit
        # try_consume() spent buys nothing — refund it, and say plainly that
        # this is a capacity condition rather than returning the generic 500
        # the branch below would. Same wording as scan_food's own pre-check.
        logger.warning("Global provider ceiling reached during %s", "POST /scan")
        charged = await refund_failed_attempt(consumed, user.id, "scan", capped=False)
        raise ai_unavailable(
            AI_ERROR_CAPACITY,
            "AI is at capacity for today — try again tomorrow, or log this manually.",
            charged=charged,
        )
    except Exception:
        # Never echo raw exception text back to the client — it can leak
        # internals (library errors, partial stack info, etc.). Log it
        # server-side with the actual detail and return a generic message.
        logger.exception("Unexpected error handling scan request")
        # Give the scan credit back. This branch is every way the attempt can
        # fail WITHOUT the user getting an answer: a provider timeout (now
        # including gemini_service's own Stage 1 / per-ingredient deadlines,
        # which surface as asyncio.TimeoutError), a 5xx, an exhausted
        # Gemini+Mistral fallover chain, or the multipart body dying mid-read
        # on a weak mobile connection. try_consume() above already spent the
        # unit — without this the user permanently loses one of 8 daily scans
        # because a provider had a bad minute.
        #
        # Deliberately NOT in the InvalidFoodInputError branch above: that is
        # a real answer from a real (billed) provider call, just a negative
        # one. See ai_usage_service.refund's own docstring.
        await refund_failed_attempt(consumed, user.id, "scan")
        raise ApiError(500, "ai_failed", "Could not analyze that photo right now. Please try again.")

    # Per-scan provenance telemetry. gemini_service stamps which provider
    # actually answered Stage 1; it logs the fallback case itself, and this
    # line ties that to the route and user so "how many of TODAY's scans were
    # fallback answers" is one grep rather than a correlation exercise.
    # ScanResult ignores unknown keys, so nothing here reaches the client —
    # see the PROPOSAL note in CLAUDE.md about whether it should.
    provider = result.get(VISION_PROVIDER_KEY, VISION_PROVIDER_PRIMARY)
    if provider != VISION_PROVIDER_PRIMARY:
        logger.warning(
            "POST /scan served a %s-fallback result to user %s — the estimate the user "
            "sees is presented with the same confidence as a Gemini one, and measurably "
            "should not be.",
            provider, user.id,
        )

    return _merge_attached_items(result, parsed_attached_items)


@router.post("/describe", response_model=ScanResult)
# See scan_food's burst-clause comment above — same reasoning applies here.
@limiter.limit("10/minute;3/10 seconds", key_func=rate_limit_key)
# See scan_food's own comment above — same fix, same reason.
async def scan_description(request: Request, response: Response, payload: DescriptionScanRequest, user=Depends(get_current_user)):
    """The no-photo logging path: the user types (or voice-dictates, see
    frontend/src/log/scan.ts) a description instead of taking a photo, optionally
    with barcode-scanned product(s) attached (payload.attached_items). Text
    estimation runs on gemini-3.8-flash with one non-Google fallback attempt
    (see gemini_service.py's _generate_text). Unlike POST /scan above it has
    no proactive "at capacity" gate: on a paid tier there is no realistic
    "everything is exhausted" state left to guard against here."""
    description = payload.description.strip()
    attached = payload.attached_items

    if not description and not attached:
        raise ApiError(
            422,
            "invalid_request",
            "Describe what you ate, or attach at least one scanned product.",
        )

    # Attached item(s) with no text at all: nothing to estimate, so skip the
    # call entirely — deterministic sum, zero AI quota cost.
    if not description:
        return _sum_attached_items(attached)

    # The whole block below is one try/except, not just the AI call — see
    # scan_food's own comment above for why: try_consume() is a Supabase RPC
    # and can fail for reasons that have nothing to do with this request
    # (a transient DB blip), and if that exception isn't caught here it
    # propagates to the app-level generic handler, which — being wired into
    # Starlette's outermost ServerErrorMiddleware, above CORSMiddleware —
    # returns a response with no CORS headers (see main.py's
    # unhandled_exception_handler). The browser then can't read the response
    # at all and reports it as a network failure rather than a 500.
    #
    # Same `consumed` guard as scan_food: if try_consume() itself raises, this
    # request is not known to have spent anything, so it must not refund.
    consumed = False
    try:
        # Checked-and-spent atomically, only on this real-attempt path — never
        # for the deterministic attached-items-only path above, which never
        # touches an AI provider at all (see this module's own docstring on
        # services/ai_usage_service.py for why a non-attempt must never spend
        # quota).
        if not await ai_usage_service.try_consume(user.id, "scan_describe"):
            raise ApiError(429, "ai_limit_scan_describe", await ai_usage_service.quota_message(user.id, "scan_describe"))
        consumed = True

        result = await estimate_from_description(
            description,
            attached_item_names=[item.food_name for item in attached],
            language=payload.language,
            # Same personal-foods trust order as the photo path above.
            user_id=user.id,
        )
    except HTTPException:
        raise
    except ModelResponseUnusableError:
        # Identical contract to scan_food's own branch above (see it for the
        # full reasoning) — and identical ordering requirement: this clause
        # must precede the InvalidFoodInputError one it subclasses.
        logger.warning("Stage 1 returned an unusable response for POST /scan/describe; refunding")
        charged = await refund_failed_attempt(consumed, user.id, "scan_describe")
        raise ai_unavailable(
            AI_ERROR_UNUSABLE,
            "The AI couldn't read a result for that description. Please try again in a moment.",
            charged=charged,
        )
    except InvalidFoodInputError:
        raise ApiError(
            422,
            "not_food_description",
            "Couldn't recognize a food in that description. Try rephrasing, or log it manually.",
        )
    except asyncio.TimeoutError:
        # Same contract as scan_food above — a deadline is a 503, and the
        # attempt is refunded because it produced no answer.
        logger.warning("Description estimate exceeded its stage deadline")
        charged = await refund_failed_attempt(consumed, user.id, "scan_describe")
        raise ai_unavailable(
            AI_ERROR_TIMEOUT,
            "The AI is taking too long right now. Try again in a moment, or log this meal manually.",
            charged=charged,
        )
    except ProviderCapacityError:
        # The account-wide spend ceiling engaged mid-request (config.py's
        # gemini_model_rpd). No provider call was made, so the unit
        # try_consume() spent buys nothing — refund it, and say plainly that
        # this is a capacity condition rather than returning the generic 500
        # the branch below would. Same wording as scan_food's own pre-check.
        logger.warning("Global provider ceiling reached during %s", "POST /scan/describe")
        charged = await refund_failed_attempt(consumed, user.id, "scan_describe", capped=False)
        raise ai_unavailable(
            AI_ERROR_CAPACITY,
            "AI is at capacity for today — try again tomorrow, or log this manually.",
            charged=charged,
        )
    except Exception:
        logger.exception("Unexpected error estimating from description")
        # Same contract as scan_food above — refund a non-answer, keep
        # charging for an invalid_input verdict (handled in its own branch).
        await refund_failed_attempt(consumed, user.id, "scan_describe")
        raise ApiError(500, "ai_failed", "Could not process that description right now. Please try again.")

    return _merge_attached_items(result, attached)
