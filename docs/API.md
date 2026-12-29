# API

JSON over HTTPS. Errors: `{ "error": { "code", "message" } }`. All writes need header `X-Requested-With: fetena`. Auth is the `fetena_token` cookie from login.

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/health`, `/api/ready` | none | Liveness / readiness |
| GET | `/api/config` | none | `{ demoMode, version }` |
| POST | `/api/auth/login` | none | Rate limited. Same error for unknown user and wrong password |
| POST | `/api/auth/logout` | any | Clears cookie |
| GET | `/api/auth/me` | none | `{ user }` or `{ user: null }` |
| GET | `/api/sessions` | all | Reviewers: assigned sessions only, identity hidden |
| GET | `/api/sessions/:id` | all | Faults, score, telemetry, observations. Logs a `session.view` audit event |
| GET | `/api/tracks/:id` | all | Yard map data |
| GET | `/api/appeals`, `/api/appeals/:id` | all | Includes `allowedActions` for the caller |
| POST | `/api/appeals/:id/actions` | reviewer, second reviewer | Body is one of `uphold`, `propose{reasonCode,cite,text}`, `withdraw`, `escalate`, `second_decide{decision}` |
| GET | `/api/devices` | manager, auditor | Registered kits |
| POST | `/api/devices` | manager | Register `{kit, publicKey}` (Ed25519 PEM) |
| POST | `/api/devices/:id/revoke` | manager | Stops uploads immediately |
| POST | `/api/ingest/sessions` | device (signature) | See docs/INGEST.md |
| PUT | `/api/ingest/sessions/:clientRef/segments/:n` | device (signature) | Hash-verified video segment |
| GET | `/api/oversight` | manager, auditor | Mock snapshot today |
| GET | `/api/audit?limit=` | auditor | Newest first |
| GET | `/api/audit/verify` | auditor | `{ ok, count, headHash, brokenAtSeq?, reason? }` |

Status codes: 401 not signed in, 403 wrong role or missing CSRF header, 404 not found *or not yours*, 409 invalid action for the appeal's stage, 422 invalid input.

## Device and kit endpoints

- `GET /api/rulepack/public-key` (public): the key kits pin to verify rule packs.
- `POST /api/ingest/health`, `GET /api/ingest/rulepack`: device-signed, see INGEST.md.
- `GET /api/devices` now includes each device's latest `health` (or `null`). Device ids `B-nn` are base stations.

## Candidate portal
Staff (manager): `POST /api/sessions/:id/candidate-access` (returns `{code, expiresAt, appealUntil}`, once), `GET /api/sessions/:id/candidate-access` (manager, auditor: status only), `GET /api/candidate-requests` (manager, auditor), `POST /api/candidate-requests/:id/close {note}`.

Candidate (cookie `fetena_cand`): `POST /api/candidate/login {code, id}`, `POST /api/candidate/logout`, `GET /api/candidate/me`, `POST /api/candidate/appeals {faultId, text}`, `POST /api/candidate/requests {kind, note}`. See `CANDIDATE-PORTAL.md`.

