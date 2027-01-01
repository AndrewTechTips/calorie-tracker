"""What Ollie can wear, and where it goes. The app has the same list, with the
badge or the season that brings each thing (frontend/src/coach/wardrobe.ts); a unit test there
compares the two.

Which badges someone has is worked out in the app, so that is also who says what
is owned. It is only clothes: nothing here is worth protecting from its owner.
"""

THINGS: dict[str, tuple[str, ...]] = {
    "head": ("flower", "chef", "headphones", "crown", "santa", "beanie"),
    "face": ("sunglasses", "glasses"),
    "body": ("bowtie", "scarf", "medal", "cape", "belt", "duck"),
    "hand": ("dumbbell", "carrot", "teddy", "balloon"),
}
KNOWN = tuple(thing for things in THINGS.values() for thing in things)


def owned_things(stored: object) -> list[str]:
    """Those we know, once each and always in the same order."""
    return [thing for thing in KNOWN if thing in stored] if isinstance(stored, (list, tuple, set)) else []


def worn_things(stored: object, owned: list[str]) -> dict[str, str | None]:
    """One thing at most in each place, and only what is owned."""
    worn = stored if isinstance(stored, dict) else {}
    return {
        place: worn.get(place) if worn.get(place) in things and worn.get(place) in owned else None
        for place, things in THINGS.items()
    }
