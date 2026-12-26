# What is left

Everything else that was planned is in the app. How it came to be is in the git history.

## Next, with the phone at hand

- **Measure on a real phone** (USB, `chrome://inspect`): frames while scrolling each tab and opening
  each sheet. The screen draws up to 120 times a second, so a frame has 8 ms.
- **Water that leans with the phone.** Only if that measurement leaves room for it; off with reduced
  motion.

## Work of its own

- **Calories, more exact.** Research first, then one change at a time, measured with
  `RUN_GOLDEN_EVAL=1` before and after, at least three runs each.
  - The database lookup is switched off (`NUTRITION_DB_GROUNDING_ENABLED`), because the model alone
    measured better. It stays in the code until this research says whether a better version of it
    earns its place.
  - The backup for photos was wrong six times out of six, about three times too many calories.
    Keep it, or answer "try again" and give the scan back?
  - Cheaper at the same quality: a lower thinking level, a shorter path for a simple description,
    the image resolution sent. The separate pool for composite dishes had no calls in 19 days.
- **Something for Ollie to wear.** Three places (head, body, hand), six to eight things to begin with,
  earned through badges and chosen in a small row; the 2D Ollie wears them too. What hangs where is in
  `frontend/design/ollie/`. Then: should the Ollie on the home screen move like the 3D one?

## Before a public launch

- **Name.** Play Store, App Store, EUIPO/TMview and the domain, checked together. The `ironlog_*`
  storage keys and the sign-in key stay as they are, or everyone loses what is on their device.
- **Logo**, with everything drawn from it: adaptive and monochrome icons, splash, notification badge,
  and the letters "IL" wherever they stand for one today.
- **Domain** for the app and the API: CORS, the CSP's `connect-src`, `API_BASE_URL` in
  `frontend/src/config.ts` and in `frontend/public/sw.js`, the addresses in Supabase Auth, the VAPID
  subject. The domain root needs a short page about the app; today it opens on a sign-in form.
- **Bot protection at sign-up.** The code is ready (`TURNSTILE_SITE_KEY`); it needs a Cloudflare
  Turnstile site and its secret in Supabase.
- **Paid version.** What is free, what is paid, the price, and the provider. The licence goes with it:
  the README's badge says MIT, but there is no licence file.
- **Google Play.** A developer account (25 USD once), the health and data-safety forms, the app
  wrapped as a TWA with `assetlinks.json` on the domain, and a closed test with 12 people for 14
  days. iOS stays an installable web app.

## Owner's switches

- **Nightly database copies** are written and rehearsed, off until two lines are in the server's
  `.env`: see `backup/README.md`. After that, restore one real copy once.
