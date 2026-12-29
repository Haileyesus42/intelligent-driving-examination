# Edge software (in-vehicle kit)

Runs on the kit's computer (a Linux single-board computer or mini PC with Node 22). It reads the sensors, records a test, finds faults, and uploads the result to the platform using the protocol in [INGEST.md](INGEST.md).

> **Status: tested in simulation only. It has never run on a real car, receiver or camera.** See "What is not proven".

## What it does

```
RTK receiver ──NMEA GGA/RMC/HDT──┐
Car (OBD-II adapter) ──speed,rpm─┼─> FrameBuilder ─> frames (4 Hz) ─> finalize ─> detectors ─> upload payload ─> Outbox ─> Uploader ─> platform
Reverse-lamp input ──────────────┘                                                                ▲
Camera encoder ──video segments (hashed)──────────────────────────────────────────────────────────┘
```

| Module | Job |
|---|---|
| `nmea.ts`, `obd.ts` | Parse receiver and car data. Checksummed; bad or partial lines are counted and dropped, never crash |
| `geo.ts` | WGS84 to the yard's own x/y metres using a surveyed origin and bearing |
| `pipeline.ts` | One snapshot per tick. Position older than 1 s becomes "no fix". Direction comes from real motion along the heading, so a backward roll is seen even if the speed sensor reads positive |
| `detectors.ts` | Fault rules computed from the recording and the surveyed track |
| `recorder.ts` | Pre-test check; builds the exact upload (telemetry, detections, video hashes) |
| `outbox.ts`, `uploader.ts` | Crash-safe queue and uploader: signed requests, retry with backoff, resume mid-upload |
| `identity.ts` | Ed25519 device key; refuses a key file other users can read |

### Rules detected on the device
`YARD_SPEED`, `HARSH_BRAKE`, `SLOPE_ROLLBACK`, `STALL`, `BAY_CORRECTIONS`, `SCURVE_BOUNDARY`, `KERB_DISTANCE`.

The device only says *what happened and when*. The server owns points and severity and re-scores. At most one detection per rule per session is sent.

### Offline behaviour
A finished test is written to disk completely and moved into place with one rename, so a power cut leaves a whole test or nothing. Upload progress is saved after every step; the same bytes are re-sent on retry, so the server recognises repeats. Network and server errors back off (2 s doubling to 5 min). A rejected test (bad content) is kept for inspection and not retried. An authentication failure waits 10 minutes (check the key, registration and the kit's clock).

## Try it (simulation)

```bash
npm run build
JWT_SECRET=$(openssl rand -hex 32) NODE_ENV=production SEED_ON_START=true DEMO_MODE=true COOKIE_SECURE=false npm start &   # the platform
npm run edge -- init --dir ./kit --kit K-41 --server http://localhost:3000
npm run edge -- register --dir ./kit --password 'Demo-Passw0rd!'      # demo shortcut; normally a manager registers the printed public key
npm run edge -- simulate --dir ./kit                                 # add --blocked-camera or --stall to try those cases
npm run edge -- upload --dir ./kit                                   # add --watch to keep sending
npm run edge -- status --dir ./kit
```

`npm run e2e:edge` does all of this automatically, including a network outage and a covered camera.

## Putting it on a real kit

The live runtime now exists: serial and TCP readers, an ELM327 client, GPIO inputs, an ffmpeg camera recorder, a UBX heading adapter, health reports, signed rule packs, a base-station relay and a service wrapper. See [HARDWARE-SOFTWARE.md](HARDWARE-SOFTWARE.md) for what each does, how it was tested (stand-ins only) and what must be verified on real hardware. Still to do for a real kit: survey the yard and set `calibration` and `track.json`; build the operator app; provision the key in a TPM or secure element; install the OS files in `edge/deploy/` after adapting and testing them.

## What is not proven

- **No hardware testing.** The live readers were exercised only against fake devices speaking the real wire formats. The simulator emits correctly formatted NMEA/OBD text from a scripted drive, with 1.5 cm position noise. Real receivers drop fixes, jump, lag and vibrate; real cars differ in PID support and rate. Expect to tune.
- **Detector numbers come from the scripted drive**, not a real test. The mock drive's S-curve crossing is 66 cm; the demo's story says 18 cm. They are different mock data.
- **Detection confidence is a placeholder** (a formula from RTK-fixed percentage), not a calibrated probability. Do not show it to candidates as one.
- **Thresholds** (speed limit, 30 cm rollback, 40 cm kerb, noise margin) are config values that mirror the demo rule set. The server now delivers them as a signed rule pack, and a test keeps the server's catalogue and the pack in step.
- **Not implemented**: mirror-check, signal timing, gaze and identity (need camera AI), a covered or blocked camera (a lost or stalled stream is detected; a black picture is not), remote software updates (rule packs change thresholds only).
- **Geometry assumptions**: wheel positions come from configured vehicle dimensions and a rigid antenna; kerb distance uses the nearest wheel at the final stop; one 2-D plane (no slope or height).
