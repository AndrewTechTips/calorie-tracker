import threading
import time

# In-memory cache of each user's weekly-recap AI CAPTION (the 1-2 sentence
# line above the otherwise-deterministic Wrapped screen — see
# services/recap_service.py). Keyed by (user_id, language): language is part
# of the key, not just a generation input, because the cached value is
# natural-language TEXT — without this a user who briefly switches languages
# would see a stale-language caption for up to a week (contrast
# food_cache_service.py, deliberately NOT language-keyed because it caches
# plain numbers).
#
# The metrics/insights are recomputed fresh on every request (cheap, ~4
# Supabase reads like GET /trends), so they always reflect a just-logged
# meal. Only the caption is cached, and only reused while the TOP INSIGHT
# KINDS it was written about are still the top kinds this week — if the
# week's story materially changes, the caption regenerates (consuming the
# weekly_recap quota, same as the old cache-miss path). Same rolling 7-day
# TTL, not a calendar-week boundary.
#
# In-memory, not a DB table — same reasoning as quota_service.py: single
# container (--workers 1), so a restart only regenerates a caption a little early,
# never blocks or serves past its real TTL.
_lock = threading.Lock()
_cache: dict[tuple[str, str], dict] = {}
TTL_SECONDS = 7 * 24 * 60 * 60


def get_recap_caption(user_id: str, language: str, top_kinds: list[str]) -> str | None:
    """The cached caption for this user+language, but only if it was written
    about the same set of top insight kinds that are top right now (order-
    insensitive). Returns None to signal "regenerate" on a kind change or a
    lapsed TTL."""
    with _lock:
        entry = _cache.get((user_id, language))
        if entry is None or time.time() - entry["generated_at"] >= TTL_SECONDS:
            return None
        if sorted(entry["top_kinds"]) != sorted(top_kinds):
            return None
        return entry["caption"]


def put_recap_caption(user_id: str, language: str, caption: str, top_kinds: list[str]) -> None:
    with _lock:
        _cache[(user_id, language)] = {
            "caption": caption,
            "top_kinds": list(top_kinds),
            "generated_at": time.time(),
        }
