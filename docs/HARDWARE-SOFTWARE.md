# Hardware software: what was built, what was tested, what was not

This is the software that lets the kit in [HARDWARE.md](HARDWARE.md) run. It answers the ten software gaps listed there.

> **Read this first.** Everything below was tested only against **stand-ins**: fake receivers that speak the real wire formats
> (NMEA, UBX, ELM327, RTCM bytes) over TCP, and real `ffmpeg` recording a synthetic test picture. **No real GNSS receiver, OBD
> adapter, IP camera, GPIO pin, battery or vehicle has been connected.** Where a real device's behaviour was assumed, it is
> marked **ASSUMED** and listed under "Verify on hardware".

## The ten gaps

| # | Gap from HARDWARE.md | Status | Where |
|---|---|---|---|
| 1 | Multi-camera uploads | Done and tested end to end | server `ingest.ts`, migration 3; edge `recorder.ts`, `camera.ts` |
| 2 | Serial / OBD / GPIO readers | Done; tested with fakes only | `stream.ts`, `elm327.ts`, `inputs.ts`, `runtime.ts` |
| 3 | Heading adapter if no `HDT` | Done; message layout **ASSUMED** | `ubx.ts` |
| 4 | Video only on unmetered network | Done and tested end to end; the network signal is a file you must provide | `uploader.ts`, `deploy/fetena-network-dispatcher` |
| 5 | Hardware tamper inputs | Enclosure switch and camera loss done; **blocked or covered camera NOT done** | `runtime.ts`, `camera.ts` |
| 6 | PPS clock and graceful shutdown | Power-fail save done and tested; PPS is configuration only, untested | `service.ts`, `deploy/chrony-gnss.conf` |
| 7 | Operator app | Done: a tablet web page served by the kit; tested in a real browser. Not tested on a real tablet or over real Wi-Fi | `operator.ts` |
| 8 | Kit health reporting | Done and tested end to end, shown on the Devices page | `system.ts`, server `routes/ingest.ts`, web `Devices.tsx` |
| 9 | Base-station service | Done and tested end to end | `base.ts`, `service.ts` |
| 10 | Signed rule packs | Done and tested end to end | `rules.ts`, server `rulepack.ts` |

## How it fits together

```
 receiver ──serial/TCP──▶ GnssSplitter ──NMEA──▶ FrameBuilder ─┐
   ▲   (NMEA + UBX bytes)        └──UBX heading──▶             │   4 Hz
   │ RTCM corrections                                          ├──▶ Recorder ──▶ Outbox ──▶ Uploader ──▶ platform
 base station ◀── relay ◀── base receiver     OBD adapter ──▶ Elm327 ─┤              ▲         (signed; video only
                                          reverse / tamper / power GPIO ─┘   cameras ─┘          on unmetered link)
                                                                     (ffmpeg, copy, segmented)
```

- **`LiveKit`** (`runtime.ts`) reads all the live sources, keeps the latest picture, and when asked runs a test.
- **`startKitService`** (`service.ts`) wraps it with background upload, health reports, rule-pack refresh and shutdown handling.
- Losing the network never stops recording. Everything that talks to the platform is best effort and retried.

## Behaviour worth knowing

**Cameras run all the time, but keep nothing until a test starts.** The pre-test check needs to see live video, so each camera's
`ffmpeg` runs in standby and deletes its segments unseen. When a test begins the segment already being written is kept, so a
test can include up to one segment (10 s by default) of **pre-roll** from just before the start. Tell candidates and get the
consent wording right for that. Between tests the cameras restart, so for a few seconds after a test the check fails; that is correct.

**A test that cannot be trusted is never scored automatically.** The server marks a session `invalid` with no score when:
the kit reports tamper (a camera lost, the enclosure opened), or the test was interrupted (power failure, shutdown). The reason
is kept (`tamperDetail`, `interrupted`) and shown on the session. An interrupted test should be offered again free of charge.

**Video is a separate matter from the session record.** The small record always uploads. Large video waits for an unmetered
network. If the network type is unknown the kit assumes metered. A manager sees "verified 0 of N" until the video arrives.

