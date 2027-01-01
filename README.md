<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:8E75B2,50:FA520F,100:F55036&height=200&section=header&text=Iron%20Log&fontSize=70&fontColor=ffffff&fontAlignY=40&animation=fadeIn" width="100%" alt="Iron Log" />

<img src="https://readme-typing-svg.demolab.com/?font=Fira+Code&weight=600&size=20&duration=3200&pause=900&color=FA520F&center=true&vCenter=true&width=680&lines=Snap+a+photo.+Get+instant+macros.;Glassmorphism+UI+that+runs+at+native+frame+rates.;Meet+Ollie+%E2%80%94+he+lives+on+how+well+you+actually+eat.;React+%2B+TypeScript%2C+the+first+screen+under+330+kB." alt="Iron Log" />

**Precision hypertrophy and macro tracking that removes the busywork.**

Snap a photo of your plate and get calories, protein, carbs, fats, fiber, sugar, and sodium back
in seconds — per ingredient, not just one number for the whole plate. No food database to search,
no barcode required.

[![Python](https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white)](#%EF%B8%8F-tech-stack)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](#%EF%B8%8F-tech-stack)
[![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](#%EF%B8%8F-tech-stack)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](#%EF%B8%8F-tech-stack)
[![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](#%EF%B8%8F-tech-stack)
[![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)](#%EF%B8%8F-tech-stack)
[![Google Gemini](https://img.shields.io/badge/Google_Gemini-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white)](#-the-ai-pipeline)
[![Mistral AI](https://img.shields.io/badge/Mistral_AI-FA520F?style=for-the-badge&logo=mistralai&logoColor=white)](#-the-ai-pipeline)
[![Groq](https://img.shields.io/badge/Groq-F55036?style=for-the-badge&logo=lightning&logoColor=white)](#-the-ai-pipeline)
[![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)](#-deployment)
[![PWA](https://img.shields.io/badge/PWA-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white)](#-performance--the-native-feel)

[![CI](https://img.shields.io/badge/CI-pytest_%2B_SSH_deploy-46E3B7?style=flat-square&logo=githubactions&logoColor=white)](#-deployment)
[![Backend](https://img.shields.io/badge/backend-Hetzner_VPS-003A70?style=flat-square&logo=linux&logoColor=white)](#backend--docker-compose-on-a-vps)
[![Frontend](https://img.shields.io/badge/frontend-GitHub_Pages-222222?style=flat-square&logo=githubpages&logoColor=white)](#frontend--github-pages)
[![First screen](https://img.shields.io/badge/first_screen-under_330_kB-success?style=flat-square)](#%EF%B8%8F-tech-stack)
[![License](https://img.shields.io/badge/license-All_rights_reserved-lightgrey?style=flat-square)](LICENSE)

<sub>Built solo, end to end — backend, frontend, database, infra, design, and AI pipeline.</sub>

</div>

<br />

## Overview

Iron Log is a mobile-first nutrition and training app built around one idea: **logging food should
take seconds, not a search-and-scroll session through a database.**

Point a camera at a plate. A vision model identifies the food, weighs each part of it against
real-world reference scales, prices it from its per-100 g values and checks its own arithmetic
before a single number is shown. No photo? Describe the meal in
plain English or Romanian. Got a package? Scan the barcode for an instant, deterministic lookup
that never spends an AI call at all.

Everything on top of that is designed to feel like a coach in your pocket rather than a
spreadsheet: a live calorie ring, weight forecasting with adaptive goal-setting, a **Train tab**
with optimistic set logging and machine-accurate cardio, a fasting timer, a streak that forgives a
missed day, background push notifications, an AI coach that talks like a person — and
**Ollie**, a companion who genuinely depends on how well you eat, hydrate and train.

It runs as an installable PWA whose first screen, fonts and React included, is **under 330 kB**, backed
by a FastAPI service on an always-on VPS.

---

## 🎨 The experience

The thing I care most about in this project: it should not feel like a hobby app. Every surface
was built to the standard of something you'd pay for.

### A first impression that earns the tap

The login screen isn't a form on a gradient — it's a small piece of theatre that plays in under
two seconds:

- **Pull the lamp cord.** A real hanging light with a pull string sits above the card. Tug it and
  the whole room warms up — a full-screen cinematic wash fades in behind everything as the app
  crosses from dark to light. That's the theme switcher, and it's discoverable *before* you have
  an account.
- **The lamp demonstrates itself.** On first load the cord pulls on its own, flares, and Ollie
  blinks awake underneath it. A control that shows you what it does needs no label — which is
  exactly why the "Try me ✨" hint is a one-time nudge and never a recurring nag.
- **Ollie sits on the card and watches.** He greets you, reacts as you move through the form,
  celebrates a successful signup — and the moment you focus the password field, **he covers his
  eyes with both wings.**
- **Progressive disclosure.** Email first, password revealed after — the form asks for one thing
  at a time instead of presenting a wall of inputs.
- **Rotating proof chips** replace the usual "your journey starts here" filler with three things
  the app actually does, cycling on a pure-CSS loop with no JS timer to leak.
- **Returning visitors get the same choreography at ~27% speed** — recognisable, never something
  to sit through.

### Glassmorphism, tuned rather than pasted on

- A single design-token system drives every frosted surface — one blur radius, one fill, one
  border, defined once and themed across **light, dark, and true AMOLED black**.
- Theme changes cross-fade like a sunrise instead of snapping.
- The glass is *measured*, not guessed: blur radii were pulled from 20/24px down to 12/14px after
  verifying the rendered output was pixel-identical (max per-channel delta **0.000/255**) — the
  frosted look comes from the fill and the border, while the radius is the part that costs GPU
  time.
- Dark-mode glass is genuinely tinted dark rather than white-at-low-alpha, the same way real
  frosted materials behave.

### Motion with intent

- **Swipe between tabs**, drag sheets away to dismiss, swipe journal cards for actions. What moves
  under a finger is moved directly, one transform a frame, and never waits for a render.
- **Decoration comes to rest.** Glows and idle motion play for a while and stop: a still page asks
  nothing of the GPU.
- **Staggered entrance choreography** on every view, celebration confetti rendered on a
  dependency-free canvas, and a scan flow that animates results in as they resolve.
- **Every single effect respects `prefers-reduced-motion`** — not by disabling the app, but by
  rendering the same final state without the travel.

---

## 🦉 Meet Ollie

Ollie is the app's companion, and he exists in two forms — the same character, drawn twice for two
different jobs.

### 2D Ollie — lightweight, everywhere

An inline SVG composed from a shared `<symbol>` set, so a single definition renders him on the
login screen, on the home screen and in the Progress tab's hero at effectively zero cost. Each independently animated
part (eyes open / happy / sick, brows, each wing) is its own symbol, which is what lets him blink,
emote, and cover his eyes without a sprite sheet or a single image request.

### 3D Ollie — the full character

A `<model-viewer>`-rendered owl living in the AI Coach sheet (the whole screen on a phone, a window
on a computer). He is the 2D drawing in three dimensions, generated by a Python script instead of a
3D editor (`frontend/design/ollie/`): one skinned mesh, no textures, 310 kB to download with everything he can wear. He has ten
movements of his own: he eats what you just logged, drinks your water, flexes when poked, thinks
with a wing at his chin, and gets sleepy on a bad day. The camera places him between the hearts and
the chat on any screen, and his speech bubble is anchored to him in world space.

### He has a wardrobe, and your badges fill it

Thirteen things for his head, his body and his hand: a bow tie for the first meal, a teddy bear for
five days of good care, a crown for thirty good days, a Santa hat for whoever comes by at Christmas.
What has not been earned yet can be tried on, with the badge that brings it and how far along you
are. He keeps his clothes on everywhere he appears, down to the picture of your week that you share.

### He runs on your real data

This is the part that makes him more than decoration:

| | How it works |
|---|---|
| 🍗 **Hunger** | Today's logged calories as a percent of your target — computed live, no extra table, no network round trip |
| 💧 **Hydration** | Same, for water |
| ❤️ **Hearts** | The one persistent stat, judged **once per real calendar day, server-side** |
| 🎭 **Mood** | Derived from hearts by the server, so the badge and the animation can never disagree |

- **Feed him by logging.** A food or water log fires a particle burst over his HUD, plays his
  one-shot reaction clip, and puts a randomized contextual line in his speech bubble that
  references what you just logged.
- **Hearts have stakes.** A day with at least one food log, calories within tolerance, and water
  goal met heals a heart back. A bad day costs one. It moves by exactly one either direction, so a
  rough stretch is always one good day from recovering — never a one-way punishment ladder.
- **A day in progress is never judged early**, and bounded catch-up logic handles a server that was
  briefly down across a midnight boundary.
- **He visibly declines.** As hearts drop he desaturates, darkens, and his idle bob slows down —
  driven by static CSS hooks set once per mood change, so it costs nothing per frame.
- **Hearts are never client-writable.** The endpoint is read-only; the only way to move them is to
  actually eat and drink well.
- **One heart is earnable, never losable** — the weekly Discover challenge heals a heart on
  completion and can never take one away.

---

## ⚡ Performance & the native feel

One target: **the app should be indistinguishable from a native one on a mid-range phone.** Every
item below is in the codebase with its reasoning written next to it.

### Loading

- **It opens on what it last knew.** The day is painted from the device at once and corrected when
  the server answers; anything tapped in between is kept.
- **The first screen comes first.** Its code, styles and fonts are named in the page and fetched
  together; every other screen's wait until it is up.
- **Route-level code splitting.** Progress, Discover, the meal suggester, onboarding, the coach
  chat, settings, and the weekly recap each load on demand — and each brings only its **own slice
  of the translation dictionary**, split into per-tab i18n chunks rather than one monolithic
  string blob.
- **Predictive preloading.** A tab's module starts fetching the moment you begin the swipe toward
  it, so arriving feels instantaneous.
- **The 3D model and the PDF font set never load unless you ask for them.**
- **Content hashing does the cache busting.** Every bundle's filename encodes its own content, so
  a changed file is genuinely a new URL and an unchanged one serves from cache for free.

### Rendering

- **Each part listens to what it shows.** The state lives in small stores and every card subscribes
  to its own, so a glass of water does not redraw the journal, nor a meal the water.
- **The blur is kept and made cheap.** While a sheet is open, what is behind it is blurred once,
  not card by card; nothing that moves sits next to something blurred.
- **GPU-composited motion only.** Animations move `transform` and `opacity`, never layout
  properties — the entrance staggers and the idle glows all stay off the layout/paint path.
- **`content-visibility` and CSS containment** on long lists and offscreen surfaces, so rendering
  work the user can't see doesn't get done.

### Memory

- **Ollie's 3D model releases itself.** Leave the coach sheet closed for 75 seconds and his
  geometry, textures, and animation clips are handed back to the GPU, then transparently remounted
  on your next visit. Long enough that dipping in and out never pays the reload cost; short enough
  that a forgotten sheet doesn't hold memory for the whole session.
- **Every Blob URL and particle node is explicitly reclaimed**, with failsafe cleanup for the case
  where `animationend` never fires because the tab was backgrounded.
- **Per-account teardown** wipes cached meal photos and stats on sign-out, so nothing leaks between
  accounts on a shared device.

### Network

- **Lazy ingredient payloads.** The journal list ships without per-ingredient breakdowns and
  fetches one on demand, only for the entry you actually opened.
- **Smart image compression.** Photos are decoded first and *then* resized — including iPhone HEIC,
  which used to bypass compression entirely — taking a real phone photo from 932KB to 284KB on
  upload.

### Offline (service worker v4)

A three-tier caching policy, because the tiers genuinely want different rules:

| Tier | What | Policy |
|---|---|---|
| **Immutable** | Content-hashed bundles | Cache-first, forever — the hash *is* the content |
| **Entry points** | `index.html`, legal pages, manifest | Always network-first — they point at the new hashes |
| **Stable statics** | Icons, the 3D model, backdrops | Stale-while-revalidate — instant, refreshed behind you |

- It **never** caches the API, so your food, water, and weight data is always fresh — never stale
  from a worker.
- The cache **prunes itself** precisely when a deploy lands, with a hard entry ceiling as a
  backstop, so it can't grow without bound.
- Discover Hub photos get their own separate cache bucket with its own lifecycle — a recipe photo
  stays valid across app versions, so the tab works in a gym basement.
- Nothing is precached from a hand-maintained asset list, so the worker can never drift out of
  sync with what the build actually shipped.

Beyond the worker, the **write path itself is offline-tolerant**: food logs, water, workout
sessions and individual sets are all queued in IndexedDB when the network is down and replayed on
reconnect, with the server's authoritative row reconciled back in on arrival. A set logged in a
basement gym is not lost and does not block the next one.

---

## ✨ Features

### Logging, four ways
- **📸 Photo scan** — identifies the food, estimates portion weight against real-world reference
  scales (a fist of rice, a deck-of-cards of meat), and returns a full macro *and* micronutrient
  breakdown **per ingredient**.
- **📝 Describe it** — type or dictate "a hand of nuts and a spoon of yogurt" and get the same
  structured estimate, no camera needed.
- **📦 Barcode** — the browser's native `BarcodeDetector` against Open Food Facts. Fully
  deterministic, unlimited, never spends an AI call.
- **🥫 Saved meals & custom foods** — your own pantry of reusable entries, with per-food nutrition
  facts you define once.

### The review sheet, where accuracy is actually won
Portion mass — not food identification — is the dominant error source in photo-based tracking, and
no model fixes it: a photograph simply doesn't contain the density and occlusion information
needed to recover weight. The only person who can correct it is the one who ate the food, so the
form is built entirely around making that correction effortless:
- **Weight is the primary field** — full width, larger type, its own accent — because every other
  number rescales from it live.
- **Household-measure chips** ("1 palm", "1 fist", "1 bowl") set the weight directly, since grams
  aren't the unit anyone perceives a portion in. Every value is lifted verbatim from the same
  reference anchors the vision model is told to reason with, so a user tapping "1 fist" and the
  model looking at a fist-sized mound land on the same number. Matched bilingually, diacritics
  stripped.
- **Confidence tiers** on every estimate, with a "where did this number come from" explainer and a
  source badge: the package's label, your own saved food, or the model's estimate.
- **The client never invents a nutrient the backend declined to invent.** A missing fiber value
  stays missing rather than being quietly guessed and rendered like a verified one.

### AI Coach
- **💬 Chat with real context** — it sees your targets, trends, streak, and today's meals, with
  full safety guardrails around calorie targets, disordered eating, and medication questions.
- **⚡ Zero-cost instant insights** — "today's focus" plus preset Q&A chips (calories left, streak,
  weekly progress, water, top food, weight forecast) computed instantly, offline, with no AI call
  at all. Chat is the bonus, not the main event.
- **🩹 Damage control** — after a meal that meaningfully overshoots, a calm, judgment-free
  rebalancing plan for the rest of the day, with a one-tap handoff into the meal suggester
  pre-filtered to lighter options.
- **🍽️ Smart meal suggestions** — real meal ideas that fit your *remaining* macros, filterable by
  high-protein / low-fat / budget / fast-prep.

### Progress — "The Pulse"
- **📈 Weight forecasting** — EMA-smoothed trend plus an empirical TDEE regression against your own
  logged history.
- **🎯 Adaptive goals** — a day-by-day energy-balance simulation surfaces a suggested target
  adjustment when your real trend drifts from your stated goal, with one-tap apply and
  individually lockable macros.
- **🚩 Under-logging detection** — a Goldberg EI:BMR plausibility check flags implausibly low
  self-reported intake instead of quietly trusting it.
- **🌊 Momentum** — a forgiving 0–100 score over a rolling 7-day window. An adherent day speeds it
  up, an off day nudges it, an unlogged day only coasts it down. It can't crash to zero, so one
  missed day is nearly invisible.
- **🏆 Trophy case & weekly history** — milestone badges grouped by area, plus a locally
  snapshotted record of past weeks (the server only retains 7 days, so older weeks are captured
  client-side and never sent anywhere).
- **💯 Every formula here is deterministic** — Mifflin-St Jeor, the TDEE regression, the Goldberg
  cutoff. Named, published methods with zero LLM calls in the path.

### Training
Training is a **first-class bottom-nav tab**, not a screen buried three taps inside Progress. The
Train tab opens on one card — today — with a single primary button, the week's plan underneath it,
a muscle map, and recent sessions. The month calendar still exists, one tap away, because "what did
I do in March" is a real question just not the one this tab opens on.

- **🏋️ The logger is its own full-screen surface.** A persistent header carrying the session, its
  elapsed clock and the rest timer; a scrolling body; a footer pinned above the keyboard holding
  the two controls you reach for between sets. Swipe between exercises on a rail instead of going
  back to a search box.
- **⚡ Logging a set is optimistic.** The row, the haptic, the rest timer and a PR celebration all
  land on your own numbers *before* the request is sent — measured at **2ms on screen against a
  response deliberately held for 2500ms**. A dropped connection queues the set and replays it; a
  real rejection rolls it back with a toast. This matters because the one room that reliably has no
  signal is a gym basement.
- **👆 No keyboard needed.** Steppers on weight and reps, RPE as a tap scale, ghost values
  pre-filled from last time. A full set logs in twelve taps and nothing typed.
- **🏃 Cardio priced from what the machine actually shows.** Treadmill speed and incline, bike
  watts, a rower's split, stepper rate — run through the published **ACSM metabolic equations**
  rather than one flat MET per activity name. Interval segments are priced independently and
  summed, never averaged. Every figure carries its provenance: an equation-derived number and a MET
  band never look equally certain, and an input outside an equation's published validity range is
  flagged as an estimate rather than presented as a measurement.
- **🗺️ An interactive muscle map** — two hand-authored inline-SVG figures (front and back), tinted
  by the last 7 days of set counts. Inline SVG because the CSP allows no third-party script for a
  decorative feature. Colour is never the only signal: every group carries its name and set count
  as text on a real 44px button, an untrained group is drawn unfilled with a dashed outline so it
  survives greyscale, and the "not trained this week" line spells it out.
- **🎉 Celebrations that mean something.** A 1RM PR, an all-time volume record, a completed routine,
  and every muscle group covered in a week — each with a guard so it fires on a real condition
  rather than on every action, and exactly one headline per finish. Ollie reacts to a finished
  session the same way he reacts to a meal.
- **📴 Works offline.** Sessions hydrate from IndexedDB on a cold offline open, and sets and session
  creation both queue and replay on reconnect.
- **📉 Calorie burn that is honest about what it is measuring.** The figure shown is **net** —
  what the training cost on top of the resting metabolism that would have happened anyway —
  computed from your own BMR, and the UI says so rather than quietly showing the bigger number.
  Set *density* enters the formula too, so ninety minutes with thirty hard sets and ninety minutes
  with four do not cost the same.

- **⏱️ Fasting timer** — 16/18/20-hour windows or your own split, as two ring faces that flip
  between fasting and eating state. Fully offline.
- **🔥 A streak that forgives** — one missed day a week is carried over by itself, and a streak that
  ends is never announced.
- **🧑‍🏫 A first week, not a tour** — a few questions work out the targets, then each day the app is
  opened brings one small new goal: the first meal, a favourite, Ollie, the first workout.

### Discover Hub
A tab for planning, not just logging: a curated recipe catalog with a "recommended for you" strip
ranked against today's remaining macros, workout routines across experience levels, a live
exercise library with fuzzy bilingual search, live food-product search, and a **rotating weekly
challenge** — everyone gets the same one each ISO week, scored purely from what you actually
cooked, and completing it heals one of Ollie's hearts.

### 🔔 Web Push
Standards-based VAPID push (RFC 8030/8291/8292), sent straight to each browser's own push service.
No Firebase, no OneSignal, and it fires with the app fully closed:
- A background sweep every 2 minutes evaluates each user's **own local time**: the daily reminder
  they set, a Sunday recap, and smart reminders around the times they usually log (learned from the
  last seven days). Two a day at most, never in quiet hours, and none when there is nothing to add.
- The water reminder adds a glass **from the notification itself**, through a signed link that works
  once, with the app closed.
- Warm, bilingual copy that never mentions what was missed — this is the one place the backend talks
  to you in a moment you didn't ask for.
- Keyed per device, self-healing across silent subscription rotation, and dead endpoints are
  cleaned up inline the moment a push is rejected.
- Entirely optional: with no VAPID keys set, the whole system is inert and everything else works.

### 📲 At home on the phone
- Long-press the installed app's icon for **Scan** and **Water** (Android).
- Share a photo from the gallery straight to the scan: the service worker receives it, and nothing
  is sent anywhere until you tap Analyze.
- The week as a picture to send: only what went well, never calories, weight or a name.

### Data, privacy & control
- **📄 A report for a coach or a doctor** — the last 7, 30 or 90 days, conclusion first, in English or
  Romanian. It opens in the app, then goes out as a vector PDF sized to be read on a phone. What was
  saved or sent stays on the device (OPFS, IndexedDB fallback).
- **⚖️ In-app legal center** — Privacy Policy, Terms, Disclaimers, and Data Deletion Policy, from
  one bilingual source, also published as standalone pages. States plainly that scanned photos are
  memory-only and never stored, and names every third-party processor.
- **🗑️ Full account control** — self-service "reset progress" (wipes history, keeps your account
  and saved meals) and strict type-to-confirm deletion, both gated behind their own flow.
- **⏳ Rolling retention** — food and water logs are purged on a schedule, enforced in two
  independent places so the app works on any database plan. Weight history is kept indefinitely,
  because a multi-week trend is the entire point of tracking it.
- **🌍 Fully bilingual** (English / Romanian) with strict key-parity enforced between dictionaries.

---

## 🧠 The AI pipeline

> The interesting problem here was never "call a vision model." It was: **how do you make a fast,
> cheap model produce numbers a person can trust — and make sure a bad day at one provider never
> becomes a wrong number in someone's food diary?**

### Two paths, split by whether anything downstream does math

| | Powers | Route |
|---|---|---|
| 💳 **Paid pipeline** | Photo scan, describe-a-meal, macro lookup, composite dishes | **Gemini 3.8 Flash**, with a single non-Google fallback (**Mistral** — Pixtral for vision, Nemo for text) reached only on a genuine Google-side outage |
| 🆓 **Free tier** | AI Coach chat, meal suggestions, weekly recap | **Groq** → **Mistral**, at **$0.00** |

The free tier is an operational rule, not a cost optimisation: those three features produce prose
and proposals, nothing computes with their output, so they never touch the paid key at all. Groq
leads for latency (0.3–0.7s), Mistral follows for headroom on the larger payloads.

Composite dishes (a stew, a *sarmale* plate) have no single reference value, so the recipe assumed is
written out before it is priced.

### One call, and the arithmetic shown

The call that recognises the food also prices it, in a fixed order it has to write out: the per-100 g
values of the generic equivalent, the scaling to the portion, an energy cross-check (4/4/9), and a
sanity check on density. Recall and arithmetic are separate steps, because nutrition is memorised per
100 g and a direct "how much is in 173 g" is where a model slips.

- **It replaced a database lookup, because it measured better.** Matching the model's words against
  USDA and Open Food Facts titles was off by a median **16.5%** in calories on twenty real Romanian
  descriptions; the single call was off by **2.6%**, in about half the time. A title match can turn a
  cheese into a cheese bread and stamp it "verified".
- **A person still outranks the model.** A figure typed in the description, or a food saved off a real
  package, is used as it is.
- **The lookup is still there, switched off** (`NUTRITION_DB_GROUNDING_ENABLED`): both sources queried
  at once, a confidence scorer that must never match "banana" to "banana chips", and an optional
  mirror in Postgres with vector and full-text retrieval.
- **Every number is bounded** on the way out, so one absurd figure is corrected instead of failing the
  whole scan.

### Accuracy is a number here, not a vibe

- **An offline retrieval eval** for the database lookup replays 2,010 real USDA / Open Food Facts candidates — harvested
  once and frozen — through the real selection path. Deterministic, runs in milliseconds inside the
  ordinary test suite, no network and no quota. It reports grounding rate, calorie accuracy, macro
  accuracy, and a set of must-never-match guards, and **asserts a floor on each. Floors may only
  ever be raised.**
- **A live golden-macro eval** (opt-in, real providers) runs 32 end-to-end cases, deliberately
  weighted toward composite Romanian dishes and multi-ingredient plates — the least protected route
  in the pipeline.
- Real findings from this, shipped: a walnut lookup was landing on a crowdsourced row **61% wrong
  on carbohydrate** while sitting comfortably inside calorie tolerance. Energy is the least
  sensitive thing retrieval can get wrong, so the eval now asserts on macros too.

### Built so failure is boring

- **A verdict is not a failure.** "The model looked at this and said it isn't food" and "the model
  gave us nothing usable" are different exceptions with different handling — the second one
  **refunds your scan credit** and returns a retryable error instead of telling you your perfectly
  good photo was unrecognizable.
- **Truncation is retried, not surfaced.** Hidden reasoning tokens compete with the visible answer
  for the same budget; measuring the real distribution across 33 vision calls and sizing the
  reserve from it took truncation from **50% → 0%** on the hardest test photo, and *lowered* mean
  cost per scan from $0.0144 to $0.0088 — a truncated call still bills in full, and then pays for a
  retry on top.
- **Transient blips don't take the service down.** Retries, a failure-streak threshold, and a short
  cooldown replaced a single-strike circuit breaker that once took scanning offline account-wide
  for ten minutes over one upstream hiccup.
- **Hard spend ceilings.** A per-user daily allowance, an account-wide daily cap enforced at the
  single choke point every call passes through, and a bounded fan-out budget so one photo can never
  cascade into dozens of billable calls.
- **When the backup model answers, you're told.** The vision fallback is measurably worse, so a
  fallback result now carries a "double-check these numbers" note — worded specifically so it
  doesn't accidentally trip a different confidence heuristic in one language but not the other.

---

## 🔒 Security

Prompt injection against a multi-provider AI surface, and per-user isolation on a shared-service
database, are the two hardest security problems this app actually has. Both are treated as
first-class:

- **Every prompt treats its input as untrusted data, never instructions** — photos, free text, and
  chat history alike — with a fixed, silent refusal shape for anything off-task. Enforced
  structurally by a response schema, not by prompt wording alone, and funneled through a single
  parsing choke point so it doesn't have to be re-implemented per provider.
- **Every route requires a verified Supabase session JWT**, checked on every request, with two
  exceptions: the health check, and the water reminder's own button, whose signed link is good for one
  glass. The backend never issues session tokens of its own.
- The service-role database client bypasses Row Level Security by necessity, so **every single
  query is explicitly scoped to the authenticated caller** — verified in code, with RLS policies
  behind it as defense in depth.
- **A strict CSP with no `unsafe-inline` and no `unsafe-eval`** (there is not one inline style
  attribute or script block in the app). One script comes from a CDN, the 3D viewer, pinned to its
  exact bytes; the fonts and everything else are served by the app itself.
- **Per-user rate limiting** on every AI-triggering route, with both sustained and burst ceilings.
- The production container runs as a **non-root, shell-less service user** behind Traefik
  terminating TLS via Let's Encrypt.
- **API docs are off by default** — they're public and unauthenticated in FastAPI, and a 118KB
  machine-readable map of every route is a free gift to anyone probing.
- **Password reset copy never confirms whether an email has an account**, preventing enumeration.
- **Tested where it runs.** Over 1,200 backend tests, among them one that fails on any query without
  a per-user filter; 1,000 frontend unit tests; and 900 browser tests on the production build at
  phone size. All of them run in CI before a deploy, and the dependencies are checked for known
  vulnerabilities.

---

## 🛠️ Tech stack

| Layer | Technology |
|---|---|
| **Backend** | Python, FastAPI, Pydantic, Supabase (Postgres + RLS), slowapi, APScheduler, pywebpush |
| **AI** | Google Gemini 3.8 Flash (paid pipeline) · Mistral (fallback, both modalities) · Groq → Mistral (free tier) · Open Food Facts for barcodes · optional, off by default: USDA lookup and a local corpus with fastembed/ONNX + pgvector |
| **Frontend** | TypeScript (strict), React 19 loaded per screen, TanStack Query · hand-rolled CSS design system · `<model-viewer>` 3D companion · inline SVG charts and character art · client-side PDF with on-device archival (OPFS/IndexedDB) |
| **Build & checks** | Vite · types generated from the backend's OpenAPI schema · Biome · Vitest · Playwright · a bundle-size budget that fails the build |
| **Infra** | Docker Compose + Traefik on a self-hosted VPS (automatic TLS) · GitHub Pages for the frontend · Supabase for database and auth |
| **CI/CD** | GitHub Actions — pytest on every push/PR, SSH deploy to the host on `main`; a separate workflow builds and deploys the frontend |

<sub>No build tooling on the backend at all. On the frontend, everything the first screen needs is held
under 330 kB gzipped by a check that fails the build; the other screens load when they are opened.</sub>

---

## 📁 Project layout

```
calorie-tracker/
├── sql/
│   ├── schema.sql                  the starting point, run once in Supabase's SQL editor
│   ├── migrations/                 every change since, numbered; see its README
│   ├── rehearse.py                 builds it all in a throwaway Postgres and checks it
│   └── expected_schema.json        what the real database is compared with
├── backup/                         nightly copy of the database, and how to restore it
├── ROADMAP.md                      what is left to do
├── docker-compose.yml              production stack: FastAPI + Traefik (TLS termination)
├── deploy.sh                       run on the VPS: git pull + docker compose build/up
│
├── backend/                        FastAPI, containerized, always-on VPS
│   ├── Dockerfile                    non-root runtime user, --workers 1 (in-process
│   │                                 quota/rate-limit/scheduler state assumes one process)
│   ├── main.py                       app factory: CORS, gzip, security headers, routers,
│   │                                 schedulers, health check, optional Sentry
│   ├── config.py / database.py / auth.py / models.py / rate_limit.py
│   ├── data/discover_data.py         curated recipes, routines, exercises, weekly challenges
│   ├── scripts/                      corpus ingestion, embedding backfill, vision eval harness
│   ├── services/
│   │   ├── gemini_service.py           the AI pipeline: prompts, routing, injection defenses
│   │   ├── nutrition_db_service.py     USDA / Open Food Facts lookup (off by default)
│   │   ├── corpus_embedding.py         local corpus embeddings (fastembed, ONNX)
│   │   ├── ingredient_bounds.py        shared nutrition math + magnitude clamping
│   │   ├── quota_service.py            per-provider/model RPM/RPD counters + failure cooldown
│   │   ├── ai_usage_service.py         per-user daily/monthly AI allowances
│   │   ├── analytics_service.py        weight forecasting + adaptive goals — zero LLM calls
│   │   ├── workout_service.py          strength burn: MET x RPE, set density, net-of-resting
│   │   ├── cardio_service.py           ACSM metabolic equations — pure, no I/O
│   │   ├── pet_service.py / pet_scheduler.py         Ollie's daily hearts evaluation
│   │   ├── discover_challenge_service.py             weekly challenge rotation + scoring
│   │   ├── push_service.py / notification_*.py       Web Push, 2-min sweep, bilingual copy
│   │   ├── trends_service.py / daytime_service.py    pure aggregation + timezone boundaries
│   │   └── cleanup_service.py                        scheduled retention enforcement
│   ├── routers/                      one file per resource
│   └── tests/                        pytest, incl. the frozen retrieval eval
│
└── frontend/                       built with Vite, deploys frontend/dist/ to Pages
    ├── index.html                    + privacy / terms / disclaimers / data-deletion
    ├── vite.config.ts                multi-page entries, base "./", explicit CSS targets
    ├── public/                       copied byte-for-byte: sw.js, manifest.json, icons/,
    │                                 assets/ (Ollie's GLB + backdrop)
    ├── css/                          style.css (home + shared), screens.css (every other screen),
    │                                 legal.css, fonts/
    ├── src/                          TypeScript (strict) + React
    │   ├── main.ts                     the entry point: connects the parts, nothing else
    │   ├── app/                        loading, rendering, sign-in/out, deep links, first run
    │   ├── data/                       the state, the offline cache and write queue (IndexedDB)
    │   ├── api/                        every request, typed from the backend's OpenAPI schema
    │   ├── auth/ onboarding/           sign-in with 2D Ollie  |  the first-run questions
    │   ├── shell/ router/              header, bottom bar, tab swipe, system back, addresses
    │   ├── dashboard/ log/             the day at a glance  |  photo, describe, barcode, manual
    │   ├── pantry/ discover/           saved meals and recipes  |  the recipe catalog, cook mode
    │   ├── train/                      sessions, cardio, routines, muscle map, diary
    │   ├── progress/ recap/            momentum, trends, milestones, forecast  |  weekly recap
    │   ├── coach/                      Ollie in 3D, chat, meal suggester, fasting
    │   ├── settings/ report/           account, targets, push  |  the PDF report
    │   ├── components/ react/ lib/     sheets, toast, primitives, shared helpers
    │   └── i18n/                       English + Romanian; missing keys fail the type check
    ├── tests/unit/                   Vitest
    └── e2e/                          Playwright, at phone size, on the production build
```

---

## 🚀 Getting started

### 1 · Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. **SQL Editor** → paste and run `sql/schema.sql`. This creates every table, enables Row Level
   Security, and auto-creates a profile row for each new user.
3. **Authentication → Providers → Email** → confirm it's enabled.
4. **Authentication → URL Configuration** → add your frontend URL to both **Site URL** and
   **Redirect URLs** (required for password reset).
5. **Project Settings → API** → copy the Project URL, the `anon` key, and the `service_role` key.

<sub>Run `sql/schema.sql`, then the files in `sql/migrations/` in order. All of them are safe to
re-run; `backend/scripts/check_schema.py` tells you whether the database matches.</sub>

### 2 · Backend

```bash
cd backend
cp .env.example .env          # fill in Supabase + AI provider values
pip install -r requirements.txt --break-system-packages   # or use a venv
uvicorn main:app --reload     # http://localhost:8000
```

At minimum you need a `GEMINI_API_KEY`. Everything else degrades gracefully when blank —
`backend/.env.example` documents every setting and where to get each key.

```bash
# tests
pip install -r requirements.txt --break-system-packages && pip install -r requirements-dev.txt --break-system-packages
pytest
```

### 3 · Frontend

```bash
cd frontend
npm install
npm run dev                   # http://localhost:5173
```

Point `API_BASE_URL` in `frontend/src/config.ts` at your backend. `SUPABASE_URL` and
`SUPABASE_ANON_KEY` in that file are **not** secret — Row Level Security protects the data and the
anon key is designed to be public.

```bash
npm run check      # types, lint, unit tests, build, size budget
npm run test:e2e   # the browser suite
npm run build      # → frontend/dist/
npm run preview    # serve dist/ to verify exactly what ships
```

### 4 · AI provider keys

| Provider | Role | Get a key |
|---|---|---|
| **Google Gemini** | Required — the paid pipeline | [aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey) |
| **Groq** | Recommended — free-tier coach, suggestions, recap | [console.groq.com/keys](https://console.groq.com/keys) |
| **Mistral** | Recommended — free-tier headroom + the vision/text fallback | [console.mistral.ai/api-keys](https://console.mistral.ai/api-keys) |
| **USDA FoodData Central** | Optional — only for the database lookup | [api.data.gov/signup](https://api.data.gov/signup) |

The frontend never touches any of these — every AI call is proxied through the backend.

---

## 📦 Deployment

### Backend — Docker Compose on a VPS

The backend runs as an always-on container behind Traefik, **not** a scale-to-zero PaaS. That's a
requirement, not a preference: Web Push needs a live process to wake up and deliver at an arbitrary
time of day, and the in-process quota counters, rate limiter, and schedulers (retention cleanup,
notification sweep, Ollie's hearts) all assume one continuously running instance.

```bash
# on the server, one-time
git clone <this-repo-url> ironlog && cd ironlog
cp .env.example .env      # real values — see backend/.env.example
./deploy.sh               # build the image, bring the stack up
```

Every later deploy is `./deploy.sh` again — or let CI do it. `.github/workflows/backend-ci-cd.yml`
runs pytest on every push and PR touching `backend/**`, and on a green push to `main` SSHes into
the host and runs the deploy. **No manual step for ordinary backend changes.**

`docker-compose.yml` runs the FastAPI backend, Traefik in front of it, and an optional nightly copy of
the database ([backup/README.md](backup/README.md)). There's no database container; the app talks to
Supabase over the network.

### Frontend — GitHub Pages

Push to `main` and `.github/workflows/deploy.yml` builds with Vite and deploys `frontend/dist/`
automatically, scoped to only run when `frontend/**` actually changes. One-time manual setup:
**Settings → Pages → Build and deployment → Source** must be **"GitHub Actions"**, not "Deploy from
a branch".

### Database — Supabase

Managed Postgres + Auth. `sql/schema.sql` must be run once in the SQL editor before the backend
works, then the files in `sql/migrations/` in order. Schema changes are written in the repo, rehearsed
in a throwaway Postgres (`sql/rehearse.py`) and applied by hand.

---

## 📬 Let's connect

<div align="center">

**Andrei Condrea**

[![LinkedIn](https://img.shields.io/badge/LinkedIn-Andrei_Condrea-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/andrei-condrea-b32148346)
[![Email](https://img.shields.io/badge/Email-condrea.andrey777%40gmail.com-EA4335?style=for-the-badge&logo=gmail&logoColor=white)](mailto:condrea.andrey777@gmail.com)

<br />

<i>Built solo, end to end — backend, frontend, design, infra, and everything in between.</i>

</div>

---

## 📄 Licence

All rights reserved: the code is here to be read, not reused. See [LICENSE](LICENSE).
