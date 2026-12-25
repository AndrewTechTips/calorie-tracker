"""The "+250 ml" on the water reminder: a link that adds one glass, once, for
one person, for a few hours.

A service worker has no session to sign a request with, and the app may be
closed, so what the reminder carries is the permission itself. It can do this
one thing. The glass's own id is inside it, so the database is what makes it
single-use: a second tap, or a request sent again, finds the glass there.

The key is made from the push private key, which exists wherever reminders do:
there is nothing else to set up.
"""
import base64
import hashlib
import hmac
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import NamedTuple

from config import get_settings

GLASS_ML = 250
VALID_FOR = timedelta(hours=12)


class Glass(NamedTuple):
    user_id: str
    entry_id: str
    amount_ml: int


def _signature(body: str) -> str:
    key = hashlib.sha256(b"ironlog water link:" + get_settings().vapid_private_key.encode()).digest()
    return _encode(hmac.new(key, body.encode(), hashlib.sha256).digest())


def _encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def make(user_id: str, amount_ml: int = GLASS_ML, now: datetime | None = None) -> str:
    until = (now or datetime.now(timezone.utc)) + VALID_FOR
    body = _encode(json.dumps([user_id, str(uuid.uuid4()), amount_ml, int(until.timestamp())]).encode())
    return f"{body}.{_signature(body)}"


def read(token: str, now: datetime | None = None) -> Glass | None:
    """None: not ours, changed, or too old."""
    body, _, signature = token.partition(".")
    if not get_settings().vapid_private_key or not hmac.compare_digest(_signature(body).encode(), signature.encode()):
        return None
    user_id, entry_id, amount_ml, until = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    if (now or datetime.now(timezone.utc)).timestamp() > until:
        return None
    return Glass(user_id, entry_id, amount_ml)