**Heading from two antennas, or refuse.** With `heading: "ubx"` the kit accepts a heading only if the carrier solution is
fixed, the reported accuracy is under the limit (1° by default), and the measured antenna separation matches the installed one
(±5 cm by default). Otherwise no heading is used and the pre-test check fails. It never guesses.

**Rule packs.** The server signs the detection thresholds (Ed25519). A kit pins the server's public key once
(`fetch-rules --pin`, on a network you trust), then accepts only packs signed by that key, never an older version than it holds, and
re-verifies the stored file every time it starts. A new pack applies at the next restart, never mid-test. A test's server-side
rule check and the kit's detector read the same numbers; a server test fails if they drift apart.

**Base station.** It relays correction bytes unchanged to every car that connects. There is no authentication on the relay.
Anyone on the yard Wi-Fi can read corrections, and anyone who could inject bytes into a car's connection could feed it bad ones.
Use a strong Wi-Fi password and do not expose the port beyond the yard network.

## The operator app

The kit serves a page for the tablet. The tablet joins the kit's own Wi-Fi and opens `http://<kit address>:8080`. Enable it with an
`operator` section in `kit.json`. Each operator has an ID and a PIN of 6 to 12 digits (PINs must differ; without at least one operator the kit refuses to start):

```json
"operator": {
  "port": 8080, "host": "0.0.0.0", "centre": "Pilot yard 1", "categories": ["Private car", "Motorcycle"],
  "operators": [ { "id": "abebe.k", "name": "Abebe K.", "pin": "482915" }, { "id": "sara.t", "name": "Sara T.", "pin": "730264" } ],
  "consent": { "version": "2027-01-am", "text": "<the wording your lawyer approved>", "mode": "candidate",
               "labels": { "agree": "<in the candidate's language>", "decline": "<…>", "idPrompt": "<…>" } }
}
```

**The flow**

1. The operator signs in with their own ID and PIN. A readiness card (RTK fixed, each camera, why not ready) updates live.
2. The operator enters the candidate's name, ID digits and category, then taps **Hand tablet to candidate**. Nothing is recording yet.
3. The candidate sees the wording in large text, **re-types their own ID digits** (they must match what the operator entered; three
   misses cancel the hand-over) and taps **I agree** or **I do not agree**. The wording and button labels come from config, so they can be in Amharic or any language.
4. Agree: the test starts and the screen shows a running timer with an End test button (asks to confirm). Do not agree: nothing starts,
   the operator sees a note, and the refusal is written to the kit's log. A hand-over left unanswered expires after 5 minutes.

- **Security:** five wrong sign-ins lock sign-in for 60 s; the session cookie is HttpOnly and SameSite=Strict and expires after 12 h;
  writes need a custom header so another website cannot trigger them from the operator's browser; 16 KB body limit; an unknown
  operator ID and a wrong PIN give the same answer. **It is plain HTTP.** The kit's Wi-Fi must use WPA2 or WPA3 with a strong password;
  the PIN keeps out a bystander but does not protect against someone who can read the traffic. PINs sit in `kit.json`, so that file
  must be readable only by the kit's user.
- **Consent:** at the moment the candidate agrees the kit builds a record (time, wording version, SHA-256 of the exact wording, method
  `candidate_on_tablet`, operator id) and signs it into the session upload. The live kit refuses to start any test without one,
  whichever interface is used. `"mode": "operator"` keeps the older tick-box flow (method `operator_attested`) for bench use only. In
  `candidate` mode the operator cannot start a test without handing the tablet over.
- **Not included:** no booking lookup, no ID document check, no way to correct a name after starting, no "re-test" flow,
  and no results screen on the tablet (the platform decides the result after upload). The candidate name is typed by hand.
- **Interrupted tests:** if power fails mid-test the kit saves the test as interrupted by itself; the tablet then shows the kit as not recording.

## Consent record

