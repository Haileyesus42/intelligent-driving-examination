# What is real, what is mock, what is left

Be honest with partners and regulators about this list.

## Real and tested
- Scoring engine, appeal state machine, blind-review rules, role checks, audit chain and tamper detection (41 automated tests plus a browser end-to-end run)
- Auth hardening basics, config validation, rate limiting, security headers, health checks, dependency audit clean at build time
- The full UI flow for the mock data

## Mock (replace before real use)
| Item | Today | Needed |
|---|---|---|
| Sessions, candidates, faults, telemetry | Seeded sessions are scripted. **A signed upload endpoint now exists** (docs/INGEST.md) and is tested with a simulator, but no real kit exists to call it | Build the kit's edge software against that protocol |
| Video | Segments can be uploaded and hash-verified, stored on local disk. The replay still shows drawings, not video | Object storage, playback in the replay, access control and retention |
| AI perception and fault detection | None. Faults are pre-written | Models running on the evidence, validated on real footage |
| AI challenger | Fixed template text | An evidence-grounded assistant. It must stay unable to decide |
| Re-analysis | Pre-written outcome | Real automatic re-processing |
| Oversight figures | A static snapshot labelled "mock" | Computed from real examiner and system results |
| Users | 5 demo accounts, one shared password | Real accounts, SSO or MFA, password reset, user admin UI |
| Candidate access | Staff view only | Candidate portal with identity checks, appeal submission |

## Independent assessment
Built and tested, but a **dry run**: with no video, assessors judge from telemetry and the yard map only, so they cannot see mirror checks or signals and their agreement with the system proves nothing yet. No adjudication, no rule for which result is official, no conflict-of-interest check, and no user administration (assessor accounts exist only in freshly seeded demo data).

## Sample data
Drives are **simulated** by `server/src/seed/drive.ts` over a mock yard: plausible, not recorded. Camera-derived items (gaze, identity, camera readings, confidence) are invented, oversight figures are a fixed mock that is not computed from the sessions, and the live page is scripted. None of it is evidence of accuracy.

## Edge software (docs/EDGE.md): what is and is not real
- **Real and tested**: NMEA and OBD parsing, projection to the yard map, motion-based direction, 7 geometry/telemetry detectors, durable upload queue with retry, device key handling
- **Never run on real hardware.** No RTK receiver, car, camera or board was available. The simulator feeds correctly formatted text through the real parsers, which proves the logic, not the wiring, timing, noise or vibration of a real car
- **Not implemented**: mirror-check detection (needs driver-camera AI), signal timing, identity check, gaze, any video AI. Detections for MOVE_OFF_MIRROR and SIGNAL_LATE cannot come from this software yet
- **Placeholders**: detection confidence is a formula from RTK quality, not a measured probability. Thresholds are in each kit's config and can drift from the server's rule pack; they should be delivered as a signed rule pack
- **Policy to settle with the regulator**: one detection per rule per session is sent; repeated faults are not counted

- **Hardware software**: readers, multi-camera, health, signed rule packs, base-station relay, interrupted-test handling are built and tested against stand-ins (docs/HARDWARE-SOFTWARE.md). No real receiver, camera, OBD adapter or vehicle has been connected. The operator app is minimal and untested on a real tablet or Wi-Fi; consent is confirmed by the candidate on the tablet and stored with the session (with the operator's id), but the wording is an unreviewed placeholder, there is no signature or ID check, and withdrawal is not handled. UBX field layout is unverified
- **Hardware**: a plan, bill of materials and wiring diagram exist (docs/HARDWARE.md). **No hardware has been bought or built**; prices are unquoted estimates and receiver capabilities are marked VERIFY

## Engineering still to do
- **Ingest**: detections come from the device and the server does not re-run AI on the video; no resumable upload; segments on local disk; no content-type or malware checks on segments; key rotation is revoke-and-reregister; the device private key is only as safe as the kit's hardware (use a secure element or TPM)
- **Database**: SQLite is single-writer. Move to Postgres for multi-centre use; add backups and restore drills
- **Audit anchoring**: publish the chain head hash to an external store so a full rewrite is detectable
- **Reviewer assignment**: the second reviewer is drawn at random; the first is the reviewer with the fewest open appeals. Still needs workload balance for second reviewers and conflict-of-interest rules
- **Authorisation**: no per-centre scoping yet; add tenant isolation before more than one centre
- **Candidate data**: retention, deletion, consent records, data-subject access. Check Ethiopian data-protection requirements with counsel
- **Observability**: metrics, tracing, alerting; log shipping
- **Docker image and CI**: written but **not run**. The build environment had no Docker daemon, and the CI workflow has not executed on a real runner
- **Load and security testing**: none done. Commission a penetration test before go-live
- **Accessibility**: automated axe checks (WCAG 2.2 AA tags) pass on the signed-in pages at desktop, tablet and phone widths; not audited with a screen reader. Controls are 28 px with a mouse and 44 px with touch
- **Frontend redesign**: in progress, see FRONTEND.md. The Live page is still entirely scripted in the browser and does not call the server
- **Languages**: English only. Amharic and Afaan Oromo are needed
- **Legal and regulatory**: the scoring rules (ET-PRACTICAL-B) are a **demo rule set**, not the official test. Needs agreement with the licensing authority
- **Model licences**: check each AI model and dataset licence before commercial use

## Candidate portal
Built (mock data): release by code, sign-in, report, one appeal per test, data requests, blind-name masking. Still open: legal review of wording and the appeal window; notifications (SMS or email) and a stronger second factor; Amharic; written appeal outcomes; one appeal covering several faults; automatic AI re-analysis on appeal; automatic deletion after a request is approved. Details in `CANDIDATE-PORTAL.md`.

