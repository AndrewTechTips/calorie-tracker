<p align="center">
  <img src="frontend/public/icons/icon-192.png" width="88" alt="">
</p>

<h1 align="center">Iron Log</h1>

<p align="center">
  Food, water, weight and training in one app, with an owl who lives off what you log.
</p>

<p align="center">
  <a href="https://github.com/AndrewTechTips/calorie-tracker/actions/workflows/backend-ci-cd.yml"><img src="https://github.com/AndrewTechTips/calorie-tracker/actions/workflows/backend-ci-cd.yml/badge.svg?branch=main" alt="Backend tests and deploy"></a>
  <a href="https://github.com/AndrewTechTips/calorie-tracker/actions/workflows/deploy.yml"><img src="https://github.com/AndrewTechTips/calorie-tracker/actions/workflows/deploy.yml/badge.svg?branch=main" alt="Frontend tests and deploy"></a>
  <a href="https://github.com/AndrewTechTips/calorie-tracker/actions/workflows/sql.yml"><img src="https://github.com/AndrewTechTips/calorie-tracker/actions/workflows/sql.yml/badge.svg?branch=main" alt="Database migrations"></a>
</p>

<br>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/scan-dark.webp">
    <img src="docs/readme/scan-light.webp" width="32%" alt="A photo of salmon, rice and asparagus is scanned, and the three ingredients appear with their weights and calories">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/grams-dark.webp">
    <img src="docs/readme/grams-light.webp" width="32%" alt="The salmon opened for correction: its weight, household portions, calories and macros">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/day-dark.webp">
    <img src="docs/readme/day-light.webp" width="32%" alt="The home screen: a ring with the calories left today, the macros, and the water">
  </picture>
</p>

<p align="center">
  <sub>The scan shows the app's real answer to this photo. It took 16.5 seconds; the wait is cut short here. The rest is a demo account.</sub>
</p>

## What it is

Logging a meal should take seconds. You photograph the plate, and the app names what is on it,
estimates the weight of each part and works out the calories, protein, carbs, fat, fibre, sugar and
sodium. If it got a weight wrong, you change the grams and every other figure follows.

It is a web app you install from the browser, made for the phone first, in English and Romanian. I
designed and built all of it: the interface, the server, the database, the AI part and the owl.

## What it does

**Food.** Four ways in: a photo, a sentence ("two eggs and a slice of toast"), a barcode, or by hand.
Meals you eat often are one tap away. Barcodes go to Open Food Facts and never use the AI.

**Progress.** Weight is smoothed into a trend, and your real energy use is worked out from what you ate
and how your weight moved. When that no longer fits your goal, the app suggests a new target. Nothing
changes until you accept it.

**Training.** Sets, rest timer, routines and a map of the muscles trained this week. A set is on the
screen before the server answers, and it waits its turn if the gym has no signal. Cardio is priced with
the published ACSM equations from what the machine shows: speed, incline, watts.

**Ollie.** An owl with four hearts. Food logged, calories on target and enough water make a good day for
him too. He answers the common questions on his own, without AI, and earns clothes as you go.

**The rest.** Recipes with a cooking mode, a fasting timer, reminders that arrive with the app closed (two
a day at most), and a report for a doctor or a coach, on the screen or as a PDF.

One rule covers the whole app: no guilt. It never tells you what you missed or that a streak ended, and it
never praises eating far under your target.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/workout-dark.webp">
    <img src="docs/readme/workout-light.webp" width="32%" alt="A workout under way: bench press, two sets done, the rest timer running">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/train-dark.webp">
    <img src="docs/readme/train-light.webp" width="32%" alt="The Train tab: the open session, the week's plan and the muscles trained">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/ollie-dark.webp">
    <img src="docs/readme/ollie-light.webp" width="32%" alt="Ollie in 3D, in a green scarf, saying how many calories are left today">
  </picture>
</p>

## How the numbers are made

One call to Gemini identifies the food, weighs it and prices it. It has to write its working down in a
fixed order: the values per 100 g, the multiplication to the portion, then a check that protein, carbs and
fat add up to the calories.

Earlier, the app matched the food's name against USDA and Open Food Facts. That sounds safer, but it measured
worse. On 20 real descriptions in Romanian, the median calorie error was 16.5% with the lookup and 2.6%
without it. The lookup had turned a Romanian cheese into "Bread, cheese". It is still in the code, switched
off, until I have tested whether a better version is worth having.

Weight is the part a photo cannot settle: depth and density are not in the picture. So the review form is
built around the grams: they come first, they can be set with a palm or a cup, and the rest is recalculated as
you type.

Two more rules:

- A figure you type beats the model. It is kept as your own food and used the next time.
- "This is not food" and "the service failed" are different answers. The second one gives your scan back.

