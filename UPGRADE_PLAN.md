# Iron Log — Upgrade Plan

Branch: `feature/massive-react-upgrade` · Audit date: 2026-11-15 · Status: **plan only, no app code changed**

This is the master plan for the architecture, UX and branding upgrade. It has three parts:
what the audit found (sections 2–6), what to build and in which order (sections 7–8), and the
product proposals (sections 9–12).

**How to use it**

- `- [ ]` is open, `- [x]` is done **and verified**. A box is ticked only after its "Done when"
  check has passed, including the live browser pass in section 13.
- Every finding is labelled by how it was established: **measured** (I ran it this session),
  **read** (taken from the code), **researched** (from the web, link in section 16), or
  **estimate** (derived, with the assumptions stated). Researched pricing figures came from
  third-party pages; confirm them on the vendor's own pricing page before budgeting.
- Phases are ordered by dependency, not by size. Phase 0 is worth shipping even if nothing else
  in this document ever happens.

---

## 1. Verdict in one page

1. **The app is in better shape than "initial vanilla prototype" suggests.** 1,346 backend tests
   pass in 4.6 s, the AI pipeline is carefully bounded, offline support exists (IndexedDB
   snapshot + write queue + service worker), and the UI is polished in both themes. The
   upgrade should protect that, not restart it.
2. **Migrate to React + TypeScript, but incrementally and inside the existing Vite build.** A
   big-bang rewrite of 38,700 lines of JS with zero frontend tests would trade a working app
   for a risky one. React will not make the app faster for users; it buys a typed
   API contract, testable components and development speed. The order is: safety net →
   TypeScript and a generated API client → React islands, new surfaces first → dashboard last.
3. **The biggest user-facing wins need no framework at all.** The live pass found the whole
   startup batch is fetched twice on every reload, the Android back button is not handled, a
   layout break at 320 px, and a dashboard where the food journal starts below the fold. These
   are Phase 0.
4. **AI is the only cost that scales, and it doubles on 2027-01-01.** Infrastructure is about
   €6/month. A typical scan costs roughly $0.009 today and roughly $0.019 from January
   (estimate). The account-wide spend ceiling was sized before one-shot pricing made each call
   2–3× more expensive, so its dollar meaning is stale. Re-measure before the price change.
5. **The 7-day log retention is the main product constraint on retention features.** Streaks cap
   at 7, a 113-day member's profile shows "2 days logged", and there is no long history to come
   back to. Storage is not the blocker: a year of full logs is about 2.3 MB per active user
   (estimate). This is a decision for you (section 14).
6. **Play Store: ship the PWA as a Trusted Web Activity.** No rewrite, same code, push and
   camera keep working. It needs a custom domain, back-button handling, and a 14-day closed
   test with 12 testers, which your existing users can cover.
7. **Rename.** "Iron Log" collides with at least five store apps, all workout loggers, while this
   app is nutrition-first. Recommended: **Vatra** (Romanian for hearth), keeping Ollie as the
   in-app companion. Alternatives and collision checks are in section 12.
8. **No WebSockets, no Next.js, no React Native, no Tailwind rewrite.** Reasons in section 6.

---

## 2. Audit baseline

### 2.1 What was checked

- [x] Repository survey: every directory, line counts, dependency and CI files (measured)
- [x] Backend test suite run locally: **1,346 passed, 32 skipped** (the skipped ones are the
      opt-in live evals), 4.61 s (measured)
- [x] Production frontend build measured (`npm run build`, Vite 8.3.6) (measured)
- [x] Read in full or in the relevant part: `api.js`, `sw.js`, `db.js`, `auth.js`, `app.js`
      boot path, `tutorial.js`, `main.py`, `auth.py`, the extraction prompts and the macro
      block in `gemini_service.py`, `schema.sql` structure, both CI workflows, the Dockerfile
- [x] Live pass of the signed-in app against a local backend (background jobs off) and the real
      database, read-only: 320, 375 and 1280 px widths, light theme, Romanian
- [x] Web research: migration patterns, offline caching, Play Store rules, Gemini pricing and
      image tokens, Supabase auth verification, infra pricing, onboarding and retention,
      component libraries, name collisions
- [ ] **Not done — Chrome on the production site.** The Claude in Chrome extension was not
      connected, so the live pass ran in the app's built-in browser pane (Chromium) against
      localhost. Install/sign in at
      https://chromewebstore.google.com/detail/fcoeoabgfenejglbffodgkkbkcdhcgfn and re-run
      section 13 on `andrewtechtips.github.io`.
- [ ] Not done — dark and AMOLED themes, English UI, real Android device, Lighthouse score,
      frame-rate measurement. The pane's paint timings are not trustworthy (it reported a first
      paint at 5.9 s on a page that was visibly ready much earlier), so no FPS or LCP number is
      claimed in this document.
- [ ] Not done — any flow that writes data or spends AI quota (scan, describe, log, delete).
      The pass was deliberately read-only on a real account.

### 2.2 Size of the codebase (measured)

| Area | Size | Notes |
|---|---|---|
| Frontend JS | 38,746 lines, 76 modules | `app.js` 7,904 · `progress.js` 2,736 · `ui.js` 2,556 · `i18n.js` 2,362 · `scan.js` 2,198 |
| Frontend CSS | 18,071 lines, one file | 142 keyframes, 74 `backdrop-filter`, 57 `will-change`, 46 reduced-motion rules |
| Frontend HTML | `index.html` 4,965 lines | 5 views, 36 bottom sheets plus the full-screen workout views and tutorial overlay, 205 inline SVGs, all in one document |
| Backend Python | 23,507 lines | `gemini_service.py` 4,502 · `nutrition_db_service.py` 2,059 (off by default) |
| Backend tests | 13,082 lines, 53 files | No linter, formatter or type checker |
| Frontend tests | **0** | No type checking, no lint; CI only builds |
| SQL | 2,411 lines | 20 tables, 20 with RLS enabled, 24 indexes, hand-applied migrations |
| API | 75 routes in 20 routers | |
| Git | 317 commits, 2026-07-14 → 2026-11-08 | |

### 2.3 Production bundle (measured)

| File | Raw | Gzip |
|---|---|---|
| `index.html` | 342.6 kB | 86.3 kB |
| `main.css` | 318.5 kB | 54.0 kB |
| `main.js` | 319.9 kB | 95.9 kB |
| `i18n.js` | 102.8 kB | 36.3 kB |
| Lazy chunks (progress, discover, settings, tutorial, pdf fonts, …) | — | ~133 kB total |
| `ollie_model.glb` | 458 kB | loaded when idle |

The first load is about **273 kB gzipped** of HTML, CSS and JS before the Supabase CDN script.
The HTML is the surprise: 86 kB of it is markup for 36 sheets that start hidden.

### 2.4 Runtime facts from the live pass (measured, 375×812)

- 3,344 DOM nodes at boot; 36 hidden sheets in the document.
- 67 elements with `will-change` set, 11 animations running while the dashboard is idle, 6
  visible `backdrop-filter` surfaces.
- No long tasks and a clean console on a desktop-class CPU. This says nothing yet about a
  low-end phone.
- One reload makes **28 API GETs for 18 distinct endpoints**, plus a CORS preflight for each
  distinct URL (finding B1 and P3).

---

## 3. Bugs and defects found

Ordered by user impact. All are fixable on the current vanilla code.

### B1 — The whole startup batch runs twice on every reload (measured, root cause confirmed)

On reload of a signed-in session, supabase-js emits `SIGNED_IN` (at ~197 ms) and then
`INITIAL_SESSION` (at ~204 ms). The guard at `frontend/js/auth.js:708` only skips a repeated
`SIGNED_IN` for the same user, so `INITIAL_SESSION` passes and `onSignedIn()` runs a second
time. Confirmed with a temporary log line (since removed) and in the backend access log:
`/targets`, `/logs`, `/water/today`, `/meals`, `/day`, `/pet/state`, `/routines/weekly-plan`,
`/notifications/preferences`, `/foods/popular`, `/trends`, `/weight`, `/measurements`,
`/analytics/insights` and `/workouts/sessions` are each requested twice.

Why it matters: every one of those calls is a Supabase Auth round trip plus at least one
database query, so each app open costs double against the Supabase log-ingestion budget you
already had to audit in October. It also plays the sign-in celebration path and
`syncGoogleProfileIfNeeded` on a plain reload.

Fix: treat any event for the already-delivered user id as a no-op, not only `SIGNED_IN`.

### B2 — Android back button is not handled (read)

There is no `popstate`, `pushState` or `hashchange` anywhere in `frontend/js/`. In an installed
PWA, and later in the Play Store build, the system back gesture leaves the app instead of
closing the open sheet. Users read this as "the app closed on me". It must be fixed before a
store release.

### B3 — Water card overflows at 320 px (measured)

At 320 px wide in Romanian, `#water-manage-btn` ("Personalizat") ends at x = 357 while the card
ends at x = 302. The button is cut off and partly off-screen. This affects small phones and
anyone using a larger system font.

### B4 — Stale "server is starting" message (measured + read)

When the API is unreachable for any reason, the app shows "Serverul pornește — prima încărcare
poate dura până la un minut". That copy and the 50-second `warmBackend()` retry loop in
`api.js` were written for a scale-to-zero host. On the always-on VPS, an unreachable API is an
outage or a network problem, and the message tells the user to wait for something that will
not happen.

### B5 — Tutorial copy describes a UI that no longer exists (read)

