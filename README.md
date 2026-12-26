# TripMate

[![CI](https://github.com/SarahGit345/tripmate-travel-planner/actions/workflows/ci.yml/badge.svg)](https://github.com/SarahGit345/tripmate-travel-planner/actions/workflows/ci.yml)

A collaborative trip planner that **re-plans itself** when the day goes wrong. Tap "Delayed 2 hrs", "It's raining" or "Too tired", and the rest of today is rebuilt around opening hours, travel time and what the group voted for.

**Tech stack:** React (PWA) · Node.js + Express + Socket.IO · Python + FastAPI · PostgreSQL + pgvector · Docker · GitHub Actions

**Quick start** (Windows, macOS or Linux; needs Node.js 20+ and Python 3.11+):

```bash
npm run setup     # once
npm run dev       # then open http://localhost:5173
```

Or with Docker: `docker compose up --build`, then open http://localhost:8080. Details in [Run it](#run-it).

## The website

| Page | What's on it |
|---|---|
| `/` Home | Search (destination, dates, travellers), trending destinations with theme filters, Disruption Mode demo, how it works, features |
| `/destinations`, `/destinations/:slug` | 13 curated destinations: best time, ideal length, approximate budget, top places with map links, "Plan this trip" |
| `/new` | 3-step trip wizard, prefilled from search. For a curated destination it adds the top places and arranges them into days by area. |
| `/planner` | Trip planner for any city: enter destination, dates, travellers, pace and interests. It reads Wikivoyage (places, hotels, restaurants), ranks places by how well known they are on Wikidata, checks Open-Meteo weather, groups places by area into days with times, suggests lunch spots and hotels, lists its sources, and saves the plan as a trip. Optional notes ("travelling with grandparents"); with an AI model set up (Claude, or a free local or hosted one), it chooses the places and writes a tip for each and an overview. |
| `/flights` | Flight search with airport autocomplete, one-way/round trip, route distance and flight time, and comparison links to Google Flights and Skyscanner (dates filled in) and Goibibo/MakeMyTrip (route page). Shows live offers if `DUFFEL_TOKEN` is set. |
| `/hotels` | Hotels for any city: traveller-recommended stays from Wikivoyage with guide prices and distance from the centre, plus Booking.com (dates filled in) and Google Maps links. Shows live rates if `LITEAPI_KEY` is set. |
| `/trips`, `/trips/:id` | My trips (upcoming/past), and the trip workspace: timeline with weather watch and stop notes, vote, documents, expenses, packing, photos, group (invite links, activity, delete trip) |
| `/join/:token` | Where an invite link lands: shows the trip, then joins after sign-in |
| `/privacy` | What's stored, who sees it, where it goes, how to delete it |

Photos are from Wikimedia Commons under CC BY / CC BY-SA, credited on `/credits` ([client/src/data/photo-credits.json](client/src/data/photo-credits.json)). `python scripts/fetch_photos.py` re-downloads them. Destination content lives in [client/src/data/destinations.js](client/src/data/destinations.js); its coordinates and budgets are approximate.

### Optional live flight and hotel results

Copy `server/.env.example` to `server/.env` and add either key, then restart `npm run dev`:

- `DUFFEL_TOKEN`: a free Duffel test token (`duffel_test_…`). Test mode returns a test airline with made-up prices, which is enough to show the integration.
- `LITEAPI_KEY`: a free LiteAPI sandbox key. Returns realistic test hotel rates.

Without keys, everything still works using the free sources above. Nothing on the site takes real bookings or payments.

## Architecture

```
React PWA (Vite)  ──REST + Socket.IO──▶  Node/Express API  ──internal HTTP──▶  FastAPI planning engine
  service worker                          auth, RBAC, votes,                    clustering, scheduling,
  offline trip cache                      expenses, weather watch,              disruption re-planner,
                                          ticket upload, export                 ticket parsing + search
                                                │
                                                ▼
                                    PostgreSQL 16 + pgvector
```

| Service | Path | Responsibility |
|---|---|---|
| Web | [client/](client/) | Trip wizard, drag-and-drop timeline, weather alerts, live vote room, tickets and Q&A, budget and settle-up, packing, offline mode |
| API | [server/](server/) | JWT auth, Owner/Editor/Viewer RBAC, append-only activity log, real-time rooms, settlement, weather watch loop, document storage + vector search, migrations, .ics and Maps export |
| Planner | [ai/](ai/) | Capacity-balanced geo clustering, 2-opt routing, opening-hour-aware scheduling, disruption re-planning, packing lists, ticket parsing, embeddings and answer ranking ([ai/app/docs.py](ai/app/docs.py)) |
| DB | [db/](db/) | Numbered migrations, applied in order on API start. Includes an append-only trigger on `activity_log` and pgvector tables for tickets |

## Feature status

| # | Feature | Status |
|---|---|---|
| 1 | Multi-step trip wizard (destination, dates, pace, budget, dietary/accessibility) | ✅ |
| 2 | Day-by-day timeline, drag-and-drop with travel-time + opening-hour validation | ✅ |
| 3 | Trip rooms with RBAC + immutable activity log | ✅ |
| 4 | Live swipe-to-vote + lock-the-day consensus | ✅ |
| 5 | Disruption mode (delay / rain / tired) + automatic weather alerts and optional auto re-plan | ✅ |
| 6 | Documents vault + Q&A (pgvector): tickets, bookings, IDs/visas, insurance, photos | ✅ PDF, photo (read offline with OCR) or text; passport expiry warnings |
| 7 | Smart route clustering | ✅ |
| 8 | Shared packing list: group items (one person brings) + personal items (everyone ticks their own), editable | ✅ suggestions use the forecast |
| 9 | Budget + expenses: categories, equal / exact / shares splits, live FX, settle-up with UPI, payments, CSV | ✅ |
| 10 | Offline PWA | ✅ app shell + last-viewed trip data; read-only offline |
| 11 | Google Maps routes + .ics export | ✅ |
| 12 | AI itinerary: a language model picks from the guide's places, follows the traveller's notes, writes tips | ✅ with any model (free: Ollama on your computer, or a free hosted tier; paid: Claude); rule-based without |
| 13 | Trip photo album by day; everyone can add, people manage their own | ✅ |
| 14 | Invite links (role, expiry, use limit, turn off; WhatsApp/email share) | ✅ |

## Interesting engineering

- **Balanced clustering** ([ai/app/planner.py](ai/app/planner.py)): plain k-means will happily put 9 stops on one day and 1 on another. TripMate uses capacity-constrained k-means with regret-ordered assignment, then nearest-neighbour + 2-opt to order each day.
- **Self-healing re-plan**: rain swaps each outdoor stop for the *nearest* unused indoor alternative from the group's proposals; any overflow is resolved by dropping the lowest-priority stop, where priority comes from votes.
- **Settlement** ([server/src/lib/settle.js](server/src/lib/settle.js)): integer minor units throughout, so balances always net to exactly zero. Greedy creditor/debtor matching gives at most n−1 transfers (an exact minimum is NP-hard).
- **Ticket Q&A** ([ai/app/docs.py](ai/app/docs.py)): PDF text → labelled fields (PNR, terminal, check-in…) → ~520-character overlapping chunks → 384-d embeddings (bge-small, run locally with fastembed) stored in pgvector. A question is answered from a matching field if there is one; otherwise BM25 + cosine pick candidate chunks and a cross-encoder scores each line, and a low score means "not in your bookings" instead of a guess. With an Anthropic key it phrases the answer with Claude, citing the same sources.
- **Photos and scans** are read with RapidOCR (ONNX, on the AI server, nothing sent elsewhere). Text boxes are regrouped into rows so the same field patterns work on photos and PDFs.
- **Packing list**: one list per trip. Group items have one tick and an owner; personal items keep a tick per person (`packing_checks`), so the list shows "2/3 packed". Suggestions only add what's missing, so edits survive.
- **Weather watch** ([server/src/lib/watch.js](server/src/lib/watch.js)): every hour, trips starting within 15 days get an Open-Meteo forecast. Days with rain (≥ 5 mm) or heat (≥ 38 °C) and outdoor plans raise an alert; the owner can let TripMate re-plan rainy days on its own. Rain swaps use the group's indoor ideas first, then indoor places from the travel guide.
- **AI itinerary with guard rails** ([ai/app/research.py](ai/app/research.py), [ai/app/llm.py](ai/app/llm.py)): the model only chooses *from* the best-scored places in the travel guide: structured outputs restrict its answer to those place ids, so it can't invent a place or coordinates. Guide text and the traveller's notes are escaped and marked as data. Grouping by area, timing and weather stay in code. Any failure (no model, refusal, rate limit, timeout, too few picks) falls back to the rule-based planner. One switch ([llm.py](ai/app/llm.py)) supports Claude, a local Ollama model and any OpenAI-compatible API, and every caller still checks the model's answer, since not every provider enforces the schema.
- **Invite links** ([server/src/routes/invites.js](server/src/routes/invites.js)): 192-bit random tokens; only a SHA-256 hash is stored, like a password, and the token is shown once. Links expire, have a use limit (counted with a conditional `UPDATE` so two people can't both take the last place), and can be turned off. Re-opening a link you already used doesn't use it up.
- **Photo uploads** ([server/src/routes/photos.js](server/src/routes/photos.js)): the browser shrinks photos to 1600 px and makes thumbnails; the server reads the real type from the file's first bytes, so an SVG named `.jpg` is refused. Photos live in Postgres to keep one database; a bigger deployment would move the bytes to object storage (S3).
- **Immutable audit log**: enforced by a Postgres trigger, not just application code. Deleting a whole trip is the one case it allows.
- **RBAC returns 404 to non-members**, so trip ids can't be probed.

## Run it

### Locally: no Docker or Postgres install needed
Needs Node 20+ and Python 3.11+. From this folder (the one with this README):
```bash
npm run setup     # once: installs everything
npm run dev       # starts planner :8001, API :4000, web :5173
```
Open http://localhost:5173. Ctrl+C stops all three.

Without `DATABASE_URL`, the API uses **embedded Postgres** (PGlite, the real Postgres engine compiled to WebAssembly), saved to `server/.data/tripmate.tgz`. The very first start takes a little longer while it creates the database. Delete that file to start fresh. Changes are saved within a second, and always before the API stops (Ctrl+C or a restart), so nothing is lost.

In development the API restarts only when a file in `server/src` actually changes ([server/scripts/dev-runner.mjs](server/scripts/dev-runner.mjs)). Node's own `--watch` also fired on Windows when a file was merely read.

If a port is taken, the launcher names it; choose another with e.g. `$env:PLANNER_PORT=8011; npm run dev` (PowerShell).

### With Docker (production-like, real Postgres + pgvector)
```bash
docker compose up --build
# open http://localhost:8080
```
To put it on a real server with your own domain and HTTPS, follow [docs/DEPLOY.md](docs/DEPLOY.md): a step-by-step guide using `docker-compose.prod.yml` and Caddy.

To use your own Postgres locally, set `DATABASE_URL`; the API creates and updates the tables itself (it needs the `vector` extension available).

The first ticket upload downloads two small search models (about 200 MB) into `ai/.models`.

### Optional settings
| Variable | Where | Effect |
|---|---|---|
| `OLLAMA_MODEL` | ai | Free, on your computer: an [Ollama](https://ollama.com) model name such as `qwen3:8b`. Slow without a graphics card (a 2-day plan took about 4 minutes on a laptop CPU). `OLLAMA_URL` if it isn't on localhost. |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | ai | Any OpenAI-compatible API, including free tiers (Groq: `https://api.groq.com/openai/v1`, Gemini: `https://generativelanguage.googleapis.com/v1beta/openai`). Free tiers may use what you send to improve their products. |
| `ANTHROPIC_API_KEY` | ai | Paid: Claude chooses itinerary places and writes tips, and writes document answers (`ant auth login` also works). Without it, the planner uses its scoring rules and answers quote the best matching line. `TRIPMATE_LLM` = `auto` (first configured), `claude`, `ollama`, `openai` or `off`; `TRIPMATE_LLM_MODEL` picks the Claude model (default `claude-opus-5-5`); `LLM_TIMEOUT` in seconds. For `npm run dev` put these in `ai/.env` (see `ai/.env.example`); for Docker, in the root `.env`. |
| `WEATHER_WATCH=off`, `WEATHER_WATCH_MIN` | server | Turn off, or change how often (minutes) trips are checked |
| `RAIN_ALERT_MM`, `HEAT_ALERT_C` | server | Alert thresholds (default 5 mm, 38 °C) |
| `TRIPMATE_EMBEDDINGS=off`, `TRIPMATE_RERANK=off` | ai | Keyword-only document search (no model download) |
| `TRIPMATE_OCR=off` | ai | Store photos without reading their text |

### Tests
```bash
cd ai && .venv/Scripts/python -m pytest      # clustering, scheduling, re-planning, packing, documents, Claude step (faked)   (bin/ on mac/linux)
cd server && npm test                         # settlement, .ics/Maps export, API auth + validation, photo type checks
npm run e2e                                   # whole app: starts a throwaway copy with an in-memory database, 3 test users, ~90 checks
```
`npm run e2e` never touches your saved data. `E2E_ONLY=photos,invites npm run e2e` runs only some scenarios ([tests/e2e/scenarios/](tests/e2e/scenarios/)).

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs all of these, builds the website, and builds the Docker images on every push.

## Production checklist
Set `JWT_SECRET`, `AI_INTERNAL_KEY`, `POSTGRES_PASSWORD` and `CORS_ORIGIN`. The API refuses to start in production without `JWT_SECRET`.

## Next up
1. Delete my account (needs a rule for trips you own that others are on: hand them over or delete them)
2. Live flight status from an airline data provider (now a link out; free options are very limited)
3. Sending invite emails from the server (today the Email button opens your own email app with the link)
4. Photo storage in S3-style object storage when deployed, instead of Postgres