## How it is built

```mermaid
flowchart LR
  app["Web app<br/>React, on GitHub Pages"] --> api["API<br/>FastAPI, on a VPS"]
  app --> auth["Supabase Auth"]
  api --> db[("Supabase<br/>Postgres")]
  api --> gemini["Gemini<br/>photos, descriptions"]
  api --> free["Groq, then Mistral<br/>chat, meal ideas, recap"]
  api --> off["Open Food Facts<br/>barcodes"]
  api -. reminders .-> app
  api ~~~ room[" "]
  style room fill:none,stroke:none
  %% The empty box keeps GitHub's zoom buttons off the last one.
```

| Part | Made with |
|---|---|
| Frontend | TypeScript, React 19, Vite, TanStack Query, hand-written CSS |
| Backend | Python 3.14, FastAPI, Pydantic, APScheduler |
| Data | Supabase (Postgres, Auth), numbered SQL migrations |
| AI | Gemini for everything that becomes a number; Groq and Mistral on their free plans for text |
| Server | Docker Compose behind Traefik, on a Hetzner VPS |
| Checks | pytest, Ruff, Vitest, Playwright, Biome, GitHub Actions |

Some choices that shaped it:

- **The first screen has a budget.** Code, styles, fonts and React together stay under 310 kB compressed, or
  the build fails. The other screens load when they are needed.
- **It opens on what it last knew.** The day is drawn from the phone's own copy and corrected when the server
  answers. Food, water and sets logged offline are sent later.
- **React draws the content, not the movement.** What follows a finger is moved directly, so a swipe never
  waits for a render. Blur is kept away from anything that moves, because it is redrawn on every frame.
- **The two halves share their types.** The frontend's are generated from the API's own description, and a
  mismatch fails the build. Formulas that exist on both sides are tested against the same file.
- **Ollie is code.** A Python script builds the 3D model, its movements and its clothes, with no textures. He is
  about 400 kB to download, and comes last, after everything else has loaded.
- **One server process, on purpose.** Limits, caches and reminders live in its memory. It is simple and
  enough for now, and it is the first thing to change if the app grows.

## Security and privacy

- A scanned photo goes to Google's Gemini for the answer. The server keeps no copy of it.
- Sign-in is checked on every request for someone's data. The water button in a reminder is the one exception, and
  it carries its own signed link.
- Each database query is limited to its own user, and a test fails on any that is not.
- What people send to the AI is treated as data, never as instructions.
- The content security policy allows no inline scripts or styles. The one script from a CDN is pinned by its hash.
- AI use is limited per person and for the whole app, so a bad day cannot become a large bill.
- Meals are kept for 7 days and daily totals for 90. You can erase your history or the whole account from Settings.

## Tests

About 1,300 tests for the backend, 1,270 for the frontend's logic, and 980 in a real browser, at phone size, on
the production build. The database is built from its migrations, twice, in a throwaway Postgres. All of it runs in
GitHub Actions, and a version that fails is not deployed.

## Running it locally

You need Python 3.14, Node 22, a Supabase project and a Gemini key.

1. In Supabase's SQL editor, run `sql/schema.sql`, then the files in `sql/migrations/` in order.
2. Start the backend:

   ```bash
   cd backend
   python3.14 -m venv .venv && source .venv/bin/activate
   pip install -r requirements.txt
   cp .env.example .env    # fill in Supabase and Gemini; the file explains the rest
   uvicorn main:app --reload
   ```

3. Put your own addresses in `frontend/src/config.ts`, then start the frontend:

   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

The checks are `pytest` and `ruff check .` in `backend/`, after `pip install -r requirements-dev.txt`, and
`npm run check` and `npm run test:e2e` in `frontend/`.

## Finding your way around

| Folder | What is in it |
|---|---|
| `frontend/src/` | One folder per screen, plus the shared parts |
| `frontend/design/` | Sources of the logo, the covers, the fonts and Ollie |
| `backend/routers/` | The API, one file per resource |
| `backend/services/` | The logic: AI, targets, streaks, training, reminders |
| `sql/` | The schema, the migrations and their rehearsal |
| `backup/` | Nightly copies of the database, and how to restore one |

What is left to do is in [ROADMAP.md](ROADMAP.md).

## Licence and credits

The code is public so that it can be read. It is not open source: see [LICENSE](LICENSE).

Food photos in the pictures above, from Unsplash:
[Tim Bish](https://unsplash.com/photos/plate-of-asparagus-beside-fork-i31hiD8LINA) (the salmon).

Made by Andrei Condrea.
[LinkedIn](https://www.linkedin.com/in/andrei-condrea-b32148346) ·
[condrea.andrey777@gmail.com](mailto:condrea.andrey777@gmail.com)