| Server check | Meaning | Shown on the replay as |
|---|---|---|
| `ok` | Confirmed from 1 minute after to 3 hours before the test started | "Candidate confirmed on the tablet, <time>, wording <version>, operator <id>" (red if only operator-attested) |
| `timing` | Confirmed after the test began, or long before it | red: "… the time does not fit the test" |
| `missing` | The kit sent no consent record (an older kit) | red: "None recorded" |
| `simulated` | The simulator or seeded mock data | "Simulated (mock data)" |

A session without consent is **still accepted and stored** (dropping evidence helps nobody) but flagged, and the outcome is written to the audit chain.

**What this does and does not prove.** It proves that, at a recorded time, someone using the candidate-facing screen agreed to a specific
wording, that they knew the ID digits the operator had entered, and which operator was present; and the record cannot be altered after
upload (it is covered by the device signature and the audit chain). It does **not** prove who that person was: the operator holds the
tablet and could tap agree and type the digits themselves; there is no signature, photo or ID check; and the digits are a weak secret
(short, often known to the operator). Treat it as a record of process, good for a dispute about whether candidates are asked, not proof that a
specific person agreed. Stronger options are a drawn signature, a photo, or checking the ID document against the booking.

**The default wording is a placeholder** (`DRAFT-0`, marked "NOT REVIEWED"). Have a lawyer write the real text, in the candidate's
language, covering what is recorded (video, position, face if analysed), who sees it, how long it is kept and how to withdraw. Change
the `version` whenever the text changes. Withdrawal and deletion requests are not handled by any software here.

## Using it

```bash
# car kit (in kit.json add a "hardware" section, see edge/src/config.ts hardwareSchema)
fetena-edge init --kit K-07 --server https://platform.example
fetena-edge register --password …          # a manager can also register the printed key through the API
fetena-edge fetch-rules --pin              # once, on a trusted network
fetena-edge run                            # tests start from the tablet page; the console only has check | stop | status | quit

# yard base station (kit id B-01; hardware.gnss is the base receiver)
fetena-edge base --port 2101
```

Example `hardware` section for a receiver on a serial port with dual-antenna heading, an OBD adapter on Bluetooth serial and two cameras:

```json
"hardware": {
  "gnss": { "kind": "serial", "path": "/dev/fetena-gnss", "baud": 115200 },
  "heading": "ubx", "ubx": { "offsetDeg": 0, "maxAccDeg": 1, "baselineM": 1.2, "baselineToleranceM": 0.05 },
  "corrections": { "host": "192.168.50.10", "port": 2101 },
  "obd": { "kind": "serial", "path": "/dev/rfcomm0", "baud": 38400 },
  "reverseLamp": { "path": "/sys/class/gpio/gpio17/value" },
  "tamperSwitch": { "path": "/sys/class/gpio/gpio27/value" },
  "powerFail": { "path": "/sys/class/gpio/gpio22/value" },
  "cameras": [ { "name": "front", "url": "rtsp://user:pass@192.168.50.21/stream1" },
               { "name": "cabin", "url": "rtsp://user:pass@192.168.50.25/stream1" } ],
  "unmeteredFile": "/run/fetena/network"
}
```

`offsetDeg` is how the antenna pair is turned relative to the car's nose (0 if antenna A is at the rear and B at the front on
the centreline). Camera passwords sit in this file, so it must be readable only by the kit's user.

## Tested, and how

