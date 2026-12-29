# intelligent-driving-examination

**Fetena — evidence-based practical driving assessment platform**

Evidence-based practical driving-test assessment. Versioned rules decide; appeals need two blind reviewers; every action is in a tamper-evident audit log.

> **Status: working application on mock data. Not yet a production system.**
> Read [docs/PRODUCTION-GAPS.md](docs/PRODUCTION-GAPS.md) before using it for anything real. All sessions, candidates, scores and oversight figures are **mock data**; no real in-vehicle device, video or AI model is connected.

## What works today

- Public portal at `/`; staff sign-in at `/login`; a live-monitoring layout template at `/live` (no feed connected)
- A decision queue for each role; sessions list, full replay (map, driver view, speed, timeline, faults, evidence), candidate report (print-ready)
- Appeals: automatic re-analysis result, blind review, AI challenger, escalation, second-reviewer approval, score recalculation
- **Device upload** (signed, idempotent, hash-verified video): see [docs/INGEST.md](docs/INGEST.md). Try it with `npm run sim-device` while the server runs
- **Edge software** for the in-vehicle kit (RTK GPS and car-data parsing, on-device fault detection, offline-safe upload queue): see [docs/EDGE.md](docs/EDGE.md). Try it with `npm run edge -- init ...` (steps in that doc)
- Oversight dashboard (examiner vs system), hash-chained audit log with a verify button
- Roles: manager, reviewer, second reviewer, auditor. Reviewers never see candidate names
- Sign-in with HttpOnly cookies, rate limiting, security headers, input validation, CSRF header check

## Run it

Needs Node 22.

```bash
npm install
npm run dev        # API on :3000, web on :5173 (open http://localhost:5173)
```

Production-style run (one process serves API and web):

```bash
npm run build
JWT_SECRET=$(openssl rand -hex 32) NODE_ENV=production SEED_ON_START=true DEMO_MODE=true COOKIE_SECURE=false npm start
```

Sample data is simulated, not recorded: each candidate has their own drive from a motion model, and the fault readings are measured from it. A new database also gets earlier days of sessions, appeals, kits, requests and assessments (`DEMO_HISTORY=false` leaves them out). To regenerate, move the database file aside and restart.

Demo accounts (mock data only): `manager`, `r05`, `f02`, `f03`, `auditor`. Password for all: `Demo-Passw0rd!`

Docker: `cp .env.example .env`, set `JWT_SECRET`, then `docker compose up --build`. (Not verified in the build environment; see gaps doc.)

## Test it

```bash
npm run typecheck
npm test           # 173 tests
npm run build && npm run e2e        # real browser through the built server (needs Playwright)
npm run e2e:edge                    # real edge CLI against the real server, including an outage
npm run e2e:hardware                # live runtime: fake receivers, real ffmpeg cameras, base station, health, rule pack (needs ffmpeg)
```

## Configuration

See [.env.example](.env.example). In production the server refuses to start without `JWT_SECRET` (32+ chars); mock data and demo hints are off unless you turn them on.

## Layout

| Path | What |
|---|---|
| `shared/` | Scoring, appeal state machine, types and schemas. Used by server and web, so the rules cannot drift |
| `server/` | Fastify API, SQLite, audit chain, seed data |
| `web/` | React app |
| `edge/` | In-vehicle kit software: sensors, detectors, upload queue, CLI |
| `e2e/` | Browser smoke test, edge integration test and hardware integration test |
| `docs/` | Architecture, API, device protocol, edge software, hardware plan, production gaps |

- Candidate portal: `docs/CANDIDATE-PORTAL.md`
