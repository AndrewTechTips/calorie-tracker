"""What the paid AI pipeline actually costs — measured, not estimated.

UPGRADE_PLAN.md A1 (2026-11-15). Every cost figure this project had was a
projection from a handful of controlled runs, and production keeps no log
history to check one against (deploys recreate the container; Sentry is off
by choice). Meanwhile gemini-3.8-flash's introductory price ends on
2026-12-31 and doubles, and `gemini_model_rpd` — the account-wide spend
ceiling — was sized from a per-call cost measured before Stage 1 started
pricing the meal itself. Resetting that ceiling needs real numbers.

WHAT IS RECORDED. For every Gemini response (the only billed provider: Groq
and Mistral run on free tiers), the token counts Google reports in
`usage_metadata` — prompt, cached, thinking, answer — plus whether the answer
was truncated at MAX_TOKENS (billed in full, useless). Keyed by UTC day,
feature (scan / scan_describe / log_correction / …), stage (which prompt) and
model. Nothing user-identifying: no user id, no food names, no text.

WHY IN MEMORY, FLUSHED IN ONE BATCH. Writing a row per call would add a
Supabase request behind every AI call, and request volume counts toward the
free plan's log-ingestion allowance the 2026-10-01 audit worked to bring
down. The accumulator holds a few dozen keys at most (days x features x
stages x models), and `flush()` sends all of them in ONE RPC that adds the
deltas atomically, every FLUSH_INTERVAL_MINUTES and once at shutdown — at most
48 requests a day, and none on a day with no AI use.

FAILURE POSTURE. This is bookkeeping, so it must never fail a user's request
and never lose data quietly:
  * record() swallows everything — a malformed usage object is skipped, not
    raised into the scan path;
  * a failed flush keeps the batch, unchanged and under the SAME batch id,
    and resends it first on the next tick. The id is what makes a resend
    safe: a request can fail on the way back after the database already
    committed it (a read timeout), and add_ai_token_usage records each
    applied id and ignores a repeat, so an ambiguous failure can never
    count the same calls twice;
  * an un-applied migration (PostgREST PGRST202, no such function) is logged
    once at WARNING and the counts keep accumulating in memory until the SQL
    is applied, so deploying the code first loses nothing measured meanwhile.
A process restart loses whatever has not been flushed yet — at most one
interval — which is the same trade quota_service's in-memory counters make.

Single process by design (`--workers 1`, see backend/Dockerfile), so a module
lock is enough.
"""

import contextlib
import contextvars
import functools
import logging
import threading
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone

from fastapi.concurrency import run_in_threadpool

from database import get_supabase
from services.db_tolerance import describe_db_error, is_transient_db_error

logger = logging.getLogger(__name__)

FLUSH_INTERVAL_MINUTES = 30
RPC_NAME = "add_ai_token_usage"
UNATTRIBUTED = "other"

# Which product feature the current request is serving. Set by the top-level
# AI entry points in gemini_service (see `attributed`); inherited by every
# task asyncio.gather spawns, so the per-ingredient fan-out is charged to the
# request that caused it.
_current_feature: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "ironlog_ai_cost_feature", default=None
)


@contextlib.contextmanager
def feature_scope(feature: str):
    """Attributes every AI call inside the block to `feature`. The OUTER scope
    wins when nested, so a helper that is itself an entry point (e.g. the
    rename path's macro lookup reached from inside another feature) never
    re-labels the caller's spend."""
    if _current_feature.get() is not None:
        yield
        return
    token = _current_feature.set(feature)
    try:
        yield
    finally:
        _current_feature.reset(token)


def attributed(feature: str):
    """Decorator form of feature_scope for an async entry point."""

    def decorate(fn):
        @functools.wraps(fn)
        async def wrapper(*args, **kwargs):
            with feature_scope(feature):
                return await fn(*args, **kwargs)

        return wrapper

    return decorate


@dataclass
class _Counts:
    calls: int = 0
    prompt_tokens: int = 0
    cached_tokens: int = 0
    thinking_tokens: int = 0
    answer_tokens: int = 0
    truncated: int = 0

    def add(self, other: "_Counts") -> None:
        self.calls += other.calls
        self.prompt_tokens += other.prompt_tokens
        self.cached_tokens += other.cached_tokens
        self.thinking_tokens += other.thinking_tokens
        self.answer_tokens += other.answer_tokens
        self.truncated += other.truncated


_COUNT_FIELDS = ("calls", "prompt_tokens", "cached_tokens", "thinking_tokens", "answer_tokens", "truncated")

# (usage_date ISO string, feature, stage, model) -> _Counts
_pending: dict[tuple[str, str, str, str], _Counts] = {}
# Batches a flush could not confirm, oldest first, each with the id it was
# first sent under. Resent verbatim — never merged — because any of them may
# already be in the database.
_unconfirmed: list[tuple[str, list[dict]]] = []
_lock = threading.Lock()
_missing_rpc_warned = False


def _token(usage, field: str) -> int:
    value = getattr(usage, field, None)
    # Google omits a field (None) rather than sending 0 when it does not
    # apply — no cache hit, a model that did not think.
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0
    return max(0, int(value))