| What | How | Result |
|---|---|---|
| UBX parse, accuracy and baseline checks, mounting offset | unit tests | pass |
| Mixed NMEA/UBX stream, byte-at-a-time, corrupt frames, junk | unit tests | pass |
| ELM327 init, polling, "NO DATA", adapter going silent | unit tests with a fake adapter | pass |
| GPIO debounce, unreadable input is not "off" | unit tests with files | pass |
| Camera segments are valid H.264, ordered; lost and stalled cameras | **real ffmpeg**, synthetic picture | pass |
| Standby keeps nothing | real ffmpeg | pass |
| Rule pack: unpinned, wrong key, older, invalid, edited by hand | unit tests | pass |
| Base relay: same bytes to every car, rate, client count | unit test with real sockets | pass |
| Video deferred on metered link, then sent | unit test | pass |
| Server: per-camera verification, interrupted, tamper detail, health, base station cannot upload, rule pack signature, kit and server thresholds agree | 11 new server tests | pass |
| Whole chain: real server + real `run` and `base` processes + fake receivers + real ffmpeg cameras: normal test, video held then released, per-camera verification, enclosure opened, power failure, health on the Devices page, corrections reach the receiver, rule pack installed, service stays up with empty stdin | `npm run e2e:hardware` (22 checks) | pass |
| Devices page flags a kit with a camera down and a low battery | browser test | pass |
| Operator API: per-operator sign-in, lockout, header check, hand-over, ID match and 3-strike cancel, decline, expiry, not-ready, operator cannot bypass the candidate, bench mode, session expiry | 21 unit tests | pass |
| Consent: stored, flagged when missing or badly timed, simulated labelled, malformed rejected, audited; live kit refuses to start without it | 6 server tests, 2 edge tests | pass |
| Operator page in a real browser at tablet size against the real kit process: wrong PIN, sign in as an operator, hand over, wrong ID refused, decline starts nothing, agree starts recording, timer, end and queue | `npm run e2e:hardware` | pass |

## Verify on hardware (not yet possible)

1. **UBX layout.** `NAV-RELPOSNED` field offsets, units and flags in `ubx.ts` were written from memory of the u-blox
   interface description. Capture real output from the chosen receiver, compare against its datasheet, and fix the parser. If the
   receiver sends `HDT` instead, set `heading: "nmea"` and the UBX code is not used.
2. **Receiver configuration.** Which messages the receiver sends, at what rate and on which port, is set on the receiver, not
   by this software. Nothing here configures it.
3. **ELM327 behaviour.** Real adapters differ (timing, echo, protocol search). The client follows the common command set;
   test each adapter and each car model. Bluetooth pairing is an OS task not covered here.
4. **GPIO.** The inputs read files containing `0` or `1`. How a pin appears as such a file, its pull-up and its polarity
   (`invert`) depend on the board and wiring. Debounce uses three polls at 100 ms; tune it on the real contact.
5. **Real cameras.** RTSP URLs, codecs (H.265 into MPEG-TS), reconnect behaviour and timestamps vary by camera. Segments
   cut at keyframes, so the camera's keyframe interval must be about the segment length or shorter.
6. **PPS and chrony.** Whether the board exposes `/dev/pps0`, and the chrony settings, are untested.
7. **Clock offset.** The kit measures its clock against the time in the receiver's `RMC` message using arrival time. Serial
   buffering inflates that number; a proper reading uses chrony's own tracking. Treat the reported offset as a rough check.
8. **Power-fail save time.** How long the hold-up lasts versus how long a save takes (a long test, a slow disk) is unmeasured.
9. **Thermal and load.** CPU load with six streams, and disk writes over a full day, are unmeasured.

## Known gaps in this software

- **Operator app is minimal** (see above): no booking lookup, ID check or re-test flow, and untested on a real tablet. Consent confirmation is a process record, not proof of identity (see above).
- **A covered or blocked camera is not detected.** A lost or stalled stream is; a camera that streams a black or blocked
  picture is not (the earlier simulation modelled it as an event, but no image analysis exists).
- **Camera link-down is detected from the video stream stopping,** not from the network switch's port status.
- **The yard calibration is a hand-edited config** (origin and bearing from a survey). No calibration tool exists.
- **Candidate consent** is not captured by the kit.
- **The base relay has no authentication or encryption.** See above.
- **The device key is a file** (owner-only permissions), not stored in a TPM or secure element.
- **One rule set per kit.** A pack changes thresholds, not which rules exist or how they are measured.
- **The health flags use default limits** (disk 10%, temperature 70 °C, battery 11.8 V, no report for 5 min) that are guesses
  to tune from real use.
- **Detection confidence** is still a placeholder formula, not a calibrated probability.
