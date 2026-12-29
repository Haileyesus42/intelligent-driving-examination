# Device upload protocol

How an in-vehicle kit sends a test to the platform. The simulator `npm run sim-device` is a working reference client (`server/src/tools/sim-device.ts`).

## 1. Register a device (once, by a manager)

The kit makes an **Ed25519** keypair and keeps the private key on the device. A manager registers the public key:

`POST /api/devices` (manager cookie + `X-Requested-With: fetena`) with `{ "kit": "K-07", "publicKey": "<PEM>" }`. One kit id maps to one key. To rotate a key, revoke the device and register a new kit entry.

## 2. Sign every request

Headers on every ingest call:

| Header | Value |
|---|---|
| `X-Device-Id` | id returned at registration (`dev-xxxxxxxx`) |
| `X-Timestamp` | Unix time in milliseconds. Must be within 5 minutes of server time |
| `X-Signature` | base64 Ed25519 signature of `METHOD \n PATH \n TIMESTAMP \n SHA256_HEX(raw body)` |

The path is the URL path without the query string. The signature covers the exact bytes sent, binds the request to its method and path (so a signature cannot be reused elsewhere) and to a short time window. No cookies are used.

## 3. Upload the session

`POST /api/ingest/sessions` (JSON, up to 8 MB). Fields: `clientRef` (UUID chosen by the device), `startedAt`, candidate fields, `ruleSet {id, version}`, `trackId`, `telemetry {dt, samples[[t,x,y,heading,speed,accel]…]}`, `detections[]`, optional `observations`, and `integrity`. `integrity.segments` lists every video segment in upload order, either as bare SHA-256 strings (one default camera) or as `{camera, sha256}` objects (several cameras; camera names are `[a-z0-9_-]{1,30}`). The segment index in the PUT URL is the position in this list, across all cameras. optional `consent {confirmedAt, wordingVersion, wordingSha256, method: candidate_on_tablet|operator_attested|simulated, operatorId?}` (stored with a server-computed `check`: ok, timing, missing or simulated; a missing or badly timed record does not reject the upload but is flagged and audited), `integrity.tamperDetail[]` (`kind`: camera_lost, camera_blocked, enclosure_opened, power_fail, other; `tSec`) records what was seen, and `integrity.interrupted` marks a test that ended early.

- **The device reports what it saw; the server decides what it is worth.** A detection names a `ruleId`, the time and the measurements. Points, severity, domain and advice come from the server's rule catalogue. Points a device sends are ignored. An unknown `ruleId` rejects the whole upload.
- The server re-scores with the versioned rule set. `tamperEvents > 0`, any `tamperDetail`, or `interrupted: true` makes the session **invalid** with no automatic score, for manual review; the reason is kept in the session note. A base-station device (kit `B-nn`) cannot upload sessions (`403 wrong_device`).
- **Retries are safe.** Same `clientRef` and same bytes returns `200 {duplicate:true}`. Same `clientRef` with different bytes returns `409`.
- Result: `201 { sessionId, state, score, segmentsExpected }`.

## 4. Upload the video segments

`PUT /api/ingest/sessions/:clientRef/segments/:index` (`application/octet-stream`, up to 25 MB). The server hashes the bytes and compares with the hash declared in step 3. A mismatch is rejected (`422 hash_mismatch`) and logged. The "Video segments verified" figure in the replay is the count of segments the server actually received and hashed.

Segments can arrive in any order, over several connections, and be retried.

## 5. Kit health (every minute or so)

`POST /api/ingest/health`, signed like every device request, small JSON (up to 64 KB): `softwareVersion`, `uptimeSec`, `recording`, `diskFreeGb`, `diskTotalGb`, `camerasUp`, `camerasTotal`, `queued`, and optionally `batteryV`, `tempC`, `fixQuality`, `rtkFixedPct`, `rulePackVersion`, `network` (unmetered, metered, offline), `lastTestAt`, and for base stations `correctionClients`, `correctionBytesPerSec`. Only the **latest** report is kept (no history); heartbeats are not written to the audit chain. The response says whether the kit's rule pack is current: `{rulePack:{packVersion, upToDate}}`. Managers see the report on the Devices page, with plain-language flags (camera down, low battery, disk nearly full, silent kit).

## 6. Signed rule packs

`GET /api/ingest/rulepack` (device-signed) returns `{payload, signature}`: the detection thresholds as a JSON string and an Ed25519 signature over those exact bytes. `GET /api/rulepack/public-key` is public; a kit pins it once on a trusted network. The server's signing key is created on first start (`RULEPACK_KEY_FILE`, default next to the database, owner-only permissions). Losing the key means every kit must be re-pinned.

## Errors

`401 device_auth_failed` (bad signature, stale timestamp, unknown or revoked device; deliberately not specific), `404` unknown segment, `409` conflict, `422` invalid content, `429` rate limited (120 requests per minute).

## Audit

Registration, revocation, each accepted session, hash mismatches, completed video, and authentication failures for known devices are written to the audit chain.

## Not done yet

See `docs/PRODUCTION-GAPS.md`: segments are stored on local disk (no object storage or malware/format checks), there is no resumable upload for very large files, and the detections come from the device. The server does not yet re-run its own AI on the video.
