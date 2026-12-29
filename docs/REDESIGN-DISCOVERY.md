# Redesign discovery report (Step 0)

Repository at `b055c24` ("first commit"). No application code changed. Status: **waiting for your approval.**

Baseline from the earlier review: type-check passes after `npm run build -w shared` (it fails on a fresh clone without it). 173 tests; 172 passed in the full run, and the remaining ffmpeg timing test passed when rerun alone. `npm run build` and the e2e scripts were not run.

## 1. Decisions needed first

These block or reshape parts of the brief.

| # | Problem | Recommendation |
|---|---|---|
| D1 | **"Auditor" already means something else.** Today it is a read-only oversight role that sees candidate names, all sessions and the audit log. The brief uses it for people who independently score exams. | Keep `auditor` as oversight. Add an `assessor` role for independent scoring. |
| D2 | **Blind review and cabin video conflict.** A driver camera shows the candidate's face. Hiding the name does not make that review blind. Face blurring does not exist. | Until blurring exists, blind roles get exterior cameras and telemetry only, enforced by the server. |
| D3 | **Supervisor versus the two-human rule.** A supervisor who can decide alone would weaken it. | Add `supervisor` for assessor disagreements only. A supervisor can request more review or decide between assessments, never overturn a fault outside the appeal flow. |
| D4 | **Which result is official** when system, assessors and supervisor differ? This is a legal question. | Needs the licensing authority. Until then, show all, and label the system score "provisional". |
| D5 | **Anchoring.** Should assessors see system events before scoring? Seeing them biases the score. | Hide system score and events until submission. Make it a per-rule-set setting. |
| D6 | **"Use the existing transport."** There is none: no WebSocket, SSE or polling. | Start with polling (proposal A6). |

## 2. Current system

- **Stack:** React 18, React Router 7 and Vite (`web`); Fastify and SQLite (`server`); shared rules and types (`shared`); in-vehicle software (`edge`). Web has no component, icon, chart or i18n library.
- **Routes:** `/` `/login` `/candidate` `/sessions` `/sessions/:id` `/sessions/:id/report` `/live` `/appeals` `/appeals/:id` `/oversight` `/devices` `/requests` `/audit`.
- **Styling:** one `styles.css` (468 lines). A few colour variables using `light-dark()`; no type, spacing, radius or motion tokens.
- **State handling:** `useLoad` and `Async`/`Empty` give loading, error and empty. No offline detection or partial-data state. Permission-denied exists for guarded routes.
- **API:** see `docs/API.md`. Auth is a cookie plus `X-Requested-With` on writes.
- **Data:** users, rule_sets, tracks, sessions, faults, appeals, appeal_events, audit_events, devices, session_segments, device_health, candidate_access, candidate_requests, oversight_snapshots.

### Findings that change the design

1. **Live page is entirely hard-coded** (`pages/Live.tsx`): session S-0423, cameras, telemetry, integrity and events. The "1 live" chip and the live card on Sessions are too. Nothing calls the server.
2. **No video can be played.** Segments upload and are hash-checked, but no endpoint serves them.
3. **Cameras cannot yet be synchronised.** The segment manifest holds only camera and hash: no start time or duration. The kit records MPEG-TS with `-reset_timestamps 1`, so files carry no shared clock, and browsers do not play MPEG-TS natively.
4. **Replay is a drawing driven by telemetry** (map, cabin diagram, timeline, range slider, 1-8x). Timeline tracks are click-only; no custom keyboard shortcuts or frame step.
5. **No examiner data exists.** "Examiner versus system" figures come from a stored mock snapshot.
6. **Rule set is a demo:** 100 points, pass mark 70, seven detectors, no `critical` fault in the catalogue, one detection per rule per session.
7. **Reviewer assignment is not random**, although the appeal text says it is.

## 3. Capability matrix