`tutorial.savedBody` says "Meals and Products get their own tabs". `app.js` documents that the
three-tab strip was replaced by additive Pantry filter chips. Several comments in `api.js`
also describe removed machinery (Render cold starts, `_MISTRAL_LOOKUP_PRIORITY`, the "Task B
chain").

### B6 — Small tap targets (measured)

Below the 44 px guideline: info buttons 26×26, "Următoarea" on the Discover pick 103×25,
Sunday check-in dismiss 58×30, Train header buttons 31 px tall, Discover pill tabs 32 px tall,
water buttons 38 px tall.

---

## 4. Findings by area

### 4.1 Frontend architecture (read)

- `app.js` is 7,904 lines with 149 top-level functions and one mutable exported `state`
  object. Every mutation calls a global `render()`. It works, but any change needs the whole
  file in your head.
- No types. The frontend/backend contract lives in comments. Fields such as `X-AI-Error`,
  `temp_calorie_override` and the `ScanResult` shape are kept in sync by hand.
- 82 `innerHTML` writes, backed by 139 `escapeHtml` uses. No unescaped case was found in the
  parts read, but nothing enforces it.
- i18n is two hand-synced dictionaries; a missing key falls back to English silently.
- The strongest parts are already modular and are the easiest to port: `js/workouts/` (20
  files, ~4,100 lines), the pure math modules (`nutritionMath`, `momentumMath`, `cardioMath`,
  `portionPresets`) and `db.js`.

### 4.2 Performance (measured + read)

- **P1.** 86 kB gz of HTML and 54 kB gz of CSS are render-blocking and mostly describe screens
  the user has not opened. Component-level code splitting fixes this as a side effect of the
  React migration; it is not worth hand-splitting the HTML before then.
- **P2.** 67 `will-change` elements and 11 idle animations cost memory and battery on low-end
  phones. Needs measuring on a real device before changing anything.
  *Update 2026-11-15:* the measurable part is fixed. Ollie's 3D model was decoded at boot for
  a closed sheet — one 1.6 s main-thread block on every start (headless measurement). It now
  decodes on the first open of the coach; the bytes are still prefetched at idle. Boot has no
  long task left. The `will-change` / idle-animation question still needs a real device.
- **P3.** `CORSMiddleware` has no `max_age`, so the default of 600 s applies and every
  distinct URL is preflighted again after ten minutes. Setting 7200 (Chrome's cap) removes most
  preflights for a returning user.
- **P4.** `backend/auth.py` verifies every request by calling Supabase Auth over the network
  (`auth.get_user(token)`). That is one extra round trip on all 75 routes. Supabase's signing
  keys allow local verification against a cached JWKS (researched). Needs a check that this
  project has asymmetric keys enabled.
- **P5.** Boot needs 18 endpoints. A single `GET /bootstrap` returning targets, today's logs,
  water, day state, pet and weekly plan would turn the critical path into one request.

### 4.3 Backend (read + measured)

- Solid: explicit security headers, body-size limit, per-user rate limits, AI quota with
  refund caps, an account-wide spend ceiling, tolerant background sweeps, and the test suite.
- `--workers 1` with in-memory quota, rate limit and scheduler state is correct at this scale.
  It becomes the scaling limit at roughly the point where one process cannot hold the AI
  latency fan-out. That is far away; do not add Redis now.
- No linter or type checker. `ruff check` (lint only, no reformat) is a cheap first step.
- No persistent logs: deploys recreate the container and Sentry is off (your decision of
  2026-11-08, not re-argued here). The practical gap is that the **frontend has no error
  visibility at all**. Section 14 lists a small self-hosted option.
- The API is served from `https://162.55.170.103.nip.io`. nip.io is a third-party wildcard DNS
  service. If it has an outage or changes policy, the app is down and the TLS certificate
  cannot renew. A custom domain removes this and is also needed for the Play Store.

### 4.4 Database (read)

- **D1.** `daily_logs` and `water_logs` are purged at 7 days; `daily_calorie_summary` keeps
  90 days of totals. Consequences seen live: the streak cannot exceed 7, the profile shows
  "113 days here · 2 days logged", and the Progress tab tells the user that older logs are
  cleared "to save storage". Storage estimate: a log row with ingredients and its four index
  entries is about 1.6 kB, so 4 logs a day for a year is about 2.3 MB per active user. The
  500 MB free tier holds on the order of 150–200 active-user-years.
- **D2.** One `schema.sql` plus hand-pasted `ALTER` statements, with no record of what has been
  applied to production. `db_tolerance.py` exists largely to survive that gap.
- **D3.** Backups: the Supabase free plan's backup coverage should be verified; assume there is
  none you can restore from until you have checked. One scheduled `pg_dump` closes it.
- 20 tables, all with RLS enabled, all user-scoped with cascade deletes. Good.

### 4.5 Security (read)

| # | Finding | Severity | Fix |
|---|---|---|---|
| S1 | API on a nip.io hostname | Medium (availability) | Custom domain |
| S2 | CSP `connect-src` allows any `https:` | Low | Pin to API + Supabase once the domain exists |
| S3 | Signup has no CAPTCHA (`TURNSTILE_SITE_KEY` empty); each new account gets 8 scans + 8 describes a day | Medium (cost abuse) | Enable Turnstile; lower caps for accounts younger than 24 h. The global ceiling is the current backstop |
| S4 | Service-role client everywhere; isolation depends on a hand-written `.eq("user_id", …)` in every query | Medium (one mistake leaks data) | Add a test that walks `routers/` and fails on a table call with no user filter |
| S5 | Rate-limit key is the raw bearer token, so a token refresh starts a fresh bucket | Low | Key on the user id once tokens are verified locally |
| S6 | No dependency scanning in CI | Low | Dependabot + `pip-audit` + `npm audit` |

Nothing found that exposes one user's data to another or leaks a secret. `SUPABASE_ANON_KEY`
and the VAPID public key in the frontend are public by design.

### 4.6 Tests and CI (measured)

- Backend: strong and fast. Keep the rule that eval floors only ever go up.
- Frontend: nothing. The two browser rigs that verified the Workouts rebuild were deleted
  after it shipped. This is the single biggest risk to a migration, so Phase 1 starts by
  putting a permanent safety net back.
- A long-lived branch gets no deploys, because both workflows trigger on `main` only. Phase 1
  adds preview builds so the branch can be tested on a phone.

### 4.7 Copy and tone (read + measured)

- The voice is warm and consistent, and the Romanian reads naturally. Keep it.
- Tutorial bodies are long. `ringBody`, `momentumBody` and `aiCoachBody` each explain three or
  four things in one bubble over a dimmed screen.
- The empty journal says "Încă nimic aici — tot ce înregistrezi azi apare aici" and offers no
  action. It is the most valuable empty state in the app.
- Naming drifts between "Saved", "Favorites", "Pantry", "Cămara ta" and "My Foods". Pick one
  noun per language.
- Backend error text is English-only by design. Adding a machine-readable `code` next to
  `detail` would let the frontend localise the common ones without translating the backend.

---

## 5. AI pipeline

### 5.1 What must not break

The pipeline is the product's core and has a long incident history. These are the invariants,
each already guarded by a test. **No prompt, model, thinking-level or token-budget change
ships during the frontend migration**; AI work happens only in Phase 5, one variable at a
time.

- [ ] `except ModelResponseUnusableError` stays ahead of `except InvalidFoodInputError` on the
      three paid routes (the refund path) — `tests/test_scan_failure_refunds.py`
- [ ] Deadline chain: Gemini call 41 s → primary 42 s → extraction 43 s → stage total 44 s →
      client abort 65 s — `tests/test_pipeline_deadlines.py`, `test_ai_503_causes.py`
- [ ] Thinking headroom and the 2600 / 4200 answer-token ladder — `tests/test_recall_budget.py`
- [ ] `ProviderCapacityError` never falls through to a fallback provider
- [ ] Free-tier features never reach the paid key
- [ ] `invalid_input` stays reachable: the `anyOf` schema and every prompt's SECURITY block
- [ ] `google-genai` stays below 3.0.0 until the four `httpx` catch sites are ported
- [ ] Ingredients are clamped before the response model serialises
- [ ] Refunds stay capped at 5 per feature per user per day
- [ ] `--workers 1`
- [ ] Any change in Phase 5 is measured with `RUN_GOLDEN_EVAL=1` before and after, n ≥ 3 runs

### 5.2 Prompt review (read)

`VISION_EXTRACTION_PROMPT` and `MACRO_ESTIMATION_BLOCK` are well built: untrusted-data
framing, an evidence rule against invented oil, volume-based portion anchors, a visible
per-100 g → scale → Atwater scratchpad, and named defaults for ambiguous foods. I would not
rewrite them. Observations:

- The prompts pay for reasoning twice: hidden thinking at `medium`, then the mandatory visible
  `_scratchpad`. That is the largest cost lever (5.4, A3).
- Static prompt sizes: vision ~2,900 tokens, text extraction ~3,200, text-only macro ~1,850,
  coach chat ~1,150 (estimate at 4 characters per token).
- `SEARCH_NAME` still carries four detailed rules although it no longer queries a database; it
  now only matches the user's saved foods. It may be trimmable, but only behind the eval.

### 5.3 Cost model (estimate)

Assumptions: `gemini-3.8-flash` at $0.75 input / $3.75 output per million tokens until
2026-12-31, then $1.50 / $7.50 (researched, matches your own notes). Token counts are the
ranges you measured on 2026-09-17 and 2026-11-08. A typical call is a 3-item meal with about
4,000 input and 1,700 output tokens; a heavy call is an 8-item meal with about 4,500 output
tokens. Thinking tokens bill as output.

| | Until 2026-12-31 | From 2027-01-01 |
|---|---|---|
| Typical scan or describe | ~$0.009 | ~$0.019 |
| Heavy scan | ~$0.020 | ~$0.040 |
| One active user, 3 AI logs a day, 25 days | ~$0.70 / month | ~$1.40 / month |
| 100 such users | ~$70 / month | ~$140 / month |
| 1,000 such users | ~$700 / month | ~$1,400 / month |

Output tokens are roughly two thirds of each call. The image is only about a tenth.

**The spend ceiling is stale.** `gemini_model_rpd = 2000` was set from a measured average of
about $0.004 per call to mean roughly $240 a month. With one-shot pricing a call costs about
$0.009, so 2,000 a day now permits about $560 a month, and about $1,130 from January. To keep
the original $240 intent at January prices the ceiling would be near 420 calls a day. Treat
these as estimates until A1 produces real figures.

### 5.4 Optimisation experiments

Each is an experiment with a pass rule, not a planned change. Ordered by expected saving.

- [x] **A1 — Cost telemetry first.** Record prompt, thinking, answer and cached token counts
      per call into a daily aggregate (one row per day per feature). Without it every figure
      above stays an estimate, and there is no production log history to mine instead.
- [x] **A2 — Reset the ceiling** from A1's real cost and the January prices. *Done 2026-12-22:*
      400 calls a day (was 2,000), which holds the intended ~$240 a month at the 2027 price
      of $0.020 a call; composites 60 (was 300; none in 19 days, see A9). *Needs you:* a
      Google Cloud billing budget with alerts; the in-memory counter resets on restart.
- [ ] **A3 — Thinking level `low` vs `medium` on Stage 1**, keeping the scratchpad. Hypothesis:
      30–50% fewer output tokens, because the visible scratchpad already does the reasoning.
      Pass rule on the 20 Romanian descriptions plus the golden eval: median kcal error no more
      than 1 point worse, no additional "badly wrong" case, no new truncations.
- [ ] **A4 — Route by complexity.** A description with explicit weights and one or two items
      ("200g piept de pui") does not need the budget of an 8-item plate.
- [ ] **A5 — Make the free paths the easy paths.** "Log again", saved meals, barcode and custom
      foods cost nothing. Track AI calls per logged meal as a product metric; the UX work in
      section 9 should push it down.
- [ ] **A6 — `media_resolution`.** Gemini 3 bills 1,120 tokens per image at the default and 560
      at medium (researched), which matches the flat ~1,100 you measured. Halving it saves about
      4% of a call. Low priority; test with `scripts/eval_vision_resolution.py` with repeats.
- [ ] **A7 — Implicit caching.** One source reports a 4,096-token minimum for implicit caching
      on current models. The static prefix here is about 2,900–3,200 tokens, so there are
      probably no cache hits today. Log `cached_content_token_count` in A1 to confirm. Do not
      pad prompts to reach the threshold while traffic is too sparse to hit the cache.
- [ ] **A8 — Decide the Mistral vision fallback.** Your own measurement is 6 of 6 wrong at a
      median 3.2× overcount. My recommendation is to remove it for vision and let the timeout
      return the refunded 503. It is your call (section 14).
- [ ] **A9 — Check whether the `gemini_composite` pool still receives calls** now that Stage 1
      prices composites itself. If not, delete the dead configuration.

---

## 6. Technology decisions

| Option | Decision | Why |
|---|---|---|
| React 19 + TypeScript | **Adopt, incrementally** | Typed contract, components, tests, and it is what you now know. Costs roughly 55–60 kB gz of runtime, offset by splitting the 86 kB HTML and 54 kB CSS per screen |
| Big-bang rewrite | **Reject** | 38.7k untested lines encode months of fixes. Rewrites lose them |
| Vite | **Keep** | Already in place; React and TS are plugins, and `allowJs` lets old and new modules coexist |
| Generated API client (`openapi-typescript` + `openapi-fetch`) | **Adopt first** | FastAPI already produces the schema. This makes the contract compile-checked before any UI moves |
| TanStack Query v5 | **Adopt** | Replaces the hand-rolled `state` fetch/refresh code, dedupes requests (B1's whole class), refetches on focus. With the persist plugin and an IndexedDB persister it replaces the dashboard snapshot; paused mutations replace the write queue (researched) |
| Zustand | **Adopt only if needed** | For sheet stack and other UI-only state. Start with React state |
| TanStack Router, hash history | **Adopt** | Typed routes, deep links from notifications, and it gives the back button real history (B2). Hash history because GitHub Pages has no SPA fallback |
| Radix primitives + `vaul` for sheets | **Adopt** | Focus trap, escape, scroll lock and drag-to-dismiss for 36 hand-built sheets |
| Motion (`LazyMotion` + `m`) | **Adopt, sparingly** | Sheet gestures and layout animation. Keep CSS for everything decorative |
| Existing CSS tokens → CSS Modules | **Keep and co-locate** | The token system and the authored light theme are an asset |
| Tailwind | **Reject for now** | Would mean rewriting 18,000 lines of working CSS for no user benefit |
| Own i18n with typed keys | **Keep** | Two languages. Typed keys turn the silent English fallback into a compile error |
| Vitest + Testing Library + Playwright | **Adopt** | Unit tests for the math, a small permanent mobile smoke suite |
| Biome | **Adopt** | One tool for lint and format |
| Preact | Reject | Smaller, but compat friction and not what you want on a CV |
| Svelte / Solid | Reject | Good, but a second new stack |
| Next.js | Reject | An auth-gated app on static hosting has no use for SSR |
| React Native / Expo | Reject | A second rewrite. A TWA reaches the Play Store with this code |
| Capacitor | Later, only if needed | Only if you want Health Connect or native camera control |
| WebSockets / Supabase Realtime | **Reject** | Every row belongs to one user. Refetch-on-focus plus a `BroadcastChannel` covers two tabs or two devices without a persistent connection |
| Local-first sync engine (RxDB, PowerSync, Electric) | Reject | Right tool for collaborative data; oversized here |
| Redis | Later | Only when a second worker is needed |

---

## 7. Target architecture

```
frontend/
  src/
    api/            generated types + typed client + query hooks      (single source of contract)
    features/       dashboard/ scan/ pantry/ train/ progress/ discover/ coach/ settings/ onboarding/
    components/     Sheet, Button, Ring, MacroBar, Chip, Toast …      (design-system primitives)
    lib/            nutritionMath, momentumMath, cardioMath, i18n, db (pure, unit-tested)
    styles/         tokens.css (today's :root blocks) + per-component modules
    legacy/         today's js/ modules, deleted one by one as screens move
  public/           sw.js, manifest, icons, assets (unchanged rules)
backend/            unchanged structure; adds /bootstrap, local JWT verification, ruff
supabase/migrations numbered SQL files replacing ad-hoc ALTERs
```

**The bridge.** React and the legacy modules share one `QueryClient`. A small adapter writes
query results into the legacy `state` object and calls the legacy `render()`, so an unmigrated
screen keeps working while its neighbours move. When the last legacy consumer of a slice is
gone, the adapter for that slice is deleted.

---

## 8. Implementation plan

Sizes are relative: S is under a day, M is a few days, L is a week or more of focused work.
Phases 4 and 5 are independent of the frontend and can run in parallel from Phase 1 onward.

### Phase 0 — Stabilise (S each, no framework)

Recommended to ship to `main` as small separate changes rather than wait for the branch
(decision in section 14).

Status 2026-11-15: all nine are implemented and committed on `feature/massive-react-upgrade`,
not deployed. A code review of the branch found five more issues (back on the Pantry,
multi-step back in real Chrome, reload-time sign-in work, telemetry double-counting, the
CI test glob), all fixed and re-verified. A box is ticked only where its "Done when" was fully verified; the
others say what is still owed. Verified in the desktop app's Chromium pane and in real Chrome
(both against a local backend with background jobs off, real data, read-only), backend suite
1,362 passed, frontend `npm test` 5 passed, production build clean.

- [ ] **0.1** Fix the double boot (B1).
      Done when: one reload produces exactly one request per endpoint in the network panel,
      sign-in, sign-out, switching accounts, password recovery and returning from the
      background all still behave, and an open sheet survives an app switch.
      *Done:* `auth.js` treats `INITIAL_SESSION` for the already-delivered user like a repeat
      `SIGNED_IN`. Reload: 19 requests, none duplicated (was 28 with 14 doubled), in both
      browsers. Live again on 2026-12-22, signed in with
      Google: one request per endpoint, no errors, 125 fps on every tab. Switching accounts,
      recovery and coming back from the background are covered in `e2e/auth.spec.ts`. Found
      there: "Log out" ended the account's sessions on every device; now only this one.
      *Owed:* sign-out → sign-in once on the live site, after that fix is published.
- [x] **0.2** Back-button handling (B2): push a history entry when a sheet or full-screen view
      opens, close the top one on `popstate`.
      Done when: on Android, back closes sheet → closes sheet → leaves the tab → exits, and a
      reload with a sheet open does not trap the user.
      *Done:* new `js/backButton.js`: one history entry per open layer (each surface, plus
      one for being off the dashboard, the Pantry included), pushed inside the tap that
      opens it and stored as a depth in `history.state`; a back press only consumes one and
      closes through the surface's own close control so teardown runs. Verified in real
      Chrome with the real browser Back: diary → Train → dashboard, Settings → Calculator →
      Settings → closed, Pantry → dashboard, closing by UI drops the entry, reload with a
      sheet open, one request per endpoint after all of it. Also fixed four sheets missing
      from `SHEET_IDS`. *Why per layer:* a first version re-added a single guard entry after
      each back; that push has no user gesture, so Chrome's history-manipulation
      intervention skipped the app and the second back closed it. Confirmed on a real
      Android phone after the 2026-12-02 deploy.
- [x] **0.3** Fix the 320 px water card (B3) and raise the tap targets in B6 to 44 px.
      Done when: section 13's overflow script reports nothing at 320, 360, 375 and 412 px in
      both languages.
      *Done:* water buttons wrap instead of overflowing (both 44 px tall); card info, Discover
      "Next", Sunday dismiss and section action buttons get a 44 px hit area via `::after`
      without changing their look; verified by probing taps at the edge of each. No overflow
      at 320, 360, 375 and 412 px in English and Romanian on every tab, now a permanent
      smoke test. Discover pill tabs stay at 32 px on purpose (see the CSS comment).
- [x] **0.4** Replace the "server is starting" copy and the 50 s loop with an honest offline or
      unreachable state and a retry button (B4).
      *Done:* "Still connecting to the server…", a 12 s reachability wait instead of 50 s, and
      the load-failure toast now carries a Try again action. Verified in a browser with the
      server unreachable: no "waking up" copy, the retry appears, and tapping it once the
      server is back loads the dashboard. Now a permanent smoke test.
- [x] **0.5** `CORSMiddleware(max_age=7200)` (P3).
      Done when: a second visit inside two hours shows no preflights.
      *Done:* with `tests/test_cors_preflight.py` (also pins that the allowed headers and
      origins did not widen). Verified live after the 2026-12-02 deploy: a preflight from
      the GitHub Pages origin answers `access-control-max-age: 7200`.
- [x] **0.6** Correct the stale tutorial copy and the stale comments in `api.js` (B5).
- [x] **0.7** Add a primary action to the empty journal ("Scan my first meal" / "Describe it").
      "Scan your meal" + "or describe it in words", hidden on an ended day; checked in light
      and dark, English and Romanian, and that each opens the scan sheet in its mode.
- [x] **0.8** A unit test that fails when the en and ro dictionaries differ in key set.
      `frontend/tests/i18n.test.mjs` (Node's built-in runner, `npm test`, runs in the deploy
      workflow before the build). Goes further than key parity: placeholders match, and every
      key the JS and HTML ask for exists. It found a live bug on its first run: opening the
      Meal Suggester replaced the whole `nutrients` namespace, so the scan review showed
      `nutrients.facts` raw afterwards. Fixed in `registerDictionary()` (merge, not replace).
- [x] **0.9** A1 cost telemetry (section 5.4). It has a deadline: 2027-01-01.
      *Done:* `services/ai_cost_service.py` records Gemini token usage per day × feature ×
      stage × model from the one call helper every paid call goes through, flushed in one
      RPC every 30 min and on shutdown, idempotent per batch id so a lost response cannot
      double-count; `tests/test_ai_cost_service.py` (mutation-checked). SQL validated on a
      throwaway Postgres 18: applies twice, resends are ignored, anon/authenticated denied.
      Migration applied and deployed 2026-12-02. Read on
      2026-12-22: 54 calls in 19 days, $0.54, $0.0100 a call, busiest day 9 calls; A2 done.

### Phase 1 — Safety net and toolchain (M)

Status 2026-11-15: everything but 1.7 is committed on the branch. A stress run of the smoke
suite (every test 3x in parallel) exposed two real problems, both fixed: the 3D model decode
above, and a retry toast that disappeared after 6 s. Stable since: 153 of 153 stressed runs. Gate today: backend 1,370
tests + ruff + pip-audit; frontend 116 unit tests + typecheck + Biome + bundle budget + 17
browser smoke tests, all green and wired into CI and the deploy.

- [x] **1.1** TypeScript in the existing Vite project: `tsconfig` with `allowJs`, `checkJs` off,
      `strict` on for new files. No file renamed yet.
      TypeScript **5.9.3**, not 7.x: openapi-typescript needs the compiler API the native 7.x
      port does not provide.
- [x] **1.2** Biome for lint and format on new and touched files only.
      Lint ran clean enough to cover **all** of `js/` and `tests/` (formatter off). Clearing it
      found dead state from the Cook Mode redesign and a tutorial line still promising recipe
      goal filters that no longer exist (fixed), plus two `?.` suggestions that would have
      changed a value (kept, annotated).
- [x] **1.3** Vitest. Port and test the pure modules first: `nutritionMath`, `momentumMath`,
      `cardioMath`, `portionPresets`, `coach` status logic, `celebrations` judgement.
      Done when: each has tests written against today's behaviour before the file is converted.
      *Done:* nutritionMath, momentumMath, streakFreeze, coach, and cardioMath + the target
      calculator through a backend-generated parity fixture checked from both sides (a
      constant changed on one side fails a build), plus portionPresets (both languages,
      diacritics) and the workout celebrations judgement. 116 unit tests, mutation-checked.
- [x] **1.4** Generate `openapi.json` from the FastAPI app in CI and types from it. Replace the
      hand-written `api` object with the typed client behind the same method names.
      Done when: renaming a field in a Pydantic model fails the frontend type check.
      Verified exactly that, end to end. The typed client (`src/api/client.ts`) reproduces
      `api.js` and is tested branch by branch; the legacy `api.js` stays in use until each
      screen moves over in Phase 3, so its methods are not replaced yet.
- [x] **1.5** Playwright smoke suite at a mobile viewport against a mocked API: sign in, see
      the dashboard, log a manual entry, add water, open each tab, open and close each sheet,
      back button. Service workers blocked in the test browser (your own earlier lesson).
      17 tests on the production build; covers the sheets on the main flows, not all 36.
      Proven to catch the double boot and a disabled back handler.
- [x] **1.6** CI for the frontend: typecheck, unit tests, build, bundle-size budget, smoke
      suite, on every pull request. Also runs in the deploy, before the upload.
- [ ] **1.7** Preview deploys for the branch (Cloudflare Pages or Netlify, free) and add that
      origin to `ALLOWED_ORIGINS`, so the branch can be opened on a real phone.
      *Needs you:* an account on one of the two, and a decision on adding a preview origin to
      production CORS.
- [x] **1.8** Backend: `ruff check` in CI, Dependabot, `pip-audit`, `npm audit`.
      Dependabot waits 7 days before proposing any new release.
- [x] **1.9** The user-scoping test from S4.
      Static check over every query in routers/ and services/. Found five queries that were
      safe only because their caller had checked ownership first; all now filter on the user
      themselves, and the data loads identically before and after.

**UX note found while testing (for Phase 6, not a bug):** in the manual entry form, typing
protein/carbs/fats recalculates calories by design. Someone copying a label who types the
calories first and the macros after loses the label's calorie figure without any signal.
Options: recalculate only while calories is untouched, or show the derived value as a hint.

### Phase 2 — React foundation (M)

- [x] **2.1** React 19 root mounted next to the legacy app. `QueryClient` with the persist
      plugin on IndexedDB. The bridge adapter from section 7.
      *Done 2026-12-02.* React 19.3.1 + TanStack Query 5.108.4. The cache is query-core
      (`src/data/`), shared by the legacy code and by React islands (`src/react/island.tsx`,
      lazy, so React costs nothing until an island mounts). `loadAll()` fetches through it,
      `render()` publishes `state` into it, and island writes come back through the bridge.
      The offline cold start now renders each account's own persisted cache; it replaced a
      device-wide snapshot that showed a second account signing in offline the previous
      account's dashboard. Same class of bug fixed in the offline write queue: unsynced
      writes were replayed into whichever account signed in next; they are now stamped with
      their account. The PDF export (1,600 lines nobody needs at boot) moved to a lazy chunk,
      which paid for the query layer: first-load JS 93.6 → 95.2 kB gz.
      Verified: 144 unit tests, 19 browser tests (offline start, sign-out deletes the cache;
      both mutation-checked), and live on a real account (one request per boot endpoint, PDF
      export, offline start with the backend stopped).
- [x] **2.2** Design-system primitives rebuilt once on the existing tokens: Sheet, Button,
      Chip, Card, Ring, MacroBar, Toast, SegmentedControl. Light, dark and AMOLED checked by
      computed-style diff against the current build.
      Status: done (`frontend/src/components/`). The primitives render the legacy markup and
      classes, so they are styled by the same CSS. `e2e/parity.spec.ts` compares each one,
      node by node, with the real element cloned out of the built `index.html`, in all three
      themes. One accepted difference: the ring's pace marker, which moves in 3.8. The React
      Sheet joins the legacy sheet system (`registerSheet`, `watchLayer`) rather than running
      its own, so drag-to-dismiss, system back and sign-out close it too. It adds what the
      static sheets lack: dialog role, Escape, a focus trap, focus returned to the opener.
      Chip and SegmentedControl gained aria-pressed / tab roles and arrow keys. Toast is a
      typed call into the single legacy toast, not a second toast system. Fixed in passing:
      `closeAllSheets` threw on a sheet missing from the DOM and left every later sheet open.
      The e2e harness pages build only in `--mode e2e` (`dist-e2e/`), never into `dist/`.
      Verified: 160 unit tests, 26 browser tests (parity in three themes, sheet back/drag/
      Escape/focus; both mutation-checked).
- [x] **2.3** Router with hash history. Notification deep links (`?view=`) keep working.
      Status: done (`frontend/src/router/routes.ts`). Each screen has a URL (`#/progress`,
      `#/pantry`, `#/discover`, `#/train`; home has none), so a reload or a shared link lands
      on it. `?view=` accepts the recap sheet and every screen, from a cold launch and from
      the service worker's in-place message. Deliberate deviation from the TanStack Router
      row in section 6: a router library owns the history stack, and backButton.js already
      does, by a design that keeps the Android back gesture inside the app. So the URL is
      kept in sync by replacing the current entry, never pushing; the typed route table is
      what TanStack Router takes over when the shell moves (3.8). Supabase's auth-redirect
      hashes (`#access_token=…`) are never touched. Also fixed: backButton.js now never
      pushes before the page has had a user gesture (a restored screen or a sheet opened at
      boot used to, which lets Chrome skip the app on the next back); the first tap settles
      it. Known gap, documented: a hash typed into an already-open page is not followed.
      Verified: 167 unit tests, 32 browser tests (address bar, reload, direct link, `?view=`,
      in-place notification, no errors opening each screen cold; gate and URL sync both
      mutation-checked), and live on a real account (reload on Progress, back, recap link).
- [x] **2.4** Typed `t()` with the lazy dictionary chunks preserved.
      Status: done (`frontend/src/i18n/`). `scripts/i18n-types.mjs` generates every key, the
      dictionary it lives in and its `{{placeholders}}` from the same dictionaries the legacy
      app uses (`npm run i18n:types`; `npm run check` fails when the file is stale). In
      TypeScript a misspelled key, a missing or an extra placeholder is a compile error, and
      so is using a lazy-chunk key through the core `t()` — the "raw key until the chunk
      loads" bug the muscle map hit. Chunk keys go through `useChunkT()` / `chunkT()`, which
      load the chunk first; the chunks stay separate files, loaded on demand. `useT()` and
      `useLanguage()` re-render an island when the language changes (`onLanguageChange` now
      returns an unsubscribe). The runtime checks in `tests/i18n.test.mjs` still cover the
      legacy JavaScript. Verified: 172 unit tests, 32 browser tests; weakening the types and
      editing a dictionary without regenerating were both caught.
- [x] **2.5** `GET /bootstrap` on the backend and one `useBootstrap` query replacing the
      six-request batch (P5).
      Done when: cold open shows one data request on the critical path and the offline
      cold-start still renders the last snapshot.
      Status: done (`backend/routers/bootstrap.py`). Boot was seven requests (the six plus
      `/routines/weekly-plan`); it is now one. The route composes the existing handlers, so
      every slice is exactly what its own route returns (tested against a filtering fake
      database, and compared live on a real account: all seven identical). Slices fail
      independently: a slice that raises, or that its model rejects, is null and named in
      `failed`, never a 500 for the rest. The frontend keeps the per-slice query cache and
      `allSettled` handling; a backend without the route (404, the two deploy separately)
      falls back to one request per slice. Measured honestly: on localhost the two take the
      same time (469 vs 459 ms); the gain is on high-latency phone networks, and in Supabase
      Auth calls, since every request verifies its token there: 7 per boot became 1.
      Verified: 1376 backend tests, 172 unit tests, 34 browser tests (one boot request, the
      404 fallback — mutation-checked — and the offline cold start).
- [x] **2.6** First island: **the new onboarding** (section 10). It is new code with nothing to
      port, and it is the biggest retention lever. Split in two commits.
  - [x] **2.6a** Steps 1-3 and the payoff, plus the dashboard's First steps card
        (`src/onboarding/`). The calorie ring is on screen from the first step, cold, with
        Ollie perched on it; each of the six answers heats one segment, and the payoff turns
        them into the day's three macro arcs. Goal, then sex/age/height/weight (or a calorie
        target the user already knows), then activity; Mifflin-St Jeor through the existing
        `calculateTargets`. Saved as one PUT /targets (plus a weigh-in and a water target from
        bodyweight); a failed save keeps the numbers on screen with a retry. Resumes from a
        per-account draft after a reload. Who sees it: `profiles.onboarding_completed_at`
        (new column, `POST /targets/onboarding-complete`, idempotent, `stored: false` before
        `sql/onboarding_migration.sql` is applied); without it, any account that has logged
        food counts as onboarded, plus a per-device record. The old tour no longer starts by
        itself. Verified: 1380 backend tests, 13 new unit tests, 12 new browser tests
        (full flow, failed save, resume, keyboard, typed target, skip, 320 px, Romanian,
        light and AMOLED, First steps), 47 browser tests in all.
  - [x] **2.6b** Step 4 (first real AI log), step 6 (notifications), per-tab tips; delete
        `tutorial.js` and rename the Settings entry to "Show tips again". The payoff now
        saves the targets (and marks the server done) and the flow continues. The first log
        steps aside for the app's own scan sheet, so it gets the review form, portion chips
        and the daily quota like any other, and comes back when the sheet closes; six common
        foods (USDA-priced, Atwater-checked) log through the normal optimistic path and are
        all that is offered offline. The ring answers the log: the macros step back and an
        ember arc counts down to the kcal left. The reminder step shows the notification as
        it will arrive, takes a time, and turns on one fixed daily reminder
        (`notifications.js::turnOnDailyReminder`; denied/failed say what to do and still
        let the user finish; left out when the browser has no Web Push). "Later" on both,
        no Back after the save; a draft parked after the payoff resumes on the next open
        on that device. Progress, Discover and Train each show one tip the first time they
        are opened (`tabTips.ts`, plain DOM, only for accounts the first run switched on);
        Settings → "Show tips again" resets them. `tutorial.js` and its strings are gone.
        `vite.config.js` now pins the core dictionary to its own chunk: deleting the tour
        had folded it into `main.js` (+36 kB gz). Verified: 1380 backend tests, 191 unit
        tests (6 new), 56 browser tests (10 new: quick log, describe through the scan
        sheet, cancel from the sheet, offline, resume after the payoff, blocked
        notifications, no push support, no tour, tab tips once + reset, none for old
        accounts), screenshots in dark, light, AMOLED, Romanian and at 320 px.
  - [x] **2.6c** Existing accounts and the First steps hide, after the first deploy.
        *Hide* folds the card away (rows, padding and margin together, about half a second;
        instant under reduced motion) and the toast offers *Undo*, which brings it back with
        its progress (`unhideFirstSteps`). *What's new*: an account onboarded before
        `WHATS_NEW_CUTOFF` (the migration stamped existing accounts with their sign-up time)
        is never walked through the onboarding; it gets one dashboard card instead.
        "Recalculate my targets" opens the onboarding's flow from the goal with the profile
        filled in and ends on a side-by-side of the current and new numbers; nothing is
        saved unless the user picks "Use the new numbers", the water target is sent back
        unchanged, a weigh-in is logged only if the weight differs from the last one, and
        the account is not marked again. "Show me around" switches the tab tips on. The card
        goes once both are done or after "No thanks", and never shows on a device that ran
        the new onboarding. Verified: 7 new unit tests, 7 new browser tests (fold + undo,
        keep mine sends nothing, use new numbers, tips + no thanks, never for a new account,
        Romanian, light and AMOLED), screenshots reviewed.

### Phase 3 — Screen migration (L, one screen per step)

Order is lowest risk first. For every screen: write the parity checklist from the live app,
port, run the smoke suite and section 13, then delete the legacy module in the same change.

- [ ] **3.1** Settings, legal, account danger zone, notifications preferences. Split in three,
      lowest risk first, each its own change:
  - [x] **3.1a** The legal sheet and the Reset progress / Delete account confirmations →
        `src/settings/AccountSheets.tsx` (one island, mounted on first open; a small external
        store, `sheetStore.ts`, so the legacy rows and the sign-up consent links can open it).
        Parity checklist, each row pinned by `e2e/settings.spec.ts`: legal opens over Settings
        from the three rows and from the sign-up links without ticking the consent box; title,
        "Last updated" in the app locale, the shared `legalContent.js` renderer (links and bold
        kept); every open starts at the top; Close / Back return to Settings; follows the
        language. Reset: warning, one confirm, Cancel sends nothing, `POST /account/reset
        {confirm: true}`, clears the device-only Pantry stats and photos, success toast,
        reload; a failure re-enables the button with the server's message. Delete: locked until
        the word is typed, cleared on every open, `DELETE /account {confirm: true}`, sign-out,
        reload; a failure keeps the word accepted. Two deliberate changes: the placeholder is
        the localized word (was "DELETE" in Romanian too), and the match ignores diacritics, so
        "sterge" confirms "ȘTERGE" on a keyboard without them. Legacy markup, handlers and the
        three `SHEET_IDS` entries deleted. Side effect: the legal texts left the first load,
        `main.js` 99.4 → 83.3 kB gz. Verified: 198 unit, 71 browser tests (8 new), screenshots.
  - [x] **3.1b** Notification preferences → `src/settings/NotificationSettings.tsx`, mounted into
        Settings → App when the Settings module first loads. `notifications.js` keeps every
        side effect (subscription sync, the per-sign-in device check, the dashboard toast, the
        onboarding's reminder step) and lost all its DOM code: it is now a small store
        (`subscribeNotifications` / `getNotificationsSnapshot`) with actions
        (`setNotificationPreference`, `setPushEnabled`, `reactivateThisDevice`,
        `sendTestNotification`). Same markup, ids and classes, so the CSS is unchanged.
        Parity checklist, each row in `e2e/settings.spec.ts`: push on asks, subscribes and saves
        at once; a refused prompt toasts and stays off with nothing saved; reminder rows follow
        the toggle and the mode; changes made together are one debounced PUT carrying the UI
        language; a failed save rolls everything back with a toast; push off unsubscribes this
        device and hides the options; "Saved" flashes and fades; the device notice in its three
        forms (none / other / blocked, button only where one tap can fix it); test push;
        Romanian. Deliberate changes: the switch is disabled while a change is in flight (a
        second tap used to race the first), the unsupported hint shows up front instead of
        after a failed tap, and a half-typed time is not saved. Verified: 80 browser tests
        (9 new; two deliberate breakages each caught), screenshots in dark and light.
  - [x] **3.1c** The Settings sheet itself, in parts:
    - [x] **3.1c-1** App and AI Limits → `src/settings/AppSettings.tsx` (notifications, ring
          pacing, install, tips) and `src/settings/AiLimits.tsx`, mounted onto their accordion
          panels' content elements (`#app-settings-root`, `#ai-limits-root`) so the panels'
          flex gap still spaces the cards. `js/aiUsage.js` deleted; the arithmetic is
          `aiUsageModel.ts` (6 unit tests) and the stale-while-revalidate fetch is
          `aiUsageStore.ts`. The install offer is `installPrompt.ts`, started from app.js at
          boot because the browser fires `beforeinstallprompt` once, early. Parity checklist,
          each row in `e2e/settings.spec.ts`: the pace tick hides and returns at once and the
          choice survives a reload; install appears only after the browser offers it, replays
          the native prompt, and goes away with it; AI Limits fetches on the first expand of
          each visit only, in a fixed order, with daily and monthly counts, at-capacity and
          80% warning tones, the description hints; a later visit paints the last numbers and
          refreshes them, a failed refresh keeps them, a failed first load says why in place;
          Romanian; "Show tips again" (already in `e2e/onboarding.spec.ts`). **Rule learned:**
          a lazy React chunk must never import `js/app.js`. Doing it made Rollup fold the
          shared `ui`/`db`/`nutritionMath` chunks into `main.js` (83 → 99.3 kB gz, first load
          +15 kB); the tips reset goes through a tiny registry (`tipsReset.ts`) instead.
          Verified: 204 unit, 86 browser tests (7 new), four deliberate breakages each caught
          (one only after the test was made to wait for the failed refresh), screenshots in
          dark and light.
    - [x] **3.1c-2** Preferences → `src/settings/Preferences.tsx`: language and theme
          switchers, the "EN · Dark" glance on the collapsed header (a portal into the
          still-legacy header), the time zone note. The theme moved out of app.js into
          `src/settings/theme.ts` (eager; the sign-in lamp uses it too, so the two cannot
          disagree). The segmented pill is `src/components/SegmentedToggle.tsx`: a
          ResizeObserver places the thumb, replacing the hand-placed `moveToggleThumb` calls
          for the sheet opening, rotation and language switches (the Goal pills followed in 3.1c-4). The React sections now load with `settings.js` itself and mount
          on the first open, so they are there from the sheet's first frame. Parity checklist,
          each row in `e2e/settings.spec.ts`: header glance before expanding; time zone; the
          thumb covers the active button after opening, after a theme change and after a
          language change; Light / System / AMOLED apply at once (`data-theme`, the
          theme-color meta) and survive a reload; language switch translates the section and
          the glance; the lamp and Settings share one theme. Deliberate change: the buttons
          carry `aria-pressed`. Verified: 204 unit, 89 browser tests (3 new), four deliberate
          breakages each caught, screenshots identical to the legacy sheet in dark and light.
    - [x] **3.1c-3** Your data → `src/settings/DataSettings.tsx`: the PDF export card (report
          language through the existing `SegmentedControl` primitive, range, export) and the
          PDF Archive sheet (a React `Sheet`). The archive's list and badge are
          `archiveStore.ts`; download and share (with the pointerdown prefetch that keeps the
          tap's activation for `navigator.share`) are `archiveFiles.ts`; the files stay in
          `js/pdfArchiveStore.js`. Removed from app.js/ui.js: the export handler, the archive
          list, badge and sheet, `renderPdfArchive` and its icons; the parity harness now
          compares the segmented primitive with `#manual-favorite-type`. A new
          `settingsSession.ts` counts Settings opens for what the legacy sheet reset on each
          open (the report language follows the app's again). Parity checklist, each row in
          `e2e/settings.spec.ts` (the real PDF, libraries from the CDN): the chosen range
          reaches every request, the download happens, the success toast, the button is
          disabled while working; the badge appears after an export; the archive lists the
          report with its date, range and size and the usage line; Download downloads it
          again; Delete removes it at once, Undo restores it, and past the 6 s window it is
          gone from storage; a failed export toasts the server's message and archives
          nothing; each visit starts the report language from the app's. **Bug found and
          fixed:** reopening the archive showed the previous list until storage answered, so
          an empty archive could briefly claim to be empty when it was not (and the reverse);
          the list is now marked unread until the fresh read lands. A test that waited 5.5 s
          for a 6 s undo window passed alone and failed under load; it now waits for the
          window. Verified: 204 unit, 92 browser tests (3 new, 8 runs in parallel stable),
          five deliberate breakages each caught (one only after the bug above was fixed),
          screenshots in dark and light.
    - [x] **3.1c-4** Daily targets and the calculator sheet → `src/settings/TargetsSettings.tsx`,
          mounted on `#targets-settings-root`: the form (a draft seeded from the saved targets
          on every Settings visit), auto-balance (4/4/9, remembered in
          `ironlog_target_auto_balance`), the read-only goal line, the header's "2,200 kcal"
          glance (`effective_daily_calories` first), and `#calculator-sheet` as a React `Sheet`
          whose goal pills are the shared `SegmentedToggle`. A save writes the server's answer
          into the boot cache (`bootKeys.targets`), which app.js applies and renders, so the
          chunk never imports app.js. `moveToggleThumb`, `settingsModuleRef` and the legacy
          goal-pill wiring are gone from app.js; `settings.js` lost the form, calculator and
          auto-balance code. Parity checklist, each row in `e2e/settings.spec.ts`: seeded
          values, header glance and goal; auto-balance on/off/back on, remembered, unsaved
          edits dropped on reopen; save sends the whole set and keeps the macro lock, the app
          picks it up; a failed save keeps the draft; out-of-range values; calculator preview
          appears only with weight/height/age, the goal changes the preview and the Settings
          line at once, Use fills the form without saving, the save then carries the goal and
          biometrics; starts from the saved profile and goal, Cancel changes nothing; Romanian;
          system Back (`smoke.spec.ts`). **Bug found and fixed:** `ui.js`'s global number guard
          corrected fields by writing `input.value` directly, which React's value tracker
          swallows, so a React field showed the corrected number (1, or the 20000 ceiling)
          while the form saved the one typed (0, 25000). It now uses the prototype setter and
          fires `input` after a blur correction, which fixes every React number field.
          Verified: 204 unit, 100 browser tests (8 new), eight deliberate breakages each
          caught, screenshots in dark and light.
    - [x] **3.1c-5** The whole sheet is React: `src/settings/SettingsSheet.tsx` (a `Sheet` with
          the seven accordion sections, Legal links, the danger zone, Close) and
          `ProfileCard.tsx` (cover, photo upload/remove, name/email/member-since, the three
          stats, the cover picker, the name field, log out). `js/settings.js` and the sheet's
          markup are deleted; app.js's gear opens it through `mount.tsx::openSettings()` and
          `syncProfileUi` is down to the header avatar. The sheet's state (open, visit count,
          expanded sections, AI Limits' once-per-visit fetch) is `settingsSession.ts`; opening
          collapses every section in the same update, so it is collapsed on its first frame.
          The streak comes from app.js through `streakSource.ts`, the partial-update payload
          is one shared `targetsPayload.ts`, and every save goes through the boot cache, so
          the chunk still never imports app.js. Parity checklist, each row in
          `e2e/settings.spec.ts`: identity, member since (hidden when unknown), the three stats
          including the dashboard's streak, the default cover; name saves on leaving the field,
          not when unchanged, and puts itself back on failure; photo upload, header follows,
          remove, non-image refused; a burst of cover taps sends only the last, a failure goes
          back, own-photo cover, picker closed on the next visit; seven sections in order,
          collapsed and `inert` on every visit, scrolled to the top; a labelled dialog that
          Escape closes; Romanian. **Bundle budget made honest:** deleting `settings.js`
          moved `ui`/`db`/`nutritionMath` out of shared chunks into `main.js` (82 → 97 kB gz),
          while what a visitor actually downloads went down (261.6 → 253.2 kB gz, three
          requests fewer). `check-bundle-size.mjs` now also budgets that real first load
          (index.html plus every file it loads, 274 kB). Verified: 204 unit, 109 browser
          tests (9 new), ten deliberate breakages each caught, screenshots in dark and light.
- [x] **3.2** Train: session logger, routines, cardio, calendar, muscle map (already modular).
      In parts, most self-contained first. Workout sessions stayed in
      `js/workouts/workoutState.js` until 3.2f; until then React parts re-read them on
      `notifyTrainChanged()`, fired where `renderTrain()` used to repaint. Since 3.2f they
      are in the query cache and every part reads them with `useSessions()`.
  - [x] **3.2a** The muscle map → `src/train/MuscleMap.tsx`, mounted into
        `#muscle-map-root` the first time the Train tab is shown (`src/train/mount.tsx`,
        dynamic import from `trainView.js`). The pure counting moved to
        `src/train/muscleStats.ts`, which `progress.js` and `celebrations.js` import, so
        "trained this week" still has one definition. Same markup, ids and classes, so the
        CSS is unchanged. Parity checklist, each row in `e2e/train.spec.ts`: an empty week
        shows the empty state and no figure; both sides drawn, mirrored muscles twice, tint
        relative to the busiest group, cardio not counted; the legend's six buttons carry
        name and count as text, untrained ones marked; the hint names the untrained groups,
        or says all are covered; a chip opens the detail (count, last trained, exercises
        most-trained first), another moves it, a second tap clears it; an untrained group
        says when it was last trained, or never; every group is tappable in the middle of
        its shape on the drawing, trained or not (the hit-test rules in CLAUDE.md); a
        deleted session and its undo update the map in place; Romanian. One deliberate
        change: labels now follow a language switch at once (the legacy map waited for
        the next render). `js/workouts/muscleMap.js` deleted. Verified: 209 unit
        (5 new), 117 browser tests (8 new); six deliberate breakages each caught (the
        signal, the mirroring, the tint, the selection reset, `pointer-events: all`, an arm
        drawn over the shoulder); screenshots in dark and light.
  - [x] **3.2b** The Workout Diary (month calendar and the selected day) →
        `src/train/WorkoutDiary.tsx`, mounted into `#workout-diary-root` on first open (same
        DOM position, so the session view still stacks above it). Open state and the month
        on screen live in `src/train/diaryStore.ts` (no React; `sessionView.js` reads
        `isDiaryOpen()` to decide whether closing a session releases the page); the
        selected date stays in `workoutState.state.selectedDate`, which starting a session
        reads. Month arithmetic in `src/train/calendarModel.ts` (unit-tested). Every
        `renderDayDetail()` + `updateCalendarDots()` pair became `notifyTrainChanged()`.
        Parity checklist, each row in `e2e/train.spec.ts`: opens on this month, today
        marked and selected, Monday first, a dot per trained day, the day's sessions with
        set count, page held; picking a day moves the selection without rebuilding the
        grid (the old flash fix); arrows page months, an outside day jumps to its month;
        a row opens the logger over the diary and closing it keeps the page held; delete
        removes row and dot, undo restores both, nothing sent; Start workout creates a
        session on the selected day; Close and system Back release the page; reopening
        starts on the selected day's month; Romanian. Deliberate changes: day buttons
        carry `aria-pressed`, and the diary follows a language switch while open. New rows
        no longer play the `.is-inserted` entrance. `js/workouts/calendar.js` and the
        diary markup deleted; `main.js` 95.6 → 79.8 kB gz (first load 252.3 kB).
        Verified: 212 unit (3 new), 126 browser tests (9 new); deliberate breakages
        caught (grid rebuild on select, the page lock under the logger, month jump,
        Sunday-first weekdays, the open-on-selected-month reset, the grid's sixth row);
        screenshots in dark and light.
  - [x] **3.2c** Cardio → `src/train/CardioSheet.tsx` (the sheet, on first open) and
        `src/train/CardioList.tsx` (the session's cardio, in `#wd-cardio-root` inside the
        logger). Machines and row formatting in `src/train/cardioModel.ts` (unit-tested);
        the form keeps every input as the typed string, so "6." is not rewritten under
        the cursor. The equations stay in `js/workouts/cardioMath.js`, still pinned by the
        backend parity test. `src/train/lazy.ts::withTrain` is now the one doorway from
        legacy code into the Train chunk, and `src/train/reconcile.ts::applySession` the
        one way a server answer lands (cache, persist, legacy repaint, signal). Parity
        checklist, each row in `e2e/train.spec.ts`: opens on the treadmill with defaults,
        a live estimate and its provenance; weight read once, at the latest weigh-in; the
        estimate follows typing and a half-typed number is left alone; each machine brings
        its fields and a MET band says "rough estimate"; segments added on the same
        machine, labelled, removable, the picker changes only the first; no duration, no
        save; save starts a session when none is open today, else reuses it, then closes
        with the server's figure; Cancel sends nothing and the next open is fresh; the
        logger lists readings and provenance per row, nothing for a session without
        cardio; a row reopens the sheet on it (no extra segments) and saving PATCHes and
        updates the row and the logger's total; delete with undo, and the DELETE after
        the window; Romanian. Deliberate change: an edit from the logger now also updates
        the logger's calorie total, which used to wait for the next set. The tests caught
        one bug before it shipped (editing a row before the sheet had ever been opened did
        nothing). `cardio.js`, `cardioList.js` and the sheet markup deleted; `main.js`
        79.8 → 76.5 kB gz. Verified: 216 unit (4 new), 141 browser tests (15 new); ten
        deliberate breakages each caught; screenshots in dark and light.
  - [x] **3.2d** Routines and the weekly plan → `src/train/WeekStrip.tsx` (the Train
        tab's "This week" row, mounted into `#plan-week-strip`) and
        `src/train/RoutineSheets.tsx` (one weekday, My routines, the picker, the editor).
        The plan itself moved to `src/train/weeklyPlan.ts`, a small store with no React:
        app.js loads it on every boot and it renders the dashboard's "Today is Push"
        banner, so it stays in the first-load bundle while the UI is lazy. Week math,
        weekday names and the editor's rows in `src/train/planModel.ts` (unit-tested). The
        routine editor reuses `js/workouts/exerciseSearch.js` on elements React renders,
        so there is still one exercise search until the logger moves in 3.2e. Parity
        checklist, each row in `e2e/train.spec.ts`: the banner on a planned day, with
        Start opening the logger seeded with the routine, and no banner otherwise; seven
        days Monday-first with today, the selected day, the plan's name, rest days, a dot
        for planned-not-trained and a check for trained (this week's sessions only); a day
        opens its sheet titled by weekday (capitalised) with each exercise's scheme;
        assigning through the picker (PUT, toast, strip and sheet update, routines
        refreshed behind the cached list); a failed assignment says so and keeps the picker
        open; an empty picker offers a new routine; clear and delete routine with undo,
        and the DELETE after the window, a deleted routine also clearing its days; the
        editor: focus on the name, search, Enter for a custom exercise and its muscle
        group, sets and reps, remove, trimmed name, save; editing renames it on every
        scheduled day; an unsaved edit is gone on the next open; a routine made from the
        picker is scheduled on that day; Romanian. Deliberate changes: the Today card now
        follows a plan change at once (it waited for the next Train render); saving is
        guarded against a double tap; a routine with a missing target saves the 3×10 the
        editor shows, not null; a picker dismissed without a choice can no longer make a
        later routine land on its day (the editor carries the day instead of a
        module-level variable the picker left behind). The tests found one bug that was
        already in the legacy code, fixed in the shared controller: Enter in an exercise
        search showed the muscle-group step, then the search still pending from the
        typing replaced it 400 ms later (this affected the session logger too).
        `routines.js` and the four sheets' markup deleted; `main.js` 76.5 → 74.6 kB gz.
        Verified: 221 unit (5 new), 162 browser tests (21 new); fifteen deliberate
        breakages each caught; screenshots in dark and light.
  - [x] **3.2e** The session logger → `src/train/SessionLogger.tsx`, mounted into
        `#workout-session-root` the first time a session opens (same DOM position, after
        the diary, so it still stacks above it). Which session it shows, the exercise on
        screen, the routine it was started from and the rest timer live in
        `src/train/logger.ts`, a store with no React: the dashboard banner, the Today
        card, Recent, the diary and Discover's "Log" open the logger from the first-load
        bundle, and starting a session (create, or stand one up offline and queue it)
        lives there too. The writes are `src/train/sessionActions.ts` (logging a set is
        still optimistic, with the same reconcile that keeps rapid straight sets on
        screen), the reward layer `src/train/celebrations.ts`, and the arithmetic (clocks,
        volume, the rail, "last time", the stepper) `src/train/sessionModel.ts`
        (unit-tested). The exercise search is `src/train/ExerciseSearch.tsx`, now used by
        both the logger and the routine editor, so there is still one. Parity checklist,
        each row in `e2e/train.spec.ts`: a new session opens on the search, focused, with
        an empty rail, the totals at zero, and the page held; a running session's clock
        ticks and a finished one is frozen with its volume, burn and duration; Close and
        system Back release the page; deleting the session closes it, with undo and
        nothing sent; the search waits for a pause, never sends one letter, sends the
        Romanian query translated, shows six results and says how many more, offers what
        was typed first unless it is an exact match, still offers it when the search
        fails; Enter goes to the muscle-group step, its Back restores the results without
        a request, a group (or Skip) sets the category; "last time" as placeholders and
        hint, the steppers adopt it on the first tap and step after; a set appears with
        its number, weight, reps and RPE, the rest timer and totals before the server
        answers, weight and reps stay and the RPE clears; two quick sets both stay on
        screen; a rejected set is taken back out with the reason, an offline one stays
        queued and deleting it sends nothing; deleting a saved set waits for the server;
        the rest timer's +15, −15, Skip and its end at zero; the rail switches exercises
        with fresh fields and + opens a fresh search; a routine's chips carry their scheme
        and are ticked once logged; the 1RM card (hidden for a new exercise, the best
        estimate, its trend, a PR toast and shine, no PR on a first set); Finish
        celebrates the routine and closes, a failed finish keeps the logger open;
        Discover's "Log" opens today's session on that exercise; Romanian. Deliberate
        changes: Finish is guarded against a double tap (it sent one request per tap) and
        now saves the offline copy of the finished session (it stayed "in progress" in
        that copy until the next write); the search results, the muscle-group step and
        the rail's label follow the language (the rail's "Exercises" was English-only);
        the RPE scale is labelled by its visible "RPE" heading. `sessionView.js`,
        `setEntry.js`, `restTimer.js`, `stepper.js`, `rpeScale.js`, `ghostValues.js`,
        `oneRepMaxPanel.js`, `celebrations.js`, `exerciseSearch.js` and the logger's
        markup deleted; `workoutState.js` keeps only the sessions and the selected date.
        `main.js` 74.6 → 69.5 kB gz (first load 237.4 kB). Verified: 228 unit (7 new),
        183 browser tests (21 new); 25 deliberate breakages, 24 caught and the 25th
        equivalent (the rest timer's −15 ends it in the store and again on the next
        render, so removing either is invisible); one of them first survived and
        strengthened the rapid-sets test, which now lets the answers through one at a
        time;
        screenshots in dark and light.
  - [x] **3.2f** The Train tab shell → `src/train/TrainTab.tsx`, one island in
        `#train-root` holding the header, the Today card, the week strip, the muscle map
        and Recent (same ids and classes; the tab's static markup is gone from
        `index.html`). It is mounted from the boot warm-up when the browser is idle, so the
        first visit shows a filled card, and again on a visit if that failed. The sessions
        moved into the shared query cache (`src/train/sessionsStore.ts`, key
        `workoutSessions`): every write is a new list, so React reads them with
        `useSessions()` and `notifyTrainChanged()`, `renderTrain()` and `renderCard()` (each
        write path had to remember all three) are gone. They are persisted with the boot
        data, per account. The Progress tab's training line is `src/train/trainingCard.ts`
        (plain DOM until Progress moves, 3.4) and follows the sessions by itself; the
        public surface (deep links, the offline drain hooks, boot and sign-out) is
        `src/train/index.ts`; `cardioMath.js` is `src/train/cardioMath.ts`; the dates,
        streak, card line and Today state are in `sessionModel.ts` (unit-tested); the
        selected diary day is in `diaryStore.ts`. Parity checklist, each row in
        `e2e/train.spec.ts`: a rest day invites a session with cardio and no second free
        button; a planned day names the routine, counts its exercises, previews four and
        "+N more", starts it, and still offers a free session; in progress shows the badge
        and totals, Continue opens it, and a logged set moves the totals at once; done shows
        its totals and offers another; Recent is newest first whatever order the rows
        arrive in, six at most, with date, sets and burn, a tap opens the session, an empty
        list says so; Calendar opens on today even after another day was picked; a deleted
        session leaves the card and Recent at once and comes back on undo; the Progress line
        (week, streak, today's burn, last exercise, empty state) and "Open Train"; Romanian.
        Fixed along the way, each with its own test: (1) the sessions' offline copy was one
        IndexedDB key for the whole device and never cleared, so a second account opening
        the app offline saw the first one's workouts — it is deleted at sign-in now and
        the per-account cache replaces it; (2) the in-memory list survived sign-out, and a
        fetch the previous account started could land after it — the cache is cleared, late
        loads are discarded, and the logger and diary close; (3) a session started offline
        vanished on a reload while still offline — it is persisted like the dashboard's
        offline food logs, and the queued create replaces it on reconnect (tested); (4)
        the Today card's date only moved when something else re-rendered it — every tab
        visit re-renders it now (tested across midnight with a fake clock); (5) undoing a
        session delete put back the whole earlier list, which would also undo anything
        logged in that window — only that session comes back. Recent rows no longer play
        the list's entrance animation (the diary's React list never did).
        `js/workouts/` deleted (`card.js`, `index.js`, `offline.js`, `trainView.js`,
        `workoutState.js`; `cardioMath.js` moved), with `sessionsSignal.ts` and
        `useTrainVersion.ts`. `main.js` 69.5 → 84.2 kB gz because the `ui` and `db` chunks
        it always loaded are folded into it (two fewer requests); the first load went down,
        237.4 → 234.4 kB gz. Verified: 248 unit (20 new), 197 browser tests (14 new);
        22 deliberate breakages each caught (four first survived: a boundary case the
        unit test lacked, and three only visible without a reload or behind the drain's
        refetch, now pinned in `tests/unit/trainIndex.test.ts`); screenshots in dark and
        light.
- [ ] **3.3** Discover: recipes, plans, exercises, products, cook mode, challenge. Split
      like 3.2, one commit each, the rest of `js/discover.js` working throughout:
  - [x] **3.3a** The Workouts and Products panels → `src/discover/` (`WorkoutsPanel.tsx`,
        `ProductsPanel.tsx`, `DetailSheets.tsx`, mounted by `mount.tsx` into
        `#discover-panel-workouts`, `#discover-panel-products` and `#discover-sheets-root`;
        same ids and classes, the panels' and both sheets' markup is gone from
        `index.html` and the sheets from `SHEET_IDS`). Shared with the parts still in
        `discover.js`: the card (`DiscoverCard.tsx`, with the photo's loading / broken
        states and the icon fallback), the icons and Commons thumbnail widths (`art.ts`)
        and the labels (`labels.ts`, unit-tested). `discoverStore.ts` holds the active
        type tab (driven by `discover.js` until 3.3e) and the open plan or exercise; the
        strings stay in the lazy `discover` chunk (`src/discover/i18n.ts`, loaded before
        the islands mount). `Sheet` gained a `header` slot for the detail hero. Parity
        checklist, each row in `e2e/discover.spec.ts` (21 tests): nothing loads until the
        tab is shown and a second visit does not refetch; plan cards show split, level and
        two tags; Commons photos at card width, a broken one falls back to the icon; goal
        filters narrow and clear; the device's copy paints while the server is down, with
        no toast, and an empty grid's failure says so; a plan sheet's days, schemes and
        how-tos; + opens today's logger on that exercise with the scheme's reps (blank for
        AMRAP); the exercise search waits for a pause, says when nothing matched, returns
        to the popular list, and keeps its results on a failure; an exercise sheet's
        muscles, equipment, how-to and credit, and "Add to my log" logs its category; the
        product search's prompt, pause, Romania / any country, no match, failure, and the
        scan sheet's review form on a result; Romanian, and a language switch refetches
        the catalog and re-runs the search. Deliberate changes: the product prompt shows
        before the first search (it was blank); an answer to a filter tapped earlier can
        no longer replace a later one; an open exercise sheet's muscles follow a language
        switch; the goal chips are the shared `Chip` (with `aria-pressed`), so the
        harness's chip parity pair is retired. Fixed: the detail sheet now closes before
        the logger opens — closing it a render later released the page's scroll lock that
        the logger had just taken, when today's session already existed (tested).
        Fixed on the way, in onboarding: the first key press after load was taken for a
        pointer tap because the last-pointer time started at 0. Verified: 255 unit
        (7 new), 218 browser tests (21 new, 3 parity runs retired); 30 deliberate
        breakages each caught (two first survived: a retrying `not.toHaveClass` that just
        waited for the toast to fade, and a missing "the sheet is closed" assertion — both
        tightened, plus a mutation for the late-close race itself); first load 233.7 kB
        gz; screenshots in dark and light.
  - [x] **3.3b** Recipes → `src/discover/RecipesPanel.tsx` (the search, the editorial
        shelves, a collection drilled into, the search results; mounted into
        `#discover-recipes-root`, under the cooked counter and rotation that stay in
        `discover.js` until 3.3d) and `RecipeDetailSheet` in `DetailSheets.tsx` (same ids
        and classes; the markup is gone from `index.html` and the sheet from `SHEET_IDS`).
        `src/discover/recipes.ts` holds what both sides share, unit-tested: the catalog
        request (one per language per session, for the shelves, a collection, Tonight's
        pick, the rail and the rotation), the collection rules and their weekly order,
        `scaleServing`, and `persistRecipeLog`, the one write path a detail-sheet log, cook
        mode and a rotation re-log all take. What happens after a log (dashboard, cooked
        counter, challenge) and opening cook mode stay in `discover.js` and are registered
        with `setRecipeHooks`, since `discover.js` imports this module. The goal phase that
        picks the leading shelf and the tab's visits are in `discoverStore.ts`. The
        portion is still the shared `ingredientsList.js` editor, mounted on two containers
        React renders no children into (it moves with 3.7). Parity checklist, each row in
        `e2e/discover.spec.ts` (15 new tests): the boot warm-up asks for the catalog once,
        skeletons until it answers, no request on a later visit; the goal's shelf leads
        (maintain, cut), a collection under three recipes has no shelf, a shelf card shows
        kcal badge and "kcal · min" and no tags; a shelf shows eight and "See all N", which
        opens the whole collection as a tagged grid, and its bar goes back; the search waits
        for a pause, says when nothing matched, clearing it goes back to the shelves, and
        typing inside a collection searches the whole catalog; a failed search says so over
        an empty grid and keeps earlier results quietly; offline with no copy the shelves
        wait quietly and a later visit retries; a recipe sheet's photo or icon, tagline,
        tags, one serving, ingredients and steps, Escape back to the card; Log this saves the
        edited portion as a meal and logs it with the recipe id, then the journal, cooked
        counter and challenge refresh; a failed log keeps the sheet and the button, and a
        reopened recipe starts from one serving again; while logging the button says so
        and a second tap logs nothing; Start cooking closes the sheet and opens cook mode;
        Tonight's pick opens the same sheet; Romanian, and a language switch refetches the
        catalog and re-runs a search. Deliberate changes: with the network down, the
        catalog now answers from the device's copy (the shelves, the pick and the rail
        stayed empty offline before, though the copy was being saved all along); a revisit
        no longer re-runs a search already on screen; a failed catalog refetch stays quiet
        in a collection too (opening one was the only place that toasted, and a collection
        can only be opened once the catalog has arrived). Fixed: a goal spelled like an
        `Object.prototype` key ("constructor") found no leading shelf (`Object.hasOwn`).
        The browser tests' "no toast" checks now record every toast shown
        (`recordToasts`): a retrying `not.toHaveClass` only waited for one to fade.
        `discover.js` 1,546 → about 1,150 lines. Verified: 266 unit (11 new), 233 browser
        tests (15 new); 31 deliberate breakages each caught (one first survived only
        because it was equivalent: dropping the language from the search's dependencies
        changes nothing while `dt` is rebuilt with the language; dropping both is caught);
        first load 233.7 → 232.9 kB gz; screenshots in dark and light.
  - [x] **3.3c** Tonight's pick and "More that fit" → `src/discover/FitPicks.tsx`, mounted
        into `#discover-fit-root` (same ids and classes; both containers are gone from
        `index.html`). The fit ranking moved first, unchanged, to `src/discover/fit.ts`:
        pure, with the clock passed in, and unit-tested part by part (candidates and each
        goal's ceiling, the calorie curve, the protein gap, goal tags, the training bonus,
        the meal-time nudge, the penalties, the daily jitter, the tie-breaks, when a dessert
        may headline, which "why" line wins, the top five and the rail of four). Checked
        against the old code on 3,000 random catalogs and contexts: identical rankings and
        hero eligibility. app.js's context now lands in `discoverStore.ts`
        (`setFitContext`, merged, and silent when a render pushes the same numbers), which
        also carries the goal for the shelves. The pick and the shelves read one catalog
        hook (`useCatalog.ts`). Parity checklist, each row in `e2e/discover.spec.ts` (11 new
        tests): the best fit with its reason, facts, icon, and the two budget meters; the
        rail is the next four with their own reasons and kcal badges; Next walks the top
        five and wraps, the rail never repeats the pick, Next opens nothing; the card, its
        button (keyboard) and a rail card open the recipe sheet; logging re-ranks against
        what is left and starts Next over at the new best; spent calories show the calm
        card and no rail; without a catalog neither shows, and the next visit fills them;
        a dessert never headlines with protein to go but can sit on the rail; a workout meal
        today makes a refuel's reason post-workout, and a single candidate has no Next; a
        cut leads with its own dishes; the eyebrow follows the hour (fixed clock: breakfast,
        lunch, tonight); Romanian, and a switch back to English. Deliberate change: the
        "you've hit today's target" card no longer waits for the catalog it never used (it
        stayed hidden offline before). `discover.js` about 1,150 → 740 lines. Verified: 289
        unit (23 new), 244 browser tests (11 new); 51 deliberate breakages each caught (two
        first survived on thresholds the tests did not sit on exactly, four more on the
        clock and the store's change check; each got its own test); first load 232.9 →
        232.8 kB gz; screenshots in dark and light. Known and unchanged: with no photo, the
        pick's icon sits centred on the whole card, behind the title (the catalog has a
        photo for every recipe, so this is the failed-photo fallback only).
  - [x] **3.3d** Activity: the rotation (re-log) and the weekly challenge →
        `src/discover/ActivityPanel.tsx` (`ActivityPanel` in `#discover-activity-root` at
        the top of the Recipes panel, `ChallengePanel` in `#discover-challenge-root` above
        the type tabs; same ids and classes, the markup is gone from `index.html`).
        `src/discover/activity.ts` holds both answers for the session, unit-tested: one
        request per kind at a time, a refresh after a recipe log always asks anew and only
        the newest answer is kept, the challenge is kept with the language it was asked in
        (a switch asks again, and an answer in the old language landing late is dropped),
        and a failure never toasts and never empties what is shown. The rotation reads the
        shared catalog (`useCatalog`) and re-logs through `persistRecipeLog`. Parity
        checklist, each row in `e2e/discover.spec.ts` (10 new tests): both asked for at the
        boot warm-up, once a session; no counter and no rotation before the first cook;
        "X of N" with its bar, rotation cards in the server's order with "Cooked N×", kcal
        and "Log X again", a recipe no longer in the catalog skipped; a rotation tap logs one
        serving with the recipe id and no sheet, toasts, and the counter, rotation, challenge
        and journal refresh; while it is on its way the card says so and a second tap (even
        in the same frame) logs nothing; a failed re-log says so and the card works again;
        a failure stays quiet and the next visit retries; the challenge's copy, bar and
        count, no badge chip before the first; past the target the count stops at it,
        complete stays full even if a cook is deleted, and says whether Ollie's heart has
        arrived; the badge chip and its title; Romanian, and a switch asks for the challenge
        again. Fixed: signing out left the counter, the rotation, the challenge and
        Tonight's pick of the account that left on screen for the next one on the same
        device, until a reload (app.js now calls `resetDiscover()`; a late answer for the old
        account is dropped too). Deliberate change: a failed refresh after a log keeps the
        counter and the challenge as they were instead of hiding them. The browser tests'
        "is hidden" checks for these parts now read the `hidden` attribute: an empty
        section, or one behind the login screen, also counts as hidden to Playwright.
        `discover.js` 741 → about 440 lines (cook mode, the type tabs and the media warm-up
        remain). Verified: 297 unit (8 new), 254 browser tests (10 new); 24 deliberate
        breakages each caught (four first survived on those loose hidden checks and on a
        fixture where nothing was cooked out of nothing); first load 232.8 → 232.5 kB gz;
        screenshots in dark and light. Known and unchanged: in the light theme the cooked
        counter's empty track (`--surface-inset`) is barely visible against the page.
  - [x] **3.3e** Cook mode (steps, timers, wake lock) and the tab shell (type tabs, warm
        media cache); `js/discover.js` deleted. Cook mode → `src/discover/CookMode.tsx` (same
        ids and classes; its static markup is gone from `index.html`), on the shared `Sheet`,
        which gained an optional title, an accessible `label`, its own sheet classes and an
        optional handle for a full-screen sheet. Its text maths (`formatAmount`,
        `scaleIngredientLine`, `parseStepDuration`, `formatClock`) moved unchanged to
        `src/discover/cookMath.ts`, unit-tested and checked against the deleted code on
        20,000 random inputs (no difference). The whole tab is one island
        (`#discover-root`, `mount.tsx`'s `DiscoverView`): the pick, the challenge, the type
        tabs and the three panels; the tabs are now a real tab list (`role="tab"`,
        `aria-selected`, panels labelled by their tab, arrow keys/Home/End, one tab stop).
        The media warm-up → `src/discover/media.ts`; the entry app.js lazy-imports →
        `src/discover/index.ts`. Parity checklist, each row in `e2e/discover.spec.ts` (18 new
        tests): the portion scales the macros per serving and the ingredient amounts per
        batch (a one-serving recipe's lines exactly as written); step counter, bar, Back/Next,
        Finish and the done panel; a new step starts at its top; the timer counts down,
        pauses, resumes, buzzes once when it ends, restarts, and belongs to its step; closing
        stops it and a reopen starts from the ingredients at one serving; the screen wake lock
        is held while open, asked for again when the page comes back, and released by ✕,
        Escape, the done panel's Close, the system Back and sign-out; a lock granted after
        closing is handed straight back; no wake lock API is fine; the done panel logs the
        chosen portion as this recipe's cook, refreshes, toasts and closes, "½" for half;
        a double tap in one frame logs once and a failure keeps it open; Romanian; the tab
        list; the warm-up posts the card thumbnails to a controlling worker and asks nothing
        without one. Fixed: after the page was hidden and shown again the old code never
        asked for the wake lock back (it kept the lock the browser had already dropped); a
        language switch mid-step reset the timer's label while it kept running; the timer
        and the wake lock now end on every close path, not only on ✕ and the backdrop.
        Verified: 342 unit (45 new), 272 browser tests (18 new); 52 deliberate breakages,
        all caught but one that cannot be reached from the screen (the step clamp; the
        buttons are hidden at both ends), after three test gaps they exposed were closed;
        first load 232.5 → 231.4 kB gz; screenshots in dark and light. Phase 3.3 done.
- [x] **3.4** Progress: momentum, bento, detail sheets, milestones, weekly recap, analytics.
      Split like 3.3, one commit each, `progress.js` working throughout and deleted in 3.4e:
      **3.4a** the Weight sheet's weight and measurement halves and the measurement sheet,
      plus forgetting the account at sign-out; **3.4b** the Calories and Macros sheets
      (calorie chart, day history, macro consistency, top foods) and the card-info sheet
      (the Training sheet's card was already `trainingCard.ts`, 3.2); **3.4c** the bento
      and the target-review banner; **3.4d** milestones (shelf, detail sheet, tilt);
      **3.4e** the Momentum hero and Ollie's pulse, the Sunday check-in, past weeks, the
      retention note and the skeleton; **3.4f** analytics (adaptive goals, the weight
      forecast), the weekly recap and the detail-sheet shell (moved from 3.4b: it holds
      analytics.js's static blocks until then).
      Found while planning, to fix in their sub-phase: the past-weeks rack
      (`weekHistory.js`) is one device-wide localStorage key, so a second account on the
      device sees the first one's weeks (3.4e); `analytics.js` keeps the last account's
      forecast and adaptive-goal markup until the next fetch lands (3.4f).
  - [x] **3.4a** The Weight sheet's weight and measurement halves and the measurement sheet
        → `src/progress/BodySections.tsx` (same ids and classes), rendered into the two
        `.pd-block`s that sandwich analytics.js's static forecast block (one island,
        `mount.tsx`, the measurements half portalled into its own block); the measurement
        sheet is on the shared `Sheet` (its static markup is gone). `bodyStore.ts` is the one
        copy of the weigh-ins and measurements: progress.js feeds it after each fetch and
        reads it back for the bento, the milestones and the AI Coach's forecast; a refetch
        with the same rows keeps the old array, so nothing renders again, and opening the
        sheet only re-measures the two charts. The pure parts (current-weight stat, names,
        payload, signatures) → `bodyMath.ts`; the weight chart → `weightChart.ts`; the
        one-entrance-per-new-row rule → `useRowEntrance.ts`. The "show more" toggles stay
        ui.js's (`wireCollapsibleListToggle`, with a cleanup). Parity checklist, each row in
        the new `e2e/progress.spec.ts` (33 tests), first run against the old code too: the
        stat for 0/1/2/3+ weigh-ins (delta, its colour, the weekly rate, the verdict and its
        exact rate), chart and legend from two points at the sheet's real width, the history
        and its Show more; logging (field cleared, reload, bento follows, one per double tap,
        nothing not above zero, a failure keeps the value); delete with Undo, the delayed
        DELETE and a refused one coming back; reopening rebuilds and re-animates nothing and
        only a new row animates; measurements newest first, names never read as markup, the
        filter and its one-name chart, a deleted name falling back to All; add and edit
        (defaults, local date and time, the names offered, PATCH vs POST, closes and
        reloads, a failure keeps the sheet, one per double tap, incomplete forms not sent),
        the system Back; Romanian, and a language switch with the sheet open. Fixed: at
        sign-out the tab kept the account's trends, weigh-ins, measurements, milestones and
        forecast and painted them for the next account before refetching (now
        `resetProgress()`, which also shows the skeleton again, cancelling a fade still in
        flight); the filter's "All measurements" was never retranslated on a language
        switch. Both confirmed failing on the old code. Verified: 377 unit (35 new), 305
        browser tests (33 new); 57 deliberate breakages, all caught but one equivalent (the
        rate is a regression over timestamps, so the order does not matter), after five
        test gaps they exposed were closed; first load 231.4 → 230.7 kB gz; screenshots in
        dark and light.
  - [x] **3.4b** The Calories and Macros sections → `src/progress/TrendSections.tsx` (same
        ids and classes), portalled from one island into four empty `.pd-block` hosts
        (chart, day history, macro consistency, top foods), the analytics blocks between
        them untouched; the card-info sheet → `CardInfoSheet.tsx` on the shared `Sheet`
        (static markup and its `SHEET_IDS` entry gone; `cardInfo.ts` holds which one is
        open). `trendsStore.ts` is the one copy of the week's days, targets and logs:
        progress.js publishes from `renderFromCache()` (fetch, live food log, language
        switch); it keeps copies because progress.js patches its days in place, and the
        same data keeps the old reference. The pure maths (statuses, averages, macro
        hit-rates and the insight, top foods, bar segments, chart geometry) →
        `trendsMath.ts`; the chart → `calorieChart.ts`. `computeMacroContributions` moved
        from ui.js to `nutritionMath.js` (ui.js re-exports it) so it loads in the unit
        tests' node environment. About 470 lines left progress.js. Parity checklist, each
        row in the new `e2e/progressTrends.spec.ts` (16 tests), first run against the old
        code too: chart bars, over/today classes, target line and labels, the empty chart
        still drawing its target; the history's statuses (none, adherent, frozen, off),
        Show more, a row opening its day, a live log moving today's bar and the average;
        macro rows and their capped bars, the insight's three forms, the average, nothing
        logged; top foods, segments, empty line, a food name never read as markup; every
        ⓘ opening its explainer, Escape and the backdrop closing it; Romanian, a language
        switch with the sheet open, sign-out. Fixed: the chart's weekday labels stayed in
        the old language after a switch; the Calories and Macros markup was left for the
        next account at sign-out; the card-info sheet had no Escape, dialog role or
        accessible name. All three confirmed failing on the old code. Found by the
        screenshots and fixed before commit: the history and top-foods lists measured
        their collapsed height while the sheet was hidden and showed 16px of rows; they now
        re-measure on every open (a test asserts three rows are visible). Verified: 410
        unit (33 new), 321 browser tests (16 new); 63 deliberate breakages, all caught,
        after one test gap was closed (a missed floor must never name a food); first load
        230.7 → 230.0 kB gz; screenshots in dark and light.
  - [x] **3.4c** The bento and the target-review banner → `src/progress/Bento.tsx` (same
        ids and classes), one island in a `display: contents` host so both stay
        `#view-progress`'s flex items and keep its 16px gap (a hidden banner leaves none).
        Each tile reads its own store: Calories and Macros the trends store, Weight the
        body store, Training the workout sessions (`useSessions`), so a tile follows its
        own data instead of waiting for the next tab paint. The pure parts (sparkline
        geometry, macro rows, weight trend, the week's sessions and least-trained group,
        the over/under run and its dismissal key) → `bentoMath.ts`; what a tap does →
        `bentoHooks.ts` (opening a sheet stays progress.js's until 3.4f, Settings
        app.js's). The banner's buttons are the `Button` primitive. Parity checklist, each
        row in the new `e2e/progressBento.spec.ts` (18 tests), first run against the old
        code too: the average and unit, the seven bars and their tints, the four macro
        bars, weight value and trend (down, up, steady, too few), sessions this week and
        the least-trained group, every tile's name and the sheet it opens, a live food log
        moving the tile; the banner over and under, its place and gaps, Not now across a
        reload, a flipped run showing again, Review targets opening Settings, today
        extending the run; Romanian, a language switch, sign-out. The shared week moved to
        `e2e/progressWeek.ts`. Fixed, each confirmed failing on the old code: a weight loss
        read "↓ +0.3 kg/wk" (the verdict's rate is a magnitude, and the tile signed it);
        the empty Calories tile kept an empty 30px sparkline (`hidden` set as a property on
        an `<svg>`, which SVG elements do not have); every "Not now" left a localStorage
        key behind for good (now only the current one is kept); at sign-out the bento kept
        the account's numbers. **Found while building this: the 3.4b commit left
        `renderBento` calling `computeMacroWeeklyStats`, which it had deleted** — a
        ReferenceError at the end of every Progress paint with a logged day, which broke
        nothing any test looked at. Never pushed. What let it through is closed for good:
        Biome's `noUndeclaredVariables` is on (it found only that one), and every e2e test
        now fails on an uncaught page exception, not only the ones that asked (13 tests
        caught it; two harmless test-only exceptions it surfaced were fixed: the session
        init script in an about:blank step back, and `registration.update()` where
        Playwright blocks service workers and resolves no registration). The parity
        harness's ghost button now compares against a still-legacy one. Verified: 435
        unit (25 new), 339 browser tests (18 new); 48 deliberate breakages, all caught but
        one equivalent (pruning the current dismissal key just before writing it again),
        after two test gaps they exposed were closed (the weight window's order, an
        over run behind an under day); first load 230.0 → 229.4 kB gz; screenshots in dark
        and light.
  - [x] **3.4d** Milestones → `src/progress/Milestones.tsx` (the card, its trophy shelf and
        the badge sheet, same ids and classes), one island in a `display: contents` host
        like the bento's. The pure parts (the 22 definitions, the water/fiber/pet-care
        streaks, balanced days, the consistency score, the shelf's order and signature) →
        `milestonesMath.ts`; what changed since the last shelf (the entrance on the first
        one, what was just earned, a counter that fires the unlock moment once) →
        `milestonesStore.ts`, fed by progress.js's `renderFromCache` and reset at sign-out.
        The sheet is the shared `Sheet`, so it is a named dialog that Escape closes; the
        tilt and the keyboard are delegated on the shelf as before. Parity checklist, each
        row in the new `e2e/progressMilestones.spec.ts` (12 tests), first run against the
        old code too: the shelf's order (closest with "X/Y", a divider, earned in order,
        the rest by progress, ties in definition order), every class and badge name, the
        consistency score with and without a streak, an empty shelf, a live food log
        unlocking two badges with one toast and two bursts and nothing more on a later
        paint or after a reload, the mouse tilt, a locked and an earned badge's sheet (by
        click, Enter and Space), the info button, Romanian, a language switch, sign-out.
        Fixed, each confirmed failing on the old code: Escape did not close the badge
        sheet (it stayed open over the tab); the sheet had no role or name; at sign-out
        the shelf kept the account's badges; the Ollie tap count read localStorage with
        no guard. Verified: 461 unit (26 new), 351 browser tests (12 new); 47 deliberate
        breakages, all caught but two equivalent (dropping the pet-care streak's explicit
        break on an unlogged day, which the ±10% check already fails; starting the
        celebration counter below zero, which finds nothing just earned at mount), after
        one test gap they exposed was closed (the score's streak share) and one redundant
        prop was removed; first load 229.4 → 228.8 kB gz; screenshots in dark and light.
  - [x] **3.4e** The top and the bottom of the tab → React, and `js/progress.js` deleted.
        `Momentum.tsx` (the hero: dial, tier, the week's marks, the insight, the 2D Ollie;
        same ids and classes) and `Weeks.tsx` (the Sunday check-in, the past-weeks rack,
        the retention note), one island across two `display: contents` hosts so the
        check-in's "Done" can fold the card away and then highlight the week it filed.
        What moves (the dial, the count-up, the entrance, today's swell, Ollie's hop and
        dip) stays imperative in `pulse.ts`, so a re-render can never undo an animation in
        flight; the pure parts are `weekView.ts` and `momentumMath.ts` (was
        `js/momentumMath.js`). The tab's entry is `src/progress/index.ts`, with the same
        exports `progress.js` had; the detail-sheet shell stays imperative there until
        3.4f. The skeleton fades only once the islands have mounted.
        **The week history is per account** (`weekHistory.ts`, was `js/weekHistory.js`):
        it was one device-wide localStorage key, so a second account on the device saw
        the first one's weeks and recorded its own on top of them. Each account now has
        `ironlog_week_history:<user id>`; the old record is adopted once by the first
        account that has none of its own, then deleted. Signed out, nothing is read or
        written. Parity checklist, each row in the new `e2e/progressMomentum.spec.ts`
        (15 tests), first run against the old code: the score, tier, sub-line, insight,
        the seven marks with their states and spoken summary, the arc, the empty week,
        the entrance on every open, a meal logged on the tab (swell, hop, the arc
        following) and one logged elsewhere (played on return), a rolled-back log (the
        dip), Ollie's mood, the silent first week, a new week's check-in, Done folding it
        into the rack (fresh, then not), the exit fallback, the retention note,
        Romanian. Same on both but the intended differences: the per-account key and its
        adoption, and sign-out now clearing the check-in, the rack and the hero's week
        (the old code kept them behind the login screen). Verified: 479 unit (18 new),
        366 browser tests (15 new); 42 deliberate breakages, all caught but three (a
        second owner guard that `load`/`save` already enforce; removing the fill's hop
        when the score's own hop fires too; dropping the rack's store subscription, which
        its parent's re-render already covers), after four test gaps they exposed were
        closed; first load 228.8 → 226.8 kB gz; screenshots in dark and light. **Found,
        not fixed:** `js/streakFreeze.js` has the same device-wide-key problem
        (`ironlog_streak_freeze`), so a second account shares the first one's freeze
        cooldown; it moves with the dashboard (3.8).
  - [x] **3.4f** Analytics, the detail-sheet shell and the weekly recap → React. The
        shared detail sheet is `src/progress/DetailSheet.tsx` on the shared `Sheet`
        (so a named dialog that Escape closes), with all four sections in it and the
        training card's line (was `src/train/trainingCard.ts`, deleted) as a component;
        `detailStore.ts` says which is open. Adaptive goals and the weight forecast are
        `AnalyticsBlocks.tsx` over `analytics.ts` (was `js/analytics.js`, deleted), with
        the forecast's line in `forecastChart.ts`. app.js imports `analytics.ts` where it
        imported `analytics.js`, with the same `setContext`/`renderAnalyticsInsights`.
        The recap is `src/recap/` (was `js/weeklyRecap.js`, deleted): `index.ts` mounts
        its island on the first open, from the coach's chip or the push's deep link.
        Parity checklist, each row in the new `e2e/progressAnalytics.spec.ts` (25 tests)
        and `e2e/weeklyRecap.spec.ts` (9), first run against the old code: every tile's
        section and title, the info button, the forecast's stats, projections, line,
        method and excluded days, the training burn's note either way, the five
        verdicts' tone and text, the suggested numbers and the locked pill, locking
        (sent with the rest of the targets, then reloaded), None, a failed lock, two
        quick taps, apply and a failed apply, a failed fetch, Romanian; the recap's
        range, headline (three kinds), bars, target line, caption, insights, the four
        cards and their comparisons, a failed load with Try again, the close button,
        opening over the coach, Romanian. Fixed, each confirmed failing on the old code:
        **the "Lock a macro" row was a `<label>` around the pills, so tapping its words
        pressed the first pill and silently unlocked the macro** (sent
        `locked_macro: null`); at sign-out the forecast and the suggestion stayed on
        screen for the next account (and a save in flight could hand the old account's
        targets over); the chart was drawn at a guessed width until the refetch landed;
        neither sheet was a named dialog or closed on Escape. Also: the newest analytics
        request now wins (three callers overlap); `Sheet`'s header now sits inside its
        context, so a `SheetClose` placed there works (it silently did nothing); a
        sheet's dialog no longer shows a focus ring round its whole edge when opened
        without a tap (the recap from its notification). A 3.4e test (Ollie's mood) only
        passed before 10:00, by the hunger signal, not the hearts: it now sets the pet
        through the fixtures and fixes the clock. Verified: 494 unit (15 new), 397
        browser tests (31 new); 44 deliberate breakages, all caught, after four test
        gaps they exposed were closed; first load 226.8 → 222.4 kB gz; screenshots in
        dark and light. **Phase 3.4 done:** `js/progress.js`, `js/analytics.js`,
        `js/weeklyRecap.js`, `js/weekHistory.js` and `js/momentumMath.js` are gone.
- [x] **3.5** Pantry: saved meals, products, custom foods.
      Split in two, one commit each: **3.5a** the library screen (the heading and its
      buttons, the filter chips, the list with its bands, wear, photos and the rotation
      note, tap-to-log with its +kcal chip, the … sheet, the info sheet); **3.5b** Ready
      now (`js/suggestions.js`) and the recipe builder sheet. The writes stay in app.js
      behind hooks until the screens they share move: logging a saved meal is the
      dashboard's optimistic path (3.8), editing or creating one is the manual-entry
      sheet and My Foods' editor is the ingredient editor (both 3.7).
      Found while planning: the Pantry had no browser tests at all beyond "it opens".
  - [x] **3.5a** The library screen → `src/pantry/` (same ids and classes):
        `PantryScreen.tsx` (heading portalled above Ready now, chips and list in a
        `display: contents` host, the two sheets on the shared `Sheet`), `pantryModel.ts`
        (the order, bands, rotation note and empty line, pure, with the use tally passed
        in), `pantryStore.ts` (filters, the order held while the screen is open, the
        sheets, the +kcal chips, the hooks into app.js), `MacroMark.tsx` (the tile, on
        the geometry `js/macroMark.js` now exports, checked byte-identical against the old
        string). The list's rows glide on delete as before (`useFlip`, positions taken
        relative to the list so a scroll is not read as movement). app.js publishes the
        library into the store from `renderPantry()` (still skipped while the screen is
        off), loads the module at boot like Discover, and ranks afresh on entry.
        Parity checklist, each row in the new `e2e/pantry.spec.ts` (21 tests), first run
        against the old code: the empty screen, every kind of card and its label, the
        chips and the three empty lines, tap-to-log with the chip, the count and Undo, a
        multi-serving recipe logging one serving (with its `saved_meal_id`), the order
        held and re-ranked, wear, photo tiles, bands and the rotation note (seeded into
        the app's own IndexedDB), the … sheet's edit and delete with Undo and without,
        My Foods' editor and forgetting one, My Foods failing to load, the info sheet,
        + New in each filter state (a product only when Products is the one chip on),
        the way back, the rows gliding on delete, Romanian. Fixed, each confirmed failing
        on the old code: at sign-out the library stayed in the page behind the login
        screen; neither sheet was a named dialog or closed on Escape. Also: the macro
        mark is a component, not an innerHTML string. Verified: 515 unit (21 new), 418
        browser tests (21 new); 36 deliberate breakages, all caught,
        after two test gaps they exposed were closed (a list update while the screen is
        open; the mark's arcs); first load 222.4 → 218.2 kB gz; screenshots in dark and
        light. **Found, not fixed:** an achievement toast ("First Log") replaces the
        log's own Undo toast, so the very first log from the Pantry cannot be undone
        from the toast (the toast system belongs to 3.8).
  - [x] **3.5b** Ready now and the recipe builder → `src/pantry/ReadyNowBand.tsx` (same ids
        and classes), on `readyNow.ts` (the ranking, was `js/suggestions.js`, deleted)
        and `recipe.ts` (the sums and the payload). app.js still feeds Ready now on
        every render that changes its inputs, now through the Pantry module
        (`setReadyNowContext`, buffered until it loads); its taps log through the same
        `logMeal` hook as the library's cards. The recipe sheet is the shared `Sheet`.
        Parity checklist, each row in the new `e2e/pantryReady.spec.ts` (15 tests),
        first run against the old code: the band hidden with nothing saved, three cards
        most-protein-first with the budget said, carb/fat fit outranking protein,
        protein met (biggest that fits, the calorie reason), a recipe ranked and shown
        per serving and logging one serving, a tap logging with Undo and re-ranking
        against what is left, a card that still fits coming back after its log, two
        quick taps logging once, the budget spent, nothing fitting, Romanian; the recipe
        builder empty, the summed preview with per-serving, the exact payload, the new
        recipe joining the library, a failed save. Fixed, each confirmed failing on the
        old code: **a reopened recipe builder still showed the last open's ticks while
        counting none of them** (the list skipped rewriting rows whose markup it had
        built before, and a tick is not markup); at sign-out the suggestions stayed in
        the page; the sheet was not a named dialog and did not close on Escape; its
        tick boxes had no names. Also: Ready now's taps worked only once the Progress
        module had loaded (it wired them); the recipe name's placeholder was English
        in both languages. Verified: 528 unit (13 new), 433 browser tests (15 new); 32
        deliberate breakages, all caught, after three test gaps they exposed were
        closed; first load 218.2 → 215.1 kB gz; screenshots in dark and light. Phase
        3.5 done: `js/suggestions.js` is gone, and the Pantry's remaining static markup
        is only `#view-saved` itself.
- [x] **3.6** Coach: chat, Ollie 3D, pet HUD, meal suggester, damage control, fasting.
      Split in four, one commit each: **3.6a** fasting and Damage Control (two
      self-contained tools); **3.6b** the meal suggester; **3.6c** the AI Coach sheet's
      chat and Ollie's pet HUD; **3.6d** Ollie in 3D (`<model-viewer>`). Found while
      planning: none of it had a browser test beyond the coach sheet opening.
  - [x] **3.6a** Fasting and Damage Control → `src/coach/`. Each is a pure model with no
        React (`fastingModel.ts`, `damageModel.ts`), which js/app.js imports at boot (the
        header button's "a fast is running" dot; the trigger after every new log), plus a
        component (`FastingSheet.tsx` on the shared `Sheet`, `DamageControlCard.tsx`) in
        one island (`mountTools.tsx`) mounted the first time either is needed. Same ids
        and classes. The fasting sheet ticks once a second only while it is open and a
        fast is live; the card's chart, average and deflation arrive with the plan and
        its actions wait for it, as before. Parity checklist, each row in the new
        `e2e/coachTools.spec.ts` (17 tests), first run against the old code (with a fake
        clock): the idle sheet, a fast starting, ticking, lighting the header, surviving
        a reload and ending clean, the goal kept and reached, an eating window an older
        version left running, corrupt stored state, Romanian; the card from one big meal
        and from a day past 140% (once a day), a small meal doing nothing, the plan's
        chart, average and deflation, the actions waiting for it, a failed plan and Move
        it's local estimate, Coast, the ✕, Trim tomorrow and a failed trim, Move it with
        its Undo, Romanian. Fixed, each confirmed failing on the old code: the fasting
        sheet was not a named dialog and did not close on Escape; at sign-out the card
        stayed on screen (and today's "already shown" carried over to the next
        account). Also: the goal buttons say which is on (`aria-pressed`). Verified:
        541 unit (13 new), 449 browser tests (17 new); 32 deliberate breakages, all
        caught but two equivalent (a window floor no valid goal can reach; a "goal
        reached" check whose time is already zero outside a fast), after four test gaps
        they exposed were closed; first load 215.1 → 213.1 kB gz; screenshots in dark and
        light. `js/fastingTimer.js` and `js/damageControl.js` are deleted.
  - [x] **3.6b** The meal suggester → `src/coach/` (same ids and classes):
        `MealSuggesterSheet.tsx` on the shared `Sheet`, `suggesterStore.ts` (budget, End
        Day lock, filters, the request and its cooldown, the cards and their typed
        weights), `suggesterMath.ts` (normalising, scaling, what a log sends). app.js
        still lazy-loads it on "Suggest a meal" with the same `setContext`/`setDayLocked`/
        `initMealSuggester`/`openMealSuggesterSheet`; logging is still its own path.
        An untouched ingredient keeps its exact suggested weight (the field shows it
        rounded), as before. Parity checklist, each row in the new
        `e2e/mealSuggester.spec.ts` (9 tests), first run against the old code: the
        budget left (never negative), the filters sent in order, the cards' scaled totals
        and ingredients, a suggestion without a breakdown, a changed weight rescaling its
        row and card, logging exactly what is shown and leaving the sheet open, a zeroed
        ingredient left out and all-zero refused, the busy button, the cycling loading
        text, the cooldown, nothing found, a failure retried at once, Romanian. Fixed,
        each confirmed failing on the old code: the sheet was not a named dialog and did
        not close on Escape; at sign-out the last account's ideas, filters and budget
        stayed. Also: the filter pills say which are on (`aria-pressed`); an ingredient
        with no weight to scale from is zero, not Infinity; the dead `suggestedFilters`
        entry is gone. Verified: 548 unit (7 new), 459 browser tests (10 new); 24
        deliberate breakages, all caught, after two test gaps they exposed were closed;
        first load 213.1 → 211.9 kB gz; screenshots in dark and light.
        `js/mealSuggester.js` is deleted.
  - [x] **3.6c** The AI Coach sheet's chat and Ollie's pet HUD → `src/coach/` (same ids
        and classes). `coachSheet.ts` is the entry app.js lazy-loads on the first tap
        of the avatar or the status banner; `CoachLayer.tsx` is one island on
        `#ollie-hud-root` portalled into three more hosts in the static sheet (the top
        bar's help/reset buttons, the dock with the user's echo bubble, the help panel);
        `chatStore.ts` is the conversation; `coachInsight.ts` the on-device answers;
        `petModel.ts` is `PetHud` with no React import, so app.js, `celebrations.ts`
        and `recipes.ts` keep calling it at boot. The 3D model and its speech bubble
        stay with `js/ollie3d.js` until 3.6d; the composer stays uncontrolled because
        scan.js's voice engine writes it. Parity checklist, each row in the new
        `e2e/coachChat.spec.ts` (14 tests), first run against the old code: today's
        insight, the chips and the hint; a quick question answered on the device and no
        AI call; a typed question sent with the conversation so far, the reply and
        what is left; Shift+Enter and an empty question; the day's cap; a failed
        question; reset; the recap chip on top; hearts, mood and the meters; the
        header's dot; the help panel's four ways out; Romanian; sign-out. Fixed, each
        confirmed failing on the old code: the HUD's hearts never painted when the
        hearts arrived before the sheet's first open (the common case at boot); at
        sign-out the conversation stayed, and its history would have been sent with
        the next account's first question, Ollie still recalled the last account's
        meal, and the speech bubble kept its last line. Also: a reply that lands after
        a reset is dropped instead of overwriting the fresh insight; the HUD draws as
        many hearts as the server allows (it was four whatever `max_hearts` said); the
        weight question no longer throws without a 30-day point; the help panel moves
        focus in and back out, and Escape closes it, not the sheet. Verified: 564 unit
        (16 new), 473 browser tests (14 new); 28 deliberate breakages, all caught but
        one, which exposed a redundant guard (`hasTotals`, removed); first load
        211.9 → 208.3 kB gz; screenshots in dark and light. `js/coachChat.js`,
        `js/aiCoach.js` and `js/petHud.js` are deleted.
  - [x] **3.6d** Ollie in 3D → `src/coach/`. `ollie3d.ts` is the controller in
        TypeScript (same `PetController` methods; no React import, so the chat, the pet
        and the sheet call it at any time); `speechBubble.ts` is his bubble as a store
        (each line schedules its own fade, a new line cancels the last one's timers, a
        fade that never ends falls back after 600 ms); `OllieStage.tsx` renders the grove,
        the `<model-viewer>` and the bubble inside its hotspot, portalled from the
        coach island into one host, and hands the elements to the controller
        (`attach`). Everything that moves (the clip, `src`, the poke squash, the
        parallax) stays the controller's and is never rendered from React; the mood
        is (`data-mood` from `petModel.ts`). An open asked for before the stage has
        rendered is remembered and loads the model on attach. Same ids and classes;
        the model's `alt` is translated now. Parity: `e2e/coachChat.spec.ts` gained
        two tests (16 now), first run against the old code: a poke recalls the last
        log and counts for the milestones, a tap on the bubble dismisses it, the model
        loads only on the first open; his mood dims the stage. Fixed, confirmed failing
        on the old code: the 3D Ollie never showed his mood when the hearts arrived
        before the sheet's first open (the usual case at boot). Verified: 584 unit (20
        new: the bubble's lifetime and the controller against a fake model), 475
        browser tests (2 new); 27 deliberate breakages, all caught but one equivalent
        (the bubble's animationend, which its fallback timer covers), after four test
        gaps they exposed were closed (among them: a log celebrated before the sheet
        was ever opened must still leave its line); first load 208.3 → 205.7 kB gz;
        screenshots in dark and light. `js/ollie3d.js` is deleted.
- [ ] **3.7** Scan and manual entry: photo, describe, barcode, ingredient editor, day picker,
      drafts. This is the riskiest screen; port `ingredientsList` and the draft logic with
      tests first.
  - [x] **3.7a** The ingredient editor → `src/log/` (React and TypeScript). It is the
        piece every logging surface shares (scan review, manual entry and edit, custom
        food, Discover's recipe portion), so it goes first, with tests first.
        `ingredientsModel.ts` is the state and arithmetic, with no React and no DOM
        (seeding, the rescale-by-weight snapshot, Scale from label, 4/4/9, rows, what
        is sent); `IngredientsView.tsx` renders it with the same classes, `data-idx`
        and ARIA as before; `ingredientsEditor.ts` keeps `createIngredientsEditor`'s
        API for js/app.js and js/scan.js, answers synchronously from the model, and
        mounts the view lazily (at idle or on the first `setIngredients`, the moment
        a sheet opens). Discover renders `IngredientRows`/`IngredientTotals` itself.
        Number fields keep their own text while typed in ("12." stays), and add and
        Scale-from-label render inside the tap so the focus they move opens a phone's
        keyboard. `portionPresets.ts` is the measures' data. Parity: a new
        `e2e/ingredients.spec.ts` (10 tests) written and first run against the old
        editor: the flat row and its totals, the resting zero, household measures,
        Scale from label, adding/duplicating/removing and what is sent, rescaling a
        seeded row, the scan review's trust cards, the manual draft surviving a
        reload, and the measures row's scroll hints. Found while porting and fixed: a
        row whose name gained food-specific measures scrolled itself to its end,
        because the browser re-snapped to the chip it rested on (the chips are now
        keyed by position); the measures now follow a row's name as it is typed (they
        only did after the next full re-render). Verified: 606 unit (36 new for the
        model and measures), 484 browser tests; first load 205.7 → 201.5 kB gz (the
        editor's view is lazy now). `js/ingredientsList.js` and `js/portionPresets.js`
        are deleted.
  - [x] **3.7b** The day picker → `src/log/`. `logDay.ts` is the window and the state
        (no React: app.js and scan.js create theirs at boot), `LogDayPicker.tsx` the pill
        and chips with the same markup, `dayPicker.ts` keeps `createLogDayPicker`'s API
        and mounts the view lazily. Parity: a new `e2e/logDay.spec.ts` (6 tests, run first
        against the old picker; the picker had no browser test at all): the pill and the
        seven chips, picking a past day names it in the pill and the submit button and logs
        there, the next open is back on today, editing has no day to choose, an ended
        today is shown but cannot be picked, a describe result logged to a past day, and
        the Romanian pill. Verified: 617 unit (11 new), 491 browser tests; 24 deliberate
        breakages, all caught but one, which showed a redundant date-format check (removed).
        `js/logDayPicker.js` is deleted.
  - [x] **3.7c** The manual-entry sheet → `src/log/`. `manualStore.ts` is the form (no
        React: the mode, name, meal timing, favorite, busy label, its own ingredient
        model and day model, and the draft), `ManualForm.tsx` renders the title, the
        day picker, the Smart Tools row and the form inside the static overlay, and
        `manualMount.ts` mounts it at idle or on the first open. app.js keeps what a
        submit does (the optimistic log, the correction, the saved meal) until 3.8 and
        reads the form only through the store; the buttons reach it through
        `setManualHooks`. Parity: a new `e2e/manualSheet.spec.ts` (10 tests, run first
        against the old sheet), with `PATCH /logs/:id` and `PUT /meals/:id` added to the
        mocks: a new entry with a post-workout timing saved as a product, no weight, a
        reopen starting clean, a direct edit and a renamed edit (only the name, weight
        and timing sent), a correction saved as a custom food, a failed edit put back, a
        saved meal keeping its type and servings, and Smart Tools handing the day over
        and merging a described addition back into the entry. Found and fixed: the
        draft was never removed once the form was emptied (an unnamed row reads back as
        "Ingredient", so the form always looked like it had content). The parity
        harness now compares with the scan review's pills and the water sheet.
        Verified: 630 unit (13 new), 504 browser tests (13 for the sheet); 23 deliberate
        breakages, all caught once four tests were added for the four that first
        survived (Smart Tools hidden for a template, the button disabled while a rename
        is re-estimated, the backdrop forgetting the draft, a failed saved-meal update
        leaving a working button); first load 201.0 → 200.3 kB gz.
  - [x] **3.7d1** The scan sheet's engines → `src/log/`, behaviour unchanged, so the
        two React steps after it port only UI: photo compression and thumbnails
        (`scanImage.ts`), the Journal's photo cache (`scanThumbs.ts`), the answer cache's
        keys (`scanCacheKeys.ts`, byte-identical so cached answers stay valid), the error
        copy (`scanErrors.ts`), the trust tiers (`scanConfidence.ts`), voice input
        (`voiceInput.ts`) and the barcode camera (`barcodeScanner.ts`). `js/scan.js`
        2198 → 1378 lines. Parity first: a new `e2e/scanSheet.spec.ts` (32 tests, run
        against the old sheet, stable over 3 repeats) with stand-in camera, barcode reader
        and speech (`e2e/scanDevices.ts`): a photo picked and resized to 1280, analyzed,
        reviewed and logged with its Journal photo, the answer cache, the live camera and
        a refused one, every AI failure's copy, a description with its count, favorite
        and timing, the draft surviving a reload, a manual edit becoming "Manually
        Verified", each trust tier, a barcode held steady, an unknown one, no reader, the
        slow-read hint, a product attached to a meal, voice in both fields, and the End
        Day lock. Verified: 651 unit (21 new), 536 browser tests; 30 deliberate breakages,
        28 caught, one equivalent (a redundant check, removed) and one not reachable from
        a browser test (the End Day lock re-checked when the barcode camera starts, with
        the sheet already open: a cross-tab race).
  - [x] **3.7d2** The scan review form → React. `scanReviewStore.ts` is its state (the
        result's name, rows and trust tier, the favorite and timing choices, whether it is
        appending and to which day), with no React, seeded and read by `js/scan.js`;
        `ScanReview.tsx` renders it, mounted lazily by `scanReviewMount.ts`. The rendered
        tree matches the old static form tag for tag (ids, classes, roles). `js/scan.js`
        1378 → about 1180 lines; first load 200.5 → 196.9 kB gz. The parity harness's
        segmented pair is gone: no legacy `.pill-tabs` is left to compare with. Verified:
        659 unit (8 new), 539 browser tests (3 new); 26 deliberate breakages, all caught
        after the 5 that first survived got tests.
  - [x] **3.7d3** The rest of the sheet → React, `js/scan.js` deleted (Phase 3.7 complete).
        `scan.ts` is the engine (no React: the draft, the day lock, the cameras, analyze,
        confirm), `scanStore.ts` what the sheet shows (one `stage`, so two can never be on
        screen at once), `ScanSheet.tsx` the view, `scanMount.ts` its lazy mount. Same tree
        as the old static markup. First load 196.9 → 194.6 kB gz. Parity first:
        `e2e/scanStages.spec.ts`, 26 tests run against the old sheet, where six failed on
        bugs the old sheet had, now fixed: (1) an answer, or (2) a failure, landing after the sheet was
        closed and reopened took over the new scan; (3) the photo and (4) the barcode camera,
        allowed only after the sheet was closed, ran on behind it; (5) a code read as the sheet
        closed was looked up anyway; (6) on an ended day the barcode camera refused to
        start for a meal already logged (the lock was asked before the sheet knew it was
        editing). Verified: 663 unit (4 new), 565 browser tests; 53 deliberate
        breakages, 47 caught at first. Four of the six survivors got tests; of the other two,
        one was a redundant line (removed) and one is the End Day lock asked again as the sheet
        opens, which app.js already asks first.
- [x] **3.8** Dashboard and app shell: ring, journal, water, optimistic updates, undo-delete,
      offline queue (now paused mutations), pull to refresh, swipe between tabs
  - [x] **3.8a** Data safety first, no UI moved. (1) Values that described a person but
        were kept per device are per account (`src/data/accountStorage.ts`, the old value
        adopted once): the fast, the streak freeze, the Ollie taps, the timezone already
        sent (a second account's "today" stayed UTC) and the unfinished journal deletes
        (a second account's sign-in used to clear the first one's, whose food then came
        back). (2) Undo, and a refused or failed write, put back only their own change
        (`src/data/undo.ts`): they used to restore the whole earlier list, so a meal
        logged meanwhile vanished. Fixed in the journal, past days, water, the Pantry,
        weight, measurements, routines, the plan, cardio and the PDF archive. (3) Signing
        out with an Undo on screen finishes the delete first; a past day's delete now
        survives a reload too. (4) An achievement's toast waits for a log's Undo instead
        of replacing it. `js/streakFreeze.js` → `src/progress/streakFreeze.ts`. Verified:
        677 unit (14 new), 575 browser tests (10 new); 30 deliberate breakages, 29 caught
        (the other: a second guard against sending a delete twice).
  - [x] **3.8b** The water card and sheet → React. `src/dashboard/water.ts` is the engine (no
        React: adding, deleting, the offline glass, the splash), `WaterCard.tsx` the view.
        js/app.js still holds the day's water and hands it over on every paint. The
        dashboard now loads React at boot (first load 198.7 kB gz plus the React chunk,
        which idle time fetched anyway). Parity first (`e2e/water.spec.ts`), which found
        five old bugs, all fixed: a glass added while the sheet refreshed its list
        vanished; an offline glass the server later refused stayed in the total; a glass
        deleted before it was sent came back with an error; the splash's class stayed on
        the glass for good; the last account's glasses stayed in the page after
        signing out. Verified: 681 unit (4 new), 591 browser tests (16 new); 29 deliberate
        breakages, all caught.
  - [x] **3.8c** The hero → React: the calorie ring and macros, Ollie's status line, End day
        and its recap (`src/dashboard/Hero.tsx`, on the React-free `day.ts`; `js/coach.js` →
        `calorieStatus.ts`). Parity first (`e2e/hero.spec.ts`), which found five old bugs,
        all fixed: over the target the ring still said "kcal left" (a lazy dictionary
        load re-applied the static label); the end-of-day recap ignored "Trim tomorrow"
        and disagreed with the status line; an open macro detail went stale; Enter on the
        status line did nothing until Ollie had been opened once; the last account's
        day stayed in the page after signing out. The unused Ring and MacroBar primitives
        are gone. First load 198.7 → 195.6 kB gz. Verified: 681 unit, 612 browser tests (21
        new); 36 deliberate breakages, all caught (2 first survived and got a test).
  - [x] **3.8d** Today's Journal → React: cards, swipe tray, photos, undo, empty state
        (`src/dashboard/JournalList.tsx`, `journalSwipe.ts`, on the React-free `journal.ts`;
        ~800 lines gone from app.js/ui.js/index.html). Parity first (`e2e/journal.spec.ts`),
        which found seven old bugs, all fixed: a touch the system took away (a call, a
        notification) deleted the meal, and so did a shaky tap (9px, fast); a day-part
        label outlived its last card; deleting a meal broke the other cards' photos in the
        full-screen viewer; a mouse could not open the tray; no card could be reached from
        a keyboard; the last account's meals stayed in the page after signing out. First
        load 195.6 → 191.8 kB gz. Verified: 688 unit, 642 browser tests (30 new); 41
        deliberate breakages, all caught (6 first survived and got a better test).
  - [x] **3.8e** Food logs on their way to the server, pending deletes and the offline queue,
        out of app.js (`src/log/foodLogs.ts`, `src/log/pendingDeletes.ts`,
        `src/data/writeQueue.ts`; app.js −500 lines). Tests first (`e2e/foodLogs.spec.ts`):
        13 of 18 failed on the old code, each a real bug, all fixed. The ones that lost or
        leaked data: a meal logged as the session ended could be saved to the NEXT account;
        any server hiccup (500/503/429) while sending offline meals deleted them; an
        offline meal vanished from the screen after a restart until the next load; a
        meal deleted while waiting came back and was sent anyway. Also: an entry deleted,
        edited or undone before the server had answered failed; a saved meal tapped
        offline was dropped; a double tap sent two deletes; a deleted meal stayed in the
        offline copy; sync news covered an Undo. Verified: 709 unit, 660 browser tests;
        44 deliberate breakages, all caught (7 first survived and got a test).
  - [x] **3.8f** A past day, "From Saved", "Save as…", a saved food's editor and the trust
        badges' explainer → React (`src/log/SmallSheets.tsx` and its stores). Tests first
        (`e2e/smallSheets.spec.ts`): about half failed on the old code. Worst: a saved meal
        from the Pantry's "+ New" that was refused once was logged as today's food on the
        second try. Also fixed: a meal saved but reported as not saved; a second "Save as…"
        during a slow first one did nothing; a save on its way closed whatever form was
        open by then; saving or editing a meal, building a recipe, or logging one serving
        lost its sugar and sodium; a past day opened on another day's numbers; the saved
        list could not be reached from a keyboard, and none of these sheets was a named
        dialog or closed on Escape; a past day and a saved food stayed in the page after
        signing out; the saved food's editor was shifted 40 px to the right. First load 189.2 kB gz. Verified: 713 unit,
        687 browser tests (26 new); 33 deliberate breakages, all caught (1 first survived
        and got a better test).
  - [x] **3.8g** The shell: header, bottom bar, + menu, tab swipe, pull to refresh, in
        `src/shell/`. `app.js` is 2,976 lines (was 4,066). Fixed on the way, each shown on the
        old code first: pull to refresh never worked with a finger (the browser takes the
        pointer over; it uses touch events now); a tab still loading took over one opened
        after it; a tab or the meal suggester whose code failed to load was a dead tap until
        a reload; a screen opened scrolled where the last one was; a second finger moved the
        swipe; the greeting and date never changed while the app stayed open; the name and
        picture stayed in the page after signing out; a + tap right before signing out
        opened the menu over the login screen; the menu was not a named dialog and ignored
        Escape; the open tab was not marked for screen readers. First load 184.9 kB gz.
        Verified: 724 unit, 727 browser tests (40 new); 52 deliberate breakages, 49 caught
        (the other 3 remove a guard that a second one backs up).
- [x] **3.9** Delete `legacy/`, the bridge, and `index.html`'s remaining static markup. Turn
      `checkJs` and full `strict` on.
      Done when: `index.html` is under 10 kB and the first-load transfer is below today's
      273 kB gz.
  - [x] **3.9a** The sign-in screen → React (`src/auth/`; `js/auth.js` and `js/authStage.js`
        deleted), downloaded only by someone signed out. Tests first (`e2e/auth.spec.ts`,
        37): 11 failed on the old code. Fixed: the name and photo given at sign-up were never
        saved (the request was refused every time, silently); a password stayed in the page
        after logging in; a reset link loaded the dashboard behind the new-password form,
        and, depending on the order supabase-js announced it, could skip the form; that form
        came with the login form and Google button around it; an expired link said nothing;
        coming back from Google left its button dead; signing out in the half second after
        signing in left a blank screen; the photo picked at sign-up was covered by its
        placeholder; errors were not announced; a name too long for the profile could be
        typed. First load 176.0 kB gz (184.9), `index.html` 17.7 kB (23.9).
  - [x] **3.9b** The small modules → TypeScript, each in the folder it belongs to: `api.ts`
        (typed from the backend's schema), `data/db.ts`, `data/files.ts` (new: the file storage
        two modules each had a copy of), notifications, the PDF archive, photos, the Pantry's
        tally and photos, charts, dates, the back button and the rest. 23 files left `js/`;
        what is in it now is `app.js`, `ui.js`, `i18n` and its chunks, `pdfExport.js`,
        `pdfFonts.js`, `photoLightbox.js` and `config.js`. Bugs fixed on the way: a Supabase
        outage answered 401 and signed everyone out (now 503); a meal logged offline could wait
        30 s after signing in; notification settings changed before the real ones had loaded
        were saved over them with the defaults; a failed save threw away later changes too;
        another account on the device saw the last one's PDF reports, food suggestions and
        cached AI answers, and kept getting its reminders; an answer cut short passed for an
        empty success; a connection to IndexedDB the browser had closed was never reopened; an
        emoji in a name broke the screen; deleting the account left its photos on the device.
  - [x] **3.9c** `ui.js` → TypeScript (`src/components/`: sheets, toast, undoable delete,
        skeleton, motion, collapsible lists; `src/lib/`: haptics, the number guard; the page
        lock `src/shell/scrollLock.ts`), the meal photo → React (`src/log/PhotoViewer.tsx`,
        downloaded on first open), and the build drops `index.html`'s comments. `js/ui.js`
        and `js/photoLightbox.js` deleted; dead helpers (pill tabs, escapeHtml) gone. Tests
        first: 5 failed on the old code. Fixed: closing a sheet opened over the workout
        logger (cardio) freed the page scrolling under the logger; the meal photo had lost its
        styles in 2.6b and opened unstyled at the bottom of the page; it was not a dialog
        (no name, focus left behind, Tab went to the page under it) and stayed open over the
        sign-in screen; the "Today is Push" banner kept yesterday's routine past midnight and
        the plan stayed in memory after signing out; a toast waiting its turn could appear
        after signing out. `index.html` 17.7 → 3.2 kB gz, first load 175.2 → 159.9 kB gz
        (Phase 3.9's 10 kB / 273 kB targets met; budgets lowered to 10 / 60 / 170).
  - [x] **3.9d** `js/app.js` (2,886 lines) → TypeScript, by what each part does: `src/main.ts`
        is the entry and only connects; `src/data/appState.ts` the state and which day it is;
        `src/app/` rendering, loading, on-demand modules, first run, session, deep links,
        service worker; `src/log/` logging, the manual sheet, food names;
        `src/pantry/library.ts` the saved meals; `src/dashboard/adherence.ts` streak and week.
        `legacyBridge.ts` is now `cacheBridge.ts`. Tests first: each of these failed on the old
        code. Fixed: a refresh still on its way at sign-out showed an error, with Retry, over
        the sign-in screen; past midnight with no connection the app stayed on yesterday for
        good, and one opened offline in the morning logged food to yesterday; "Trim tomorrow"
        did not apply until the app was reopened; a photo added to an entry whose edit was
        given up went to the next entry edited; Ollie's 3D model was never downloaded ahead;
        without the model, or its library, Ollie's answers could not be seen. Two kinds of
        browser test that failed on a busy machine now wait for what they need.
  - [x] **3.9e** The end of `js/`, and every JavaScript file left type-checked (the service
        worker and the scripts included). The PDF report → `src/report/` (what it says,
        `model.ts`, apart from how it is drawn), with jsPDF from npm instead of the CDN: the
        old copy had 11 published vulnerabilities, 2 critical, that `npm audit` could not see
        (`npm run audit:cdn` now watches what is still loaded from there). The translations →
        typed files where a key missing in one language does not compile; 43 unused texts gone,
        and a second API client nothing used. Fixed, each with a test that failed on the old
        code: a notification tapped with the app closed opened the site's root, not the app;
        with another project of the same address open, it went to that one; a new version
        deleted other projects' offline files; the installed app could fail to open offline
        when last seen at another address; "Last 2 days" listed three; a day with only water
        halved the calorie average; cardio and burn-only workouts were missing from the training
        log, and the Workouts card counted all time; letters typed with separate accents lost
        them; one failed download broke export until the app was reopened; a report could be
        saved for whoever signed in while it was made; a food name with `$&` or `{{count}}`
        garbled its message; blocked storage stopped the app from starting; a weekly recap that
        could not be downloaded said nothing.
        Kept on purpose: `cacheBridge.ts` (the state is also the offline copy), and in
        `index.html` the skeletons, sheet shells and banners that must show before any script.
        Verified: 872 unit tests, 22 deliberate breakages all caught, a clean install and
        build with the npm version GitHub uses. First load 162.3 kB gz.
  - [x] **Security pass before the 3.9b-c release** (2026-12-22). Vite 8.3.8 (dev-server RCE).
        Traefik 3.7.11 → 3.7.22: the internet-facing proxy had published request-smuggling
        and routing-bypass holes that no check watched. The backend is now locked in full,
        with hashes (`requirements.in` → `./lock.sh` → `requirements.txt`): the indirect
        packages used to float, so CI could audit versions the server did not run.
        `audit_dependencies.py` replaces bare `pip-audit`: one accepted advisory (Pillow's
        ImageMath, unused, no fix released) that fails the build once a fix exists; it also
        runs weekly. ssh-action pinned to a commit. Telemetry of onnxruntime and
        huggingface_hub off. Python image 3.14.10. Dependabot covers the Dockerfile and
        docker-compose. Browser tests that failed on slow machines fixed. Checked by running
        the real image behind the new Traefik locally.

### Phase 4 — Backend and data (M, parallel)

- [ ] **4.1** Custom domain for the API and the frontend. Update CORS, the CSP `connect-src`
      (S2), `config.js`, Supabase redirect URLs, and the VAPID subject.
- [x] **4.2** Local JWT verification against Supabase's JWKS with a cached key set; keep the
      remote check on account deletion and reset. Key rate limits on user id (S5).
      Done when: authenticated requests no longer appear in Supabase Auth logs and a signed-out
      token is rejected within its lifetime.
      *Done 2026-12-22:* `backend/auth.py`. ES256 against the published keys (kept 10 min; an
      unknown key or another kind of token is still asked about), 0.08 ms instead of a ~74 ms
      round trip per request. Reset and delete ask Supabase itself; a deleted account's other
      devices are refused at once. "Member since" reads the profile's own date (identical for
      all 24 accounts). A session ended elsewhere stays good for up to an hour. 50 tests,
      forgeries included; 15 deliberate faults all caught. *Owed after publishing:* a look at
      the Supabase Auth logs.
- [x] **4.3** Numbered migrations (Supabase CLI or plain numbered files plus a
      `schema_migrations` table). Record what production actually has.
      *Done 2026-12-22:* `sql/migrations/` + `schema_migrations`;
      `sql/rehearse.py` builds everything from nothing in a throwaway Postgres (in CI too) and
      `backend/scripts/check_schema.py` compares production with it. All 23 tables have the
      columns the files say; rules, indexes, policies and functions are compared too.
      Found on the way: `schema.sql` could no longer build an empty project (a column pointed at
      a table created later) nor run twice; and in production `match_nutrition_corpus` answers
      anyone with the public key, and given an account's id would return its saved foods (0003
      closes it). 0001-0003 applied the same day; the function now answers 401. The comparison then
      found production identical but for a default of 3 hearts instead of 4 (nobody affected: the
      code always writes the value). *Owed:* run 0004, which settles that.
- [ ] **4.4** Scheduled `pg_dump` to storage you control; do one test restore.
      *Written 2026-12-22, off until configured:* the `backup` service (nightly, on the server,
      14 days; the repository is public, so nothing goes to GitHub). `backup/rehearse.py` loses a
      database and restores it with the README's commands, in CI too. Privacy and deletion pages
      say that copies outlive a deletion by up to 15 days. *Needs you:* the two `.env` lines in
      `backup/README.md`. *Owed after that:* restore one real copy locally.
- [x] **4.3b** (found 2026-12-22) The nightly cleanup deleted the days' totals along with the
      meals: each deleted meal made the trigger recount its day. `daily_calorie_summary`, meant to
      keep 90 days, never held more than the last 7 since it was added (2026-09-02); that, not
      only D1, is why the profile said "2 days logged" and the recap had no baseline. Migration
      0005; "Reset progress" now empties the totals too. What was lost cannot be recovered.
- [x] **4.5** Retention: decided 2026-12-26, it stays 7 days, to spare the database. The day
      totals keep reaching back 90 days (4.3b), and the streak with them.
- [ ] **4.6** Turnstile on signup (S3): needs a site key from Cloudflare, an account only the owner
      can open. Done 2026-12-22: on its first 24 hours an account gets half of what costs money
      (4 photos, 4 descriptions, 2 corrections). Its age comes from Supabase Auth, not from
      `profiles`, which the user can edit, and is asked for once.
- [x] **4.7** (2026-12-22) `.github/workflows/uptime.yml` asks `/health` every half hour; a failed
      run mails the owner. The server's warnings and errors go to a volume
      (`backend/log_file.py`, 14 days), so a deploy no longer erases them.
- [x] **4.8** (2026-12-22) Every refusal carries a `code` (`backend/errors.py`, 34 of them) and the
      app words it in the user's language (`src/api/errorText.ts`); 70 messages reached a
      Romanian screen in English, and a malformed request as raw JSON.
      `tests/test_error_codes.py` holds both sides to the list.

### Phase 5 — AI cost and reliability (M, parallel, one variable at a time)

- [ ] A2 ceiling reset · [ ] A3 thinking A/B · [ ] A4 complexity routing · [ ] A6 media
      resolution · [ ] A7 caching check · [ ] A8 vision fallback decision · [ ] A9 composite pool

### Phase 6 — Speed on phones, the home screen, habits (M–L)

Planned 2026-12-23 from a scan of the built app at 360 and 412 px with a normal day of
meals, and measurements with the CPU slowed 4×. The ring stays as it is (the owner's call).
Phases 7 and 8 and Turnstile come after this.

Baseline to beat (4× CPU; load on 1.6 Mb/s with 150 ms latency, no service worker):

| What | Today | Measured with the change |
|---|---|---|
| Ring on screen, first ever visit | 3.4 s | 2.9 s with React's chunk preloaded and the heavy prefetches held back. Preloading ALONE made it worse (5.7 s): both or neither |
| Slow frames (over 25 ms) while the + menu / Settings open | 14–22 / 16–21 of about 43 | 0 / 0–2 of 55 without the blur. Headless paints blur on the CPU, so a real phone gains less; check on one |
| Main stylesheet used by the home screen | 9% of 308 kB | — |
| supabase-js used (only sign-in is) | 13% of 203 kB | — |
| Ollie's model + viewer fetched while the home screen is still loading | 678 kB | — |
| Tab switches | 6–12 ms, no slow frame | nothing to do |

**6A — Speed.** Corrected 2026-12-23 after the owner's answer (the blur behind sheets and the
water capsule stay) and a second round of measurements (412×915 at 3.5×, 2× CPU unless said):

| Finding | Numbers |
|---|---|
| What makes a sheet stutter is not its own blur but the page's cards and the bottom bar re-blurring underneath it | Calories tile: 22 slow frames of 27; page blur off while a sheet is open: 0–1 of 43, sheet and scrim blur untouched. Cards alone or bar alone is not enough |
| Nobody can see that change | behind an open sheet at most 3 of 255 per pixel (dark). Taking the cards' blur off for good IS visible in dark (3–9% of pixels), so that is not the plan |
| Weight is heavier than its neighbours because every row ever logged is laid out behind a list that shows three | 1,318 elements against 130; style work on opening 242 ms against 55 (6× CPU), 76 with six rows each. The September fix only stopped them being rebuilt |
| Milestones row: a finger that starts on it cannot scroll the page | 0 of 150 px moved. `touch-action: pan-x`; the same rule is on the past weeks, the analytics stats and Ready now |
| Not memory, not the cache | heap 10.7 → 10.9 MB and a constant number of elements over 24 rounds of every screen; the shell cache is capped at 150 files, pictures at 220 |
| Slow scrolling | NOT reproduced (0–1 slow frames of 109). This rig has no phone graphics chip: needs 6.4 |

- [x] **6.1** Sheets: their blur stays; the cards and the bar under them stop blurring while
      anything is open in front of the page (`.app.no-scroll` in style.css). `saturate()` is
      kept: without it 3–9% of the dark page changed colour as a sheet opened, with it at most
      1.3%, and the filter's layer is never dropped and rebuilt. The bar gets the page's colour
      under its tint, or the text it sits on showed through sharper for a moment. Slow frames
      per opening, 2× CPU: Settings 10–12 of 31 → 0–2 of 35, Calories 18–20 of 24 → 0 of 32,
      Weight 17–19 of 24 → 0–1 of 32. The small badges on recipe photos were measured too: no
      difference, left alone.
- [x] **6.2** Weight sheet: folded, the rows past the third are not laid out (`.tucked`, set by
      `collapsibleList.ts`; every "show more" list on Progress gets it). While folding they stay
      until they have slid out of sight.
- [x] **6.3** Rows that scroll sideways let the page scroll up and down: `touch-action: pan-x
      pan-y` on the four that had `pan-x` alone. `e2e/sideways.spec.ts` drags a finger over
      each: up or down, and sideways at a slight slant.
      - Follow-up, found by the owner on his phone: from Today's Journal the page did not
        scroll, empty or with two foods, nor up from a long list at its start, and an empty one
        could not be swiped to the next screen. A scroller with `overscroll-behavior: contain`
        holds the finger even when it has nothing to scroll, and does not take `touch-action`
        over from the screen. Repaired there and in the recipe builder's list of meals; no other
        inner list has it. A swipe that starts between two cards still changes nothing.
- [ ] **6.4** The owner's S24 Ultra on a cable: frames while scrolling and opening, before and
      after. It draws up to 120 times a second, so a frame has 8 ms, not 16. What scrolling
      needs is decided from that, not from this rig.
- [x] **6.5** First open. On a phone line (150 ms, 1.6 Mbit/s, 4× CPU, Romanian, three runs each,
      within 30 ms of each other) the ring is on screen after **2.55 s instead of 3.46**, with
      364 kB downloaded before it instead of 516.
      - React and the home screen's files are named in `index.html` by the build
        (`scripts/first-screen.mjs`), with a head start for the two servers. A renamed file
        fails the build.
      - The other screens wait until the home screen is drawn, then load one after another
        (`warmUp()` in `src/app/load.ts`): adding food, Progress, Discover, Pantry, Train, and
        Ollie last. His model and its viewer (678 kB) are left out on a slow line or with data
        saving on; there he is downloaded when he is opened.
      - Signing in is `@supabase/auth-js` 2.110.8 inside the app (21 kB) instead of the whole
        library from a CDN. Every request of every sign-in route was recorded before and after:
        the same, but for the library's name. The session keeps its place on the device, so
        nobody is signed out; renewing one that ran out is now tested.
      - The fonts are the app's own (`css/fonts/`, made by `design/fonts/make_fonts.py`): 83 kB
        for a Romanian instead of 265, and with no connection too. Measured on all 1,806 texts of
        the app: without ă ș ț the widths agree to 0.12 px on the longest; with them up to 2 px,
        because the letter and its neighbours now come from one file and are spaced as a pair.
        Cyrillic and Greek fall back to the phone's font.
      - Nothing is asked of Google any more, and of the CDN only the 3D viewer.
      - The size budget now counts all of it, React and fonts included: 349 kB of 365.
      - Left for later: on a second visit the ring still waits for the server, though today's
        copy is on the device. Showing it at once and correcting it underneath is a change in
        what people see, so it is decided with 6B.
- [x] **6.6** Styles per screen. `css/style.css` is what the home screen needs and what all
      screens share (15 kB of the 55, compressed); `css/screens.css` is the rest, downloaded with
      the first other screen (`src/app/screenStyles.ts`, `styled()`).
      - Same phone line as 6.5: the ring after **2.40 s instead of 2.54**, 327 kB before it instead
        of 364. An early estimate said the first picture could come at 1.8 s; it was wrong (that
        test handed over the small file without the slow line), it comes at 2.35 s (was 2.47).
        The sign-in screen of a new visitor: 2.72 s against 2.65, since its styles are now asked
        for after `main.js`.
      - Two files, not one per screen: of two rules that weigh the same the later wins, so every
        cut is an order that has to be proved. Checked: all 10,939 declarations of the build are
        there, once; none of the pairs whose order changed meets on one element, over 17,600
        kinds of element recorded during the whole browser suite; every property of every element
        on 26 screens and sheets, plus the onboarding, compared with the version before in dark,
        light, AMOLED and at desktop width.
      - Kept by tests: the home screen is complete without the second file and nothing on it
        changes when it arrives; a failed download says so and the next tap tries again; no
        screen can be loaded around `styled()`.
- [x] **6.7** What moves by itself comes to rest. Measured with nobody touching the page: the
      screen was drawn again 60 times a second, always. The processor hardly notices (1%), the
      drawing does, because the + button's glow sits in the blurred bottom bar.
      - Ollie's breathing and blink, the + glow, a running fast's dot, and on Progress Ollie and
        today's cell play for 8 s, then stop between two rounds, where nothing jumps
        (`src/shell/rest.ts`). Another screen, a closed sheet or coming back to the app wakes them.
      - Under a sheet everything endless on the page holds still, water included: each frame of
        it had the sheet's blur computed again.
      - Drawing time per second at rest (this rig draws in software, so only the ratio counts):
        under a sheet 976 → 0 ms, Progress 952 → 0, home scrolled down 737 → 190. Home at its
        top stays near 800: the capsule there lies just above the blurred bar, and the water does
        not rest while it is on screen. To look at with the new layout (6.8).
      - Asked for less motion, endless animations froze at a random point and still drew. They
        now play once and end.

**6B — Home screen.**
- [x] **6.8** Layout. The ring is as it was. At 412×860, in Romanian, the water and Ollie's three
      lines are now whole above the bottom bar; before, the bar cut the water in half. Built and
      tested, shown to the owner before anything is published.
      - Macros two by two: the figure larger, the name above it, the bar below. A tap opens that
        macro's foods across the whole width under its pair, one macro at a time. No name or
        figure is cut at 320 px, four-digit ones included.
      - The hourglass is in the header only while a fast runs. A fast is started from the + menu,
        also on a day that was ended.
      - The water comes right after the ring, before Ollie's words, and the three cards there
        keep `saturate()` but have no blur radius. Both are for speed and only work together: a
        blur is computed again when anything moves within its reach, so the water woke the card
        beside it and that card the bottom bar. Drawing per second at rest, same build and page:
        632 ms with the blur → about 210 without (this rig draws in software, only the ratio
        counts). Moving the water alone changed nothing (707). At rest no pixel differs by more
        than 3 of 255; scrolled, with the ring's card half off the top, up to 13 in dark.
      - Tried and dropped: holding the water still when it is scrolled out of sight. On a phone
        the page is too short for that to happen.
      - Worth measuring at 6.4: the other screens' cards blur too, over the same gradient.
- [x] **6.9** Names under the tab icons: Acasă, Progres, Rețete, Sală (Home, Progress, Recipes,
      Train). Tried in August and taken out after a day: "Descoperă" is 55 px wide in a 53–58 px
      column on small phones, so it was cut to dots.
      - Now they are measured on the phone itself (`src/shell/tabNames.ts`): all of them whole, or
        none. It is measured again when the font arrives, the language changes or the text size
        does, and hidden names leave the bar exactly as it was.
      - 11 px, medium weight. Romanian fits from 280 px up (a folded phone's outer screen), and at
        320 px still with text 15% larger. English fits from 320 px; at 280 "Progress" does not,
        so none show.
      - Found on the way at 280 px: "Carbohidrați", the greeting and four-digit macros were cut to
        dots. Fixed for screens up to 300 px.
      - The old names in the tips, a notification and a challenge now match the tabs.
      - The page's text seen sharp through the bar in our test pictures is the test browser's own
        (it draws without a graphics card). Drawn by one, the blur melts it completely.
- [x] **6.9b** Found while testing 6.9: opened with no connection more than an hour after the last
      use, the app turned a spinner for up to half a minute, then showed the sign-in screen and
      deleted the copy of the day, the saved meals' photos and their order from the phone. A
      Supabase session runs out after an hour, and the library says "nobody is signed in" both
      when that is so and when it could not ask. Nothing logged offline was lost (the queue is
      kept per account). Our tests used a session of a day, which hid it; now it is an hour.
      - Whoever the phone remembers is let in at once (`src/auth/remembered.ts`); only a refusal
        by Supabase signs out. The first opening of each day no longer waits for the renewal
        before the home screen appears, connection or not.
      - A request waits at most 8 s for a renewal, and not at all when the phone is offline.
- [x] **6.10** "Log again" (`src/dashboard/logAgain.ts`, `LogAgainRow.tsx`): up to eight of the
      user's own foods in a row above the journal, with their photo if there is one. One tap logs,
      Undo takes it back. No AI, no request before the tap, works offline.
      - Ranked by how often and at what hour (7 days of logs, the saved meals, this device's
        count of their uses); what was eaten in the last three hours goes last. A food logged for
        the first time today is not offered yet. Not there with nothing to offer, or once the
        day is ended.
      - The order changes only while nobody is reaching for it: behind another screen, or when
        the app comes back.
      - Names are cut after two lines at a word, never with dots.
      - Its tests found that the first food of the day moved the row by up to 180 px (an empty
        journal is taller than one card), and the second of two quick taps could open the coach.
        `holdStill.ts` keeps what was tapped where it is.
- [x] **6.11** Ollie on the home screen (`src/dashboard/OllieSays.tsx`, `ollie.ts`): the 2D one
      stands beside a bubble with the status line in it, where the banner was. A tap opens the
      coach. The header's Ollie button and its dot are gone.
      - He eats what is logged, drinks the water, hops for a workout, ducks when something is
        taken back, and cheers for the food or the glass that meets the protein or water goal
        (only that one, not the next). For a few seconds he says something about it, then the
        status line is back. What was done on another screen is answered on return, for 5 minutes.
      - His face follows the status line, never his hearts: nobody opens the app to a sick owl.
        He sleeps once the day is ended.
      - What he says gets the room the status line already takes; if it does not fit he says
        something shorter, or nothing. Nothing under him moves (tested at 412, 360, 320, 280 px).
      - Nothing about him moves for ever: drawing at rest measured the same as before him
        (home 65 and 95 ms per second before, 63 and 90 after).
      - The status line is read out by screen readers now; it was hidden behind "Open Ollie".
- [ ] **6.12** The water leans when the phone is tilted. Only if 6.4 shows room for it; off
      with reduced motion.

**6C — Habits.** Rules: no guilt, nothing for eating far under target, every reminder can be
turned off.
- [x] **6.13** Streak past 7 days, from `daily_calorie_summary` (kept 90 days; the meals still go
      after 7). One rule, in `backend/services/streak_service.py` and
      `frontend/src/dashboard/streak.ts`, held together by the parity fixture.
      - There were four, and they disagreed: Progress and the weekly recap on the server, Ollie and
        Settings in the app, and Progress in the app with a freeze kept on the device. Two of them
        showed 0 from breakfast until the evening.
      - Today counts once it is on target and never breaks anything before it is over. One missed
        day is bridged (not counted) if the last one was at least a week away. It is worked out
        from the days, so nothing is stored and every device agrees; the device's freeze is gone.
      - A past day is judged by the target it had, in the streak, on Progress and in the recap: a
        new target no longer turns last week into misses.
      - Shown beside the date on the home screen from three days on. One that ended is not
        mentioned. It works offline and moves with the meal.
      - Badges go by the longest one in 90 days, so a missed day takes none back. New: 14 and 30
        days. The two old ones said "log food"; they need the calorie target, and say so now.
      - Found on the way: the week's spoken summary called a day under the target "over target";
        at 280 px the consistency score ran under the ⓘ.
      - Open: a streak cannot pass 90 days (decide with 4.5). A day eaten to a "Trim tomorrow"
        target can count as missed, because the table keeps the daily one (a migration). The
        reminders' "keep our streak alive" is guilt: rewrite in 6.15.
- [x] **6.14** End of day: what went well, tomorrow's target, one tap. Comeback after three or
      more days: "Welcome back", one action, nothing about what was missed.
      - The summary opens with up to three things that went well (`src/dashboard/closing.ts`),
        then the day's figures, then tomorrow's target ("Trim tomorrow" included), above the
        button. It used to repeat the status line, which told someone over on a cut off on the way
        to bed, and someone far under that there was "plenty of room". What did not go well is
        only in the figures; eating far under is never praised.
      - After it, Ollie says tomorrow's target instead of explaining the lock. The button stands
        out from 20:00, once there is food in the day.
      - Back after three days without food (`comeback.ts`): Ollie's line, and a tap on it opens the
        + menu until something is logged. Not for someone who has opened the app meanwhile: they
        would be welcomed back every day. That is noted per account on the device.
      - Found on the way: the summary's figures ran out of the sheet at 320 px and under; they are
        a line each now. Three browser tests depended on how slow the machine was.
- [x] **6.15** Reminders at the user's own meal times (median per meal, from 7 days of logs),
      two a day at most (five kinds could add up on a Sunday); "+250 ml" on the water reminder
      itself, through a signed single-use link. No migration.
      - Usual times come from three parts of the day, each needing 3 of the last 7 days, half an
        hour of grace, moved before the quiet hours if need be. Real use is often the whole day
        written down at once, at nine or ten in the evening: they are not asked about lunch. With
        no habit yet: 14:00, if the day is empty.
      - The daily reminder and the recap come when the user said and are counted first; Ollie has
        what is left of two. Someone who asked for one every hour still gets it.
      - Nothing after "End day"; nothing about water to those who do not count it, or are at half
        by 15:00; no dinner idea before something is logged, or once dinner is; none of it to
        someone who has logged nothing all week.
      - The copy no longer speaks of streaks to lose or being behind, and is true whether or not
        the user has logged (the daily one said "I haven't seen today's meals" to those who had).
      - The recap judges each day by the target it had (6.13), says the count only when it is a
        good one, and is not sent for an empty week.
      - "+250 ml": `backend/services/water_link.py`. The link is an HMAC keyed from the push
        private key, good for 12 hours; the glass's id is in it, so the primary key makes it
        single-use. The one route that writes without a session: `POST /water/quick`.
      - Found on the way: a reminder the database could not note was sent again every two minutes;
        "had lunch?" could arrive the next morning on a phone that had been off.
      - Also: the first run promised "one reminder, nothing else" while the smart ones and the
        recap came on with it; it now says so. In Settings the clock in the time fields was black
        on dark, and under 340 px "22:00" was cut to "22".
      - Checked: 1,222 backend tests, 964 unit, 890 in the browser; the real worker in Chrome (a
        push delivered, the button tapped); a day rehearsed on production data, read-only.
- [x] **6.16** Long-press shortcuts on the app icon (Scan, Water); sharing a photo from the
      gallery straight to the scan; the weekly recap as an image to share.
      - `public/manifest.json`: two shortcuts (`?view=scan`, `?view=water`), named in Romanian on
        Chrome 148+ (`name_localized`). Water opens the amounts: an address that wrote by itself
        could be a link in a message. Pictures: `design/shortcuts/`.
      - `share_target`: the service worker takes the photo (`handleShare`), the app picks it up
        once (`src/log/sharedPhoto.ts`) and waits for "Analyze": it is one of the day's scans.
        Shared while signed out, it is there after signing in; signing out deletes it.
      - The picture (`src/recap/shareCard.ts`, `shareImage.ts`): 1080x1920, only what went well,
        never calories, weight or a name. None for a quiet week.
      - An installed app takes up the new manifest by itself, a day or two after the update.
      - Android and desktop Chrome only: iOS has neither shortcuts nor share targets for web apps.
- [x] **6.17** (2026-12-26) Protein past its target was red with a warning while Ollie praised it.
      It is an "at least" target, as Progress already had it: from the target on, the figure is in
      protein's own green with a check, like fiber (`BONUS_MACROS` in `src/dashboard/day.ts`).
      Fiber's check now also comes on reaching the target, not only past it.

**6D — Ollie, new (later, with the owner).** Blender through an MCP bridge, or a 2D character.
Whatever is chosen: under 460 kB (today's model), and the clips the code already plays.

Not worth doing now: replacing React with Preact (saves download, risks every screen), the
React Compiler (renders are not what is slow), leaderboards, taking more hearts away.

### Phase 7 — Play Store (M)

- [ ] **7.1** Play Console account ($25 once). Health apps declaration, data safety form,
      content rating. Privacy policy, data deletion page and in-app account deletion already
      exist.
- [ ] **7.2** Manifest: `id`, screenshots, split `any` and `maskable` icons, a monochrome
      layer for Android themed icons, shortcuts ("Scan", "Add water").
- [ ] **7.3** Build the TWA with Bubblewrap or PWABuilder. `/.well-known/assetlinks.json` on
      the custom domain (needs 4.1).
- [ ] **7.4** Verify inside the TWA: Google sign-in, camera and barcode, push, back button,
      offline start, safe-area insets.
- [ ] **7.5** Closed test: 12 testers opted in for 14 consecutive days (researched), then apply
      for production.
- [ ] iOS stays an installable PWA for now.

### Phase 8 — Rebrand (S–M)

- [ ] Final name check: Play Store, App Store, EUIPO/TMview, domain
- [ ] Logo, adaptive icon set, splash, notification badge
- [ ] Rename in manifest, titles, legal pages, push copy, storage keys left as they are
      (renaming `ironlog_*` keys would sign everyone out of their local state)
- [ ] A short landing page for the domain root; today the URL opens straight on a login form

---

## 9. UI and layout

Measured on 375×812, light theme.

| # | Observation | Proposal |
|---|---|---|
| L1 | The ring and macro bars take 466 px, 57% of the screen. The journal, the thing users act on most, starts at about 850 px and is never visible on open | Compact hero: ring about 200 px beside a 2×2 macro grid. Collapse it into a slim sticky bar on scroll. Target: first two journal rows visible on open |
| L2 | The water card sits between the status banner and the journal | Turn it into one compact row with the +250 ml action, below the journal's first rows or inside the hero |
| L3 | Empty journal has no action | Primary "Scan my first meal", secondary "Describe it" (Phase 0.7) |
| L4 | Repeat meals take the same path as new ones | A "Log again" row under the hero: favourites and recents ordered by time of day, one tap to log, undo toast. Also the cheapest AI saving available |
| L5 | Bottom nav shows four icons and a FAB with no visible labels | Add labels. Icon-only navigation is the least discoverable pattern for new users |
| L6 | Pantry is reachable only through the + sheet | Keep four tabs, and surface Pantry through L4 and a "See all" link |
| L7 | The header carries three round buttons: Ollie, fasting timer, settings | Fasting is a niche feature in the most valuable spot. Show it in the header only while a fast is running; otherwise move it into the + sheet |
| L8 | Ollie lives behind a button, so his reactions to a log are mostly unseen | A small 2D Ollie in the dashboard hero that reacts when food or water is logged; the 3D scene stays in the coach sheet |
| L9 | Targets and the calculator are inside the Settings accordion | Tapping the ring opens "Goals and targets" as its own screen |
| L10 | Settings is one long sheet with 21 inputs and 33 buttons | Split into Profile, Goals, Notifications, App, Data when it moves to React |
| L11 | For a lapsed user the Progress hero shows "0", a sleeping Ollie and empty space | A welcome-back state with one action (section 11) |
| L12 | At 1280 px the app is a 620 px phone column; only three `min-width` rules exist | Two columns from 1024 px (summary left, journal right). Low priority |
| L13 | At 320 px the greeting wraps and the date truncates | Shorten the date format below 360 px |

---

## 10. Onboarding redesign

**Today (read).** A 17-step coach-mark tour auto-plays over an empty dashboard. One step is
interactive (water). It visits Settings, theme and PDF export before the user has logged
anything, and it reaches the target calculator at step 14.

**Principle.** Research is consistent that in-context, do-it-yourself onboarding beats upfront
tours, and that finishing onboarding in the first session is the strongest predictor of
staying (researched, directional). So the new flow has the user set a goal and log one real
meal, and teaches everything else at the moment it is first needed.

**Flow — "First five minutes"**

1. **Hello.** One screen, Ollie, one sentence, language already matched to the device.
2. **Goal.** Cut, maintain or build. One tap.
3. **About you.** Sex, age, height, weight, activity. The ring fills to the calculated target as
   the fields are completed, with the option to type a target instead.
4. **Your first log, for real.** "What did you last eat?" Type it or take a photo. This is a
   real AI call and the review sheet teaches the one correction that matters: the portion
   weight and the palm/fist/bowl chips. If AI is unavailable or the user is offline, six
   common foods are offered as chips instead.
5. **Payoff.** The ring moves, Ollie eats, a short celebration, and the day's remaining
   numbers are shown.
6. **Reminder.** Only now, after value, ask for notification permission, with a preview of the
   actual reminder and a time picker. Declining is a normal path.
7. **Dashboard with a three-item checklist** in place of the tour: log water, save a favourite,
   say hi to Ollie. The card disappears when complete.

After that, one tooltip the first time each of Progress, Discover and Train is opened. The
replay entry in Settings becomes "Show tips again".

**Rules.** Skippable at every step. Resumable if the app is closed. An existing account on a
new device goes straight to the dashboard. The first log counts against the daily quota like
any other.

**Measure.** Activation is a first food log in the first session; then day-1 and day-7 return.
Both can be computed from `profiles.created_at` and `daily_calorie_summary` with no new
tracking.

---

## 11. Engagement and retention

You asked for "addictive". For an app that people use to manage eating, the plan aims for
habit-forming and stops short of pressure: no shaming, no punishment for eating under target,
quiet hours respected, and every reminder can be turned off. The app already has Momentum,
milestones, streak freeze, Ollie's hearts, the weekly challenge, the Sunday check-in and the
weekly recap. The work is to tighten the loop, not to add more systems.

| Stage | Today | Change |
|---|---|---|
| Trigger | Fixed-time or interval reminder; 14:00 food and 15:00 water nudges | Learn each user's usual meal times from their own logs and nudge shortly after a missed one. One "keep your momentum" nudge in the evening, only when the day would otherwise count as missed |
| Action | Every log goes through the + sheet | "Log again" in one tap (L4). Home-screen shortcuts for Scan and Water (Phase 7.2) |
| Reward | Ring animation; Ollie reacts inside a closed sheet; confetti on milestones | Ollie reacts on the dashboard (L8). Light haptic on Android. Macro bars that visibly "click" full. Varied lines, which already exist |
| Investment | Saved meals, routines, custom foods; history capped at 7 days | Longer history (D1). Cosmetic unlocks for Ollie earned through milestones. A weekly recap card that can be saved as an image |

Further items:

- [ ] **Close the day.** "End day" becomes a short summary: what went well, tomorrow's target,
      one tap to finish. A natural daily endpoint is a stronger habit cue than a streak number.
- [ ] **Comeback.** After three or more days away: "Welcome back", yesterday's slate cleared,
      one action. Returning after a lapse matters more than never lapsing (researched).
- [ ] **First-week arc.** Seven small goals across the first seven days, each one introducing
      a feature. A seven-day run is the point where Duolingo reports loss aversion taking hold
      (researched, secondhand). It needs the streak cap lifted first.
- [ ] **Guardrail.** Never reward being far under the calorie target. The coach prompt's safety
      rules stay as they are.

---

## 12. Branding

### 12.1 Why rename (researched)

Store search for "Iron Log" returns IRONLOG Gym Tracker, IronLog: PR Tracker, two separate
IronLog — Workout Tracker apps and IronLog weight lifting log. All are lifting logs. The name
both collides and describes the smaller half of this product.

Also relevant: an AI calorie tracker called **Hoot** already uses an owl mascot, and "Ollie
Calorie Journal" and a coach named "Olie" exist. Ollie is worth keeping as the in-app
companion, since users know him and the 3D work is done, but the owl should not be the name
or the app icon.

### 12.2 Name candidates

Checked by web search only. None is cleared until Phase 8's store, trademark and domain check.

| Name | Idea | Search result | Verdict |
|---|---|---|---|
| **Vatra** | Romanian for hearth: where food is made, and the ember colour the app already uses | No app in the category found | **Recommended.** Short, easy in Romanian, English and German, has a real story. It is a common Romanian word, so trademark protection will be narrower |
| **Fier** | Romanian for iron, keeps the heritage; reads like "fire" in English and means "proud" in French | No category app found; a "Simply-Fier" meal app exists | Strong second. English speakers may mispronounce it |
| **Macrowl** | Macro + owl | No results at all | Unique and searchable, but leans on the owl, which Hoot already owns in this category |
| Macra | Romanian "macră", lean | **Taken**: "Macra: AI Calorie" | Rejected |
| Kcalm | kcal + calm | **Taken** twice | Rejected |
| Platewise | — | Concept project only, but the "Plate…" space is crowded | Rejected |

Suggested full title for stores: **Vatra — Macro & Strength Tracker**.

### 12.3 Logo directions

The current icon is a prototype. Three directions, all built from things already in the app:

1. **Ember ring (recommended).** The calorie ring is the app's signature. An open ring, about
   270°, in the ember gradient, with the gap at the lower right closed by a small flame-shaped
   tick, echoing the pace tick on the real ring. Reads as progress and as a glowing hearth.
2. **Hearth V.** A "V" drawn as two strokes rising from one point like a flame base, on a short
   three-segment bar in the protein, carb and fat colours.
3. **Ollie's eye.** Two concentric rings as one owl eye. Use it only as a secondary mark for
   Ollie, for the reason in 12.1.

Requirements whichever is chosen: legible at 48 px; an adaptive icon with the mark inside the
66% safe zone; a single-colour version for the notification badge and Android themed icons;
light and dark variants; one ember hue, not a new palette.

---

## 13. Live testing protocol

Run for every ticked box that changes the frontend.

**Setup.** Backend locally with `BACKGROUND_JOBS_ENABLED=false`, `API_BASE_URL` pointed at it
temporarily and reverted before commit, service worker unregistered and caches cleared.
`.claude/launch.json` (added this session, uncommitted) starts both servers.

**Matrix.** Widths 320, 360, 375, 412, 768, 1280 · light, dark, AMOLED · English and
Romanian · signed out, new account, account with data, offline.

**Checks.**

- [ ] No horizontal overflow: no visible element's right edge beyond the viewport without a
      clipping ancestor (the script used in this audit)
- [ ] No interactive element under 44×44 px
- [ ] Console clean; exactly one request per endpoint on boot; no failed requests
- [ ] Each sheet opens, traps focus, closes on back, restores scroll
- [ ] Add, edit, delete and undo for food and water, online and offline, then reconnect
- [ ] Reload mid-form restores the draft
- [ ] Light and dark screenshots compared against the previous build

**Performance, on the production build only (`npm run preview`).**

- [ ] Lighthouse mobile: record LCP, TBT and CLS as the baseline before Phase 2, then hold or
      improve
- [ ] DevTools Performance with 4× CPU throttle: scroll each tab, open and close a sheet, swipe
      between tabs; no frame over 16.7 ms attributable to layout
- [ ] One real mid-range Android phone through `chrome://inspect`
- [ ] Bundle budget enforced in CI

**Still owed from this audit:** the Chrome pass on production, dark and AMOLED, English, a real
device, and the write flows.

---

## 14. Decisions needed from you

1. **Ship Phase 0 to `main` now, or keep everything on the branch?** I recommend shipping it.
   The double boot costs you Supabase requests on every app open today.
2. **Log retention.** Keep 7 days, or extend (I suggest 400 days, which fits the free tier for
   up to roughly 100 active users, then needs Supabase Pro at $25 a month)?
   *Decided 2026-12-26: 7 days.*
3. **Name.** Vatra, Fier, Macrowl, or keep Iron Log.
4. **Mistral vision fallback.** Remove it (my recommendation) or keep it with the warning note.
5. **Frontend error visibility.** Sentry stays off per your earlier decision. Options: a
   `POST /client-errors` endpoint writing to a persistent log volume, or reconsider Sentry's
   free tier for the frontend only.
6. **Monetisation.** At 1,000 active users AI alone is about $1,400 a month from January
   (estimate). Decide before the Play Store launch whether there will be a paid tier, since
   Play requires its own billing for digital goods.
7. **Custom domain.** Needed for S1 and the Play Store. About €10–15 a year.

---

## 15. Running costs

| Item | Now | Notes |
|---|---|---|
| Hetzner VPS | about €4–6 / month | Prices rose on 2026-06-15 for new orders; existing servers keep their price (researched). Small cost-optimised plans have had limited availability, so do not delete and recreate the server |
| Supabase | $0 | Free plan: 500 MB database, 50,000 monthly users, pauses after 7 idle days (researched). Pro is $25 / month |
| GitHub Pages + Actions | $0 | |
| Groq and Mistral free tiers | $0 | Coach, suggestions, recap |
| Gemini | about $7 / month if roughly 10 of today's users log 3 AI meals a day (estimate), doubling in January | The only cost that scales; see 5.3. Your Google billing page has the real figure |
| Domain | about €1 / month | New |
| Play Console | $25 once | New |

Keeping it low: A1–A5 before January, "Log again" to move repeat meals off the AI path,
Turnstile to stop quota abuse, and no new paid service anywhere in this plan.

---

## 16. Sources

Pricing and policy (third-party summaries unless marked official):
[Gemini pricing overview](https://www.morphllm.com/gemini-api-pricing) ·
[Gemini rates that double](https://www.maximem.ai/blog/gemini-api-pricing-2026) ·
[Gemini media resolution (official)](https://ai.google.dev/gemini-api/docs/media-resolution?hl=en) ·
[Play testing requirement (official)](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en) ·
[Hetzner 2026 price increase](https://findstack.com/resources/hetzner-price-increase-2026) ·
[Supabase pricing (official)](https://supabase.com/pricing.md) ·
[Supabase billing FAQ (official)](https://supabase.com/docs/guides/platform/billing-faq)

Architecture:
[TanStack Query persistQueryClient (official)](https://tanstack.com/query/latest/docs/framework/react/plugins/persistQueryClient) ·
[Supabase JWT signing keys (official)](https://supabase.com/docs/guides/auth/signing-keys) ·
[Supabase JWTs (official)](https://supabase.com/docs/guides/auth/jwts.md) ·
[Framework migration patterns](https://stevekinney.com/courses/enterprise-ui/framework-migration-patterns) ·
[Migrating JS to TypeScript](https://stevekinney.com/courses/react-typescript/migrating-javascript-to-typescript) ·
[Legacy HTML to React + Vite + TS case study](https://dev.to/agent_paaru/from-legacy-html-to-reactvitets-how-i-migrated-a-10-screen-home-dashboard-without-breaking-it-40ge) ·
[Shipping a PWA to Play as a TWA](https://dev.to/markusbnet/how-i-shipped-my-pwa-to-google-play-as-a-twa-and-what-actually-went-wrong-392j) ·
[TWA checklist 2026](https://spacenexus.us/blog/play-store-launch-checklist-pwa-twa-android) ·
[Bubblewrap guide](https://www.thinktecture.com/en/pwa/twa-bubblewrap)

Product and design:
[Onboarding patterns](https://www.appcues.com/blog/user-onboarding-guide) ·
[Onboarding trends 2026](https://screensdesign.com/articles/app-onboarding-trends-2026/) ·
[90-day retention across calorie trackers](https://nutrient-metrics.com/en/guides/90-day-retention-tracker-field-study/) ·
[Health app retention benchmarks](https://lifecyclearchitect.com/benchmarks/health-wellness-retention-rate-benchmarks/) ·
[How the Duolingo streak builds habit (official)](https://blog.duolingo.com/how-duolingo-streak-builds-habit) ·
[React Bits vs Aceternity vs Magic UI](https://www.pkgpulse.com/guides/react-bits-vs-aceternity-magic-ui-2026) ·
[Liquid glass components on 21st.dev](https://21st.dev/community/components/explore/liquid-glass-components) ·
[Motion performance guide](https://www.mintlify.com/motiondivision/motion/guides/performance)

Naming:
[IRONLOG Gym Tracker](https://mwm.ai/apps/ironlog-gym-tracker/6770292200) ·
[IronLog: PR Tracker](https://apps.apple.com/app/id6759731114) ·
[IronLog — Workout Tracker](https://apps.apple.com/us/app/id6761951260) ·
[Macra: AI Calorie](https://apps.apple.com/us/app/-/id6463771067) ·
[KCALM](https://apps.apple.com/app/kcalm/id6747867349) ·
[Hoot: AI Calorie Tracker](https://mwm.ai/apps/hoot-ai-calorie-tracker/6747111753) ·
[Ollie Calorie Journal](https://www.producthunt.com/products/ollie-calorie-journal)

**Design inspiration note.** The searches for Framer templates and GetLayers returned nothing
I could verify, so they are not cited. Use them as mood boards for the landing page, not as a
code source: a Framer template is a marketing site, not an app shell. For in-app components,
the copy-paste libraries above (React Bits, Magic UI, the 21st.dev glass sets) fit the planned
stack; check each one's licence and maintenance first. From my own knowledge rather than this
session's research: Mobbin is the usual reference for real app flows, and Rive would let a 2D
Ollie react on the dashboard for a fraction of the 458 kB 3D model.
