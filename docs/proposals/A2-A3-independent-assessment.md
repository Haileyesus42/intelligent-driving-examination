# API proposal A2 + A3: independent scoring and comparison

Status: **approved and built**, with the four suggested decisions. Differences from the text below: `/api/tracks/:id` (yard geometry, no personal data) is open to assessors, and assessor columns are ordered by name.

## 1. What it does

A manager assigns a finished session to assessors. Each scores it alone, without seeing the system's result or each other's. Submitting locks the score. A comparison then shows system and assessors side by side.

Assessments are **advisory**: they never change faults, the system score, the appeal flow or the candidate report.

## 2. What an assessor can judge today

Recorded video cannot be played (A4, A5). Until it can, an assessor has only telemetry and the yard map, so they **cannot judge mirror checks, signalling, seat belt or anything seen by camera**. Build and test this now, but do not present its agreement figures as validation of the system until video exists.

## 3. Access changes (required first)

- **Fix a fail-open rule.** `mayViewSession` lets any role that is not a reviewer open every session. A new role would get full access. Change it to an allow-list: `manager` and `auditor` see all, reviewers see assigned appeals, everyone else gets nothing.
- Add the role `assessor`.
- `/api/sessions*` and `/api/appeals*` currently require only sign-in. Add explicit role lists that exclude `assessor`. Assessors read evidence **only** through `/api/assessments/:id`.

| Action | manager | auditor | assessor | reviewers |
|---|---|---|---|---|
| Assign, void unsubmitted | yes | no | no | no |
| List assessments | all, status only until submitted | same | own | no |
| Read evidence, edit draft, submit | no | no | own | no |
| Comparison | yes | yes | after own submission | no |

Drafts are readable only by their author.

## 4. Endpoints

All require the session cookie; writes require `X-Requested-With: fetena`. Errors use `{ error: { code, message } }`. An assessment that is not yours returns 404.

### `POST /api/sessions/:id/assessments` (manager)

```ts
body: { assessorIds: string[] }            // 1 to 5, distinct
201:  { assessments: { id: string; assessorId: string; status: 'draft' }[] }
409 already_assigned · 422 not_an_assessor · 422 session_not_scorable  // only pass or fail
```

### `GET /api/users?role=assessor` (manager)

```ts
200: { users: { id: string; name: string }[] }
```

### `GET /api/assessments`

```ts
200: { assessments: { id; sessionId; category; status: 'draft'|'submitted'|'voided';
                      assignedAt; submittedAt: string|null; assessorName?: string }[] }  // name: manager and auditor only
```

### `GET /api/assessments/:id` (its assessor)

An allow-list of fields, built separately from the session response:

```ts
200: {
  id; sessionId; category; status; revision: number;
  rules: { id; version; passMark; failOn; domains; items: { ruleId; title; domain; severity; points; limit }[] };
  telemetry: { dt; samples }; trackId;
  phases: [number, number, string][];
  integrity: { segmentsVerified; segmentsTotal; tamperEvents; rtkFixedPct };
  draft: { entries: { ruleId: string; timeSec: number; note: string }[]; note: string };
}
```

**Never included:** candidate name, reference or centre; start time; system faults, score or result; gaze, identity and positive observations; consent record; appeals.

### `PUT /api/assessments/:id/draft` (its assessor)

```ts
body: { revision: number; entries: { ruleId: string; timeSec: number; note?: string }[]; note?: string }
200:  { revision: number }
409 stale_revision · 409 locked · 422 unknown_rule · 422 time_out_of_range
```

Every deduction needs a rule and an evidence time. At most 100 entries; notes at most 500 characters. The client never sends points.

### `POST /api/assessments/:id/submit` (its assessor)

```ts
body: { revision: number }
200:  { status: 'submitted'; total: number; passed: boolean }
409 stale_revision · 409 locked
```

The server takes points, domain and severity from the session's rule version and scores with the existing `scoreSession`.

### `POST /api/assessments/:id/void` (manager)

```ts
body: { reason: string }   // 10 to 500 characters
200:  { status: 'voided' }
409 locked                 // submitted assessments cannot be voided
```

So a manager cannot discard a result that disagrees. Removing a submitted one belongs to adjudication (A8).

### `GET /api/sessions/:id/comparison`

```ts
200: {
  system: { total; passed };
  assessors: { assessmentId; name?: string; status; total: number|null; passed: boolean|null }[];  // assessors see no names
  items: { ruleId; title;
           system: { points; timeSec } | null;
           assessors: ({ points; times: number[] } | null)[];   // null = not submitted, never zero
           differs: boolean }[];
}
403 submit_first            // an assessor who has not submitted
```

Items are matched by rule. An assessor may record a rule more than once; points are summed. The system records each rule at most once per session, so repeats show as a difference. Filtering to disagreements is done in the browser.

## 5. Data

Migration 5:

- `users.role` gains `assessor`. SQLite must rebuild the table to change a `CHECK`, so `migrate()` needs to switch foreign keys off around that one migration and run `foreign_key_check` before committing. Test on a copy of a populated database.
- `assessments(id, session_id, assessor_id, status, revision, note, assigned_by, assigned_at, submitted_at, total, passed, voided_by, voided_at, void_reason)`; unique `(session_id, assessor_id)` among assessments not voided.
- `assessment_entries(assessment_id, n, rule_id, time_sec, note, points, domain, severity)`.
- Triggers that reject changes to submitted assessments and their entries.
- The scoreable rule list moves into the versioned `rule_sets.body` as `items`. Today it lives in `server/src/seed/data.ts` and is not versioned.

Demo mode seeds two assessor accounts.

## 6. Audit events

Written in the same transaction as the change.

| Action | Detail |
|---|---|
| `assessment.assign` | session, assessor |
| `assessment.view` | (evidence opened) |
| `assessment.submit` | total, passed, entry count, SHA-256 of the entries |
| `assessment.void` | reason |
| `comparison.view` | |

Draft saves are not logged.

## 7. Tests

- An assessor gets 403 or 404 on every existing staff route; a test walks the route table so new routes cannot be missed.
- The evidence response contains exactly the listed keys, and no candidate name, system fault or score.
- One assessor cannot read, edit or submit another's assessment.
- Comparison is refused before submission and allowed after; drafts never appear in it.
- Submitted assessments cannot change, through the API or direct SQL.
- Points come from the rule version; a client-sent `points` is ignored.
- Stale revision is rejected; void works only before submission.
- Submitting changes no fault, session score, appeal or candidate report.
- The migration keeps all existing data and foreign keys; the audit chain verifies.
- End to end: assign two, score both, compare.

## 8. Frontend, once approved

"My assessments" list, score sheet beside the evidence player, assignment panel for managers, comparison tab with a disagreements filter. The preview screens show the layout.

## 9. Decisions for you

| # | Question | Proposed |
|---|---|---|
| 1 | Build before video works? | Yes, labelled a dry run |
| 2 | Show assessors the driver-gaze track? It is the system's own perception | No |
| 3 | Assessors per session | Manager chooses, 1 to 5; screen suggests 2 |
| 4 | Who assigns, and by hand or at random? | Manager, by hand first |

Not covered: supervisor adjudication (A8) and which result is official. That second question needs the licensing authority.