def record(*, model: str, stage: str, usage, truncated: bool = False, now: datetime | None = None) -> None:
    """Adds one billed Gemini response. Never raises."""
    try:
        counts = _Counts(
            calls=1,
            prompt_tokens=_token(usage, "prompt_token_count"),
            cached_tokens=_token(usage, "cached_content_token_count"),
            thinking_tokens=_token(usage, "thoughts_token_count"),
            answer_tokens=_token(usage, "candidates_token_count"),
            truncated=1 if truncated else 0,
        )
        day = (now or datetime.now(timezone.utc)).date().isoformat()
        key = (day, _current_feature.get() or UNATTRIBUTED, stage, model)
        with _lock:
            _pending.setdefault(key, _Counts()).add(counts)
    except Exception:  # noqa: BLE001 - bookkeeping must never fail a scan
        logger.exception("Could not record AI token usage")


def snapshot() -> list[dict]:
    """Everything not yet confirmed — unconfirmed batches plus new pending
    counts — summed per key, as the totals the database will end up with."""
    with _lock:
        totals: dict[tuple, _Counts] = {}
        for _, rows in _unconfirmed:
            for r in rows:
                key = (r["usage_date"], r["feature"], r["stage"], r["model"])
                totals.setdefault(key, _Counts()).add(_counts_from_row(r))
        for key, counts in _pending.items():
            totals.setdefault(key, _Counts()).add(counts)
        return [_row(key, counts) for key, counts in sorted(totals.items())]


def _counts_from_row(row: dict) -> _Counts:
    return _Counts(**{field: row[field] for field in _COUNT_FIELDS})


def _row(key, counts: _Counts) -> dict:
    day, feature, stage, model = key
    return {
        "usage_date": day,
        "feature": feature,
        "stage": stage,
        "model": model,
        "calls": counts.calls,
        "prompt_tokens": counts.prompt_tokens,
        "cached_tokens": counts.cached_tokens,
        "thinking_tokens": counts.thinking_tokens,
        "answer_tokens": counts.answer_tokens,
        "truncated": counts.truncated,
    }


async def _send(batch_id: str, rows: list[dict]) -> None:
    await run_in_threadpool(
        lambda: get_supabase().rpc(RPC_NAME, {"p_batch_id": batch_id, "p_rows": rows}).execute()
    )


async def flush() -> int:
    """Sends every unconfirmed batch, then everything newly pending as one
    more batch, one RPC per batch (in practice one). Returns the number of
    rows confirmed. Never raises."""
    global _missing_rpc_warned
    with _lock:
        if _pending:
            new_rows = [_row(key, counts) for key, counts in sorted(_pending.items())]
            _unconfirmed.append((str(uuid.uuid4()), new_rows))
            _pending.clear()
        queue = list(_unconfirmed)
    if not queue:
        return 0

    confirmed = 0
    for batch_id, rows in queue:
        try:
            await _send(batch_id, rows)
        except Exception as exc:  # noqa: BLE001 - see FAILURE POSTURE above
            if getattr(exc, "code", None) == "PGRST202":
                # No such function: certainly nothing was applied, so the
                # queued batches can safely be folded into one instead of
                # growing by one batch per tick until the SQL is run.
                _fold_unapplied()
                if not _missing_rpc_warned:
                    _missing_rpc_warned = True
                    logger.warning(
                        "%s is not in the database yet — AI token usage is being kept in memory "
                        "until sql/ai_token_usage_migration.sql is applied", RPC_NAME,
                    )
            elif is_transient_db_error(exc):
                logger.warning("AI token usage flush skipped, will retry: %s", describe_db_error(exc))
            else:
                logger.exception("AI token usage flush failed, will retry")
            return confirmed  # keep order: later batches wait behind this one
        with _lock:
            _unconfirmed[:] = [b for b in _unconfirmed if b[0] != batch_id]
        confirmed += len(rows)
    _missing_rpc_warned = False
    return confirmed


def _fold_unapplied() -> None:
    """Merges every unconfirmed batch into one under a fresh id. Only safe
    when NONE of them can have been applied (the function does not exist)."""
    with _lock:
        if len(_unconfirmed) < 2:
            return
        merged: dict[tuple, _Counts] = {}
        for _, rows in _unconfirmed:
            for r in rows:
                key = (r["usage_date"], r["feature"], r["stage"], r["model"])
                merged.setdefault(key, _Counts()).add(_counts_from_row(r))
        _unconfirmed[:] = [(str(uuid.uuid4()), [_row(k, c) for k, c in sorted(merged.items())])]


def register_job(scheduler) -> None:
    """Adds the periodic flush to the app's one shared scheduler (main.py)."""
    scheduler.add_job(
        flush,
        "interval",
        minutes=FLUSH_INTERVAL_MINUTES,
        id="ai_token_usage_flush",
        max_instances=1,
        coalesce=True,
    )
    logger.info("Started AI token usage flush (every %d minutes)", FLUSH_INTERVAL_MINUTES)


def _reset_for_tests() -> None:
    global _missing_rpc_warned
    with _lock:
        _pending.clear()
        _unconfirmed.clear()
    _missing_rpc_warned = False
