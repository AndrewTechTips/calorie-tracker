import random

# Push notification body copy — English + Romanian, matching
# the app's two-language scope (see that file's own
# comment on why this app deliberately doesn't try to scale beyond en/ro).
# Kept as its own small module rather than folded into
# notification_scheduler.py so the "what does each notification actually
# say" question has one obvious place to answer, independent of the
# scheduling/eligibility logic around it.
#
# Voiced as Ollie, the app's 3D companion (frontend/src/coach), first person — this is the one place the backend talks
# directly to a user in a moment they didn't ask for, so it reads like a
# companion who noticed something, not a system alert: warm and premium,
# never cheesy or emoji-heavy. Each key holds a short list of phrasings
# rather than one fixed line so the same nudge doesn't read identically
# every time it fires (particularly interval-mode reminders, which can
# repeat several times a day) — notification_text() below picks one at
# random per send.
#
# Nothing here says what was missed, what is about to be lost, or that anyone
# is behind (UPGRADE_PLAN.md 6C): that gets notifications turned off, and it is
# no way to talk to someone about their food. Each line must be true whatever
# the day looks like: the daily reminder comes whether or not they have logged.
_COPY = {
    "en": {
        "daily_reminder": [
            ("Ollie", "How is today going? If a meal isn't written down yet, now is a good moment."),
            ("Ollie", "Your reminder: a minute for today's meals, and that's it."),
            ("Ollie", "Quick check-in. Anything to add to today?"),
        ],
        "food_morning": [
            ("Ollie", "Good morning! Had breakfast? Write it down while you still remember it."),
            ("Ollie", "If you've had breakfast, it takes a few seconds to add it."),
        ],
        "food_midday": [
            ("Ollie", "Had lunch? A photo of the plate is enough."),
            ("Ollie", "When you have a minute, tell me what you ate. I'll do the maths."),
        ],
        "food_evening": [
            ("Ollie", "How was today? A minute is enough to write it down."),
            ("Ollie", "If you'd like to add today's meals, I'm here."),
        ],
        "water_nudge": [
            ("Ollie", "Time for a glass of water?"),
            ("Ollie", "I'm having a glass of water. Join me?"),
        ],
        "discover_pick": [
            ("Ollie", "Thinking about dinner? I have a recipe that fits what's left of today."),
            ("Ollie", "If you're cooking tonight, there's a recipe that fits your day in Recipes."),
        ],
        "weekly_recap_good": [
            ("Your week with Ollie", "Days on target: {adherent} of {logged}. Lovely week. See the whole of it."),
            ("Your week with Ollie", "{adherent} of {logged} days on target. I'm proud of us. Here's your recap."),
        ],
        "weekly_recap": [
            ("Your week with Ollie", "Your week is ready: what you ate, what went well."),
            ("Your week with Ollie", "I've put your week together. Have a look when you have a minute."),
        ],
        "test": [
            ("Iron Log", "It works! This is how my reminders will look."),
        ],
    },
    "ro": {
        "daily_reminder": [
            ("Ollie", "Cum merge ziua? Dacă mai ai o masă de notat, acum e un moment bun."),
            ("Ollie", "Mementoul tău: un minut pentru mesele de azi și gata."),
            ("Ollie", "Trec să te întreb: mai e ceva de adăugat azi?"),
        ],
        "food_morning": [
            ("Ollie", "Bună dimineața! Ai luat micul dejun? Notează-l cât îl ai în minte."),
            ("Ollie", "Dacă ai mâncat de dimineață, îl adaugi în câteva secunde."),
        ],
        "food_midday": [
            ("Ollie", "Ai luat prânzul? Ajunge o poză cu farfuria."),
            ("Ollie", "Când ai un minut, spune-mi ce ai mâncat. Socotelile le fac eu."),
        ],
        "food_evening": [
            ("Ollie", "Cum a fost azi? Un minut ajunge ca să notezi."),
            ("Ollie", "Dacă vrei să adaugi mesele de azi, sunt aici."),
        ],
        "water_nudge": [
            ("Ollie", "Facem o pauză pentru un pahar cu apă?"),
            ("Ollie", "Eu beau un pahar cu apă. Vii și tu?"),
        ],
        "discover_pick": [
            ("Ollie", "Te gândești la cină? Am o rețetă care se potrivește cu ce ți-a rămas azi."),
            ("Ollie", "Dacă gătești diseară, te așteaptă la Rețete una potrivită cu ziua ta."),
        ],
        "weekly_recap_good": [
            ("Săptămâna ta cu Ollie", "Zile pe țintă: {adherent} din {logged}. Frumoasă săptămână! Vezi cum a fost."),
            ("Săptămâna ta cu Ollie", "Pe țintă: {adherent} din {logged}. Sunt mândru de noi. Uite cum a fost săptămâna."),
        ],
        "weekly_recap": [
            ("Săptămâna ta cu Ollie", "Săptămâna ta e gata: ce ai mâncat și ce a mers bine."),
            ("Săptămâna ta cu Ollie", "Ți-am pus săptămâna cap la cap. Aruncă o privire când ai un minut."),
        ],
        "test": [
            ("Iron Log", "Merge! Așa vor arăta mementourile mele."),
        ],
    },
}

# What is on a notification besides its text. {total} and {target} are filled
# in by the service worker (frontend/public/sw.js), from the server's answer.
_LABELS = {
    "en": {
        "open": "Open",
        "add_water": "+{ml} ml",
        "water_added": "Done, {ml} ml added. Today: {total} of {target} ml.",
        "water_failed": "I couldn't add it. Tap to open the app and add it there.",
    },
    "ro": {
        "open": "Deschide",
        "add_water": "+{ml} ml",
        "water_added": "Gata, am adăugat {ml} ml. Azi: {total} din {target} ml.",
        "water_failed": "Nu am putut adăuga. Atinge ca să deschizi aplicația și adaugă de acolo.",
    },
}


def label(language: str, key: str) -> str:
    return _LABELS.get(language, _LABELS["en"])[key]


def notification_text(language: str, key: str, **format_args) -> tuple[str, str]:
    """(title, body) in the given language, formatted with format_args (used
    only by the weekly-recap keys' {adherent}/{logged} placeholders). Falls
    back to English for an unrecognized language string — same defensive
    "never let a bad stored value break a background sweep" posture as
    notification_service.parse_hhmm's fallback. Picks one variation at
    random from `key`'s list each call, so a repeating nudge (e.g.
    interval-mode daily reminders) doesn't read identically every time."""
    variations = _COPY.get(language, _COPY["en"]).get(key) or _COPY["en"][key]
    title, body = random.choice(variations)
    return title, body.format(**format_args)