| Requirement | Status | What is missing |
|---|---|---|
| Control room | Partial | Sessions list and device health exist. No action queue, alerts or live state |
| Live monitoring | **Not built** (UI mock only) | Live state, streams, events |
| Multi-camera grid | Not built | Media |
| Review workspace | Partial | Appeals only, one fault at a time. No assessor queue |
| Synchronised player | Partial | Telemetry clock and timeline work. No video, timing metadata, frame step or shortcuts |
| Evidence-linked events | Partial | Rule, time, measurements, source, confidence exist. No clip. Confidence is a formula, not a probability |
| AI assessment | Partial | Rule-based geometry detectors on the kit. No perception AI. Re-analysis and challenger text are scripted |
| Challenge an AI event | Partial | Appeal override flow exists (reviewer, then second reviewer) |
| Independent scoring | **Not built** | Model, API, role |
| Comparison and disagreement | Not built | Depends on independent scoring |
| Supervisor adjudication | Not built | Depends on D3 |
| Candidate report | Real | Print-ready |
| Internal evidence report | Not built | |
| Device administration | Real | Register, revoke, health |
| Users, roles, permissions, rule versions | Not built | Rule sets are versioned in the database but have no admin API |
| Candidate requests | Real | |
| Audit log and verify | Partial | Latest 500 only; no search, filter or paging |
| Analytics | Mock | Computed figures |
| Real-time status, offline | Not built | |
| Localisation | Not built | |

## 4. Information architecture

| New module | From | Notes |
|---|---|---|
| Control room (new home after sign-in) | `Sessions`, `Devices` health | Queue of items needing action |
| Sessions | `Sessions` | Dense, sortable, filterable table |
| Live | `Live` | Labelled "simulated" until A6 and A7 |
| Session workspace: Evidence / Events / Scoring / Comparison / Decision | `Replay`, then new | One place per exam |
| Reviews (appeals and assessments queue) | `Appeals` | Existing appeal flow kept unchanged |
| Reports | `Report` | Candidate report kept; internal report new |
| Oversight | `Oversight` | |
| Audit | `Audit` | |
| Administration | `Devices`, `Requests`, new | |

`Home`, `Login` and `Candidate` are outside the operations redesign unless you want them included.

### Role by module (proposed; new roles depend on D1 and D3)

| Module | manager | reviewer / 2nd | auditor | assessor (new) | supervisor (new) |
|---|---|---|---|---|---|
| Control room | yes | own queue | read | own queue | yes |
| Live | yes | no | read | no | yes |
| Session evidence | yes | assigned, blind | read | assigned, blind | yes |
| Scoring | no | no | read | own only | read after submit |
| Comparison / decision | read | no | read | after submit | yes |
| Appeals | read | act | read | no | read |
| Oversight | yes | no | yes | no | yes |
| Admin: devices, users | yes | no | read devices | no | no |
| Audit log | no | no | yes | no | no |

## 5. API additions

Each needs its own short proposal and your approval before implementation.

| ID | Priority | Addition | Unblocks |
|---|---|---|---|
| A1 | P1 | `GET /api/capabilities`: feature flags for honest UI states | Everything |
| A2 | P1 | Assessment model and endpoints: assignment, draft, submit (locks), per-item deductions with evidence time and rule version; server hides others' work until submit | Scoring |
| A3 | P1 | Comparison endpoint: system versus each submitted assessment | Disagreements |
| A4 | P1 | Segment timing in the signed upload (start time, duration per camera); edge change | Synchronisation |
| A5 | P1 | Authorised segment serving with access audit, and browser-playable media (package as fMP4/HLS) | Video player |
| A6 | P2 | Live session state, polled; kit sends progress | Control room, live |
| A7 | P3 | Live camera streaming | Live video |
| A8 | P2 | Adjudication endpoints | Supervisor |
| A9 | P2 | Audit search and paging; users and roles; rule set read | Audit, admin |
| A10 | P2 | Random reviewer assignment with workload and conflict rules | Integrity |
| A11 | P3 | Analytics computed from real assessments | Oversight |

## 6. Proposed order

1. **No backend change needed:** tokens and component gallery; app shell; dense tables; redesigned replay with keyboard control and an explicit "no video" state; offline and error states; Live page labelled simulated; A1 as a static web config until approved.
2. Proposals for A2 and A3, then scoring and comparison.
3. A4 and A5, then real synchronised video.
4. A6, A8, A9, then control room, adjudication and admin.

New dependencies likely to be requested: `axe-core` (accessibility tests) and, with A5, `hls.js`.

## 7. Not verified

- The UI was not run or screenshotted during this discovery; it is from the source and your screenshots.
- Nothing has been tested with real video or hardware.
- Camera codec is whatever the camera sends (the kit copies the stream), so browser playability depends on the hardware chosen.
