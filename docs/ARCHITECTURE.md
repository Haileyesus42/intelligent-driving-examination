# Architecture

Modular monolith: one Node process serves the API and the built web app. SQLite holds the data.

```
 browser (React) ──HTTPS──> Fastify ──> repo/domain ──> SQLite
                              │            │
                              │            └── shared/ (scoring, appeal rules)
                              └── audit chain (same transaction as each change)
```

## Decisions that matter

1. **Rules live in `shared/`.** `scoreSession` and the appeal state machine are pure functions with unit tests. The server enforces them; the web only displays them.
2. **Only confirmed faults cost points.** Auto-overturned and override-overturned faults stay visible but score 0. A critical fault fails regardless of points.
3. **An override never acts alone.** Reviewer proposes, the AI challenger objects (deterministic text; it cannot decide), the reviewer escalates, a *different, assigned* second reviewer approves. Only then is the fault removed and the score recomputed, inside one transaction with the audit entry.
4. **Blind review.** Reviewer responses omit candidate name, ID and centre, and reviewers can only open sessions assigned to them. Enforced in the API, not the UI.
5. **Audit log.** Each row hashes the previous row. SQLite triggers block UPDATE/DELETE. `/api/audit/verify` recomputes the chain. This detects tampering; it does not prevent someone with full disk access from rewriting the whole chain (see gaps: anchor the head hash externally).
6. **Auth.** scrypt password hashes, JWT in an HttpOnly, SameSite=Strict cookie, plus a required `X-Requested-With` header on every write.
7. **Data as data.** The yard map and 0.25 s telemetry are stored in the database and served by the API, so a real track survey or device upload can replace the mock without UI changes.

## Data model

`users`, `rule_sets` (versioned), `tracks`, `sessions` (+ telemetry/observations JSON), `faults`, `appeals`, `appeal_events`, `oversight_snapshots`, `audit_events`. Migrations are in `server/src/migrations.ts` and are append-only.

## Scaling path

SQLite is right for one centre. For many centres: Postgres (the repo layer in `server/src/repo.ts` is the seam), object storage for video, a job queue for AI analysis. See design doc sections on cloud architecture.
