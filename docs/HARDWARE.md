# Hardware plan: car kit and yard base station

> **Read this first.** This is a design and a shopping plan. **Nothing here has been built, bought or tested.** Part classes and prices come from general knowledge, not live quotes, and several receiver capabilities are marked **VERIFY** because I could not confirm them against datasheets in this environment. Treat every price as a rough range and get supplier quotes before committing money.

![Kit wiring and data flow](kit-wiring.svg)

Machine-readable BOM: [hardware-bom.csv](hardware-bom.csv). Software it serves: [EDGE.md](EDGE.md), [INGEST.md](INGEST.md).

## 1. What the software needs from the hardware

The edge software ([edge/](../edge)) is already written against specific inputs. The hardware must provide exactly these, or the software changes.

| Software expects | Hardware that provides it | Risk |
|---|---|---|
| NMEA `GGA` (position, fix quality), `RMC` (speed, time), `HDT` (heading) at 4 Hz or more | Dual-antenna RTK GNSS receiver | **VERIFY** the chosen receiver emits `HDT`. Some modules give a UBX relative-position message instead; that needs a ~50-line adapter |
| OBD-II mode 01 PID `0D` (speed) and `0C` (rpm) | Read-only OBD-II adapter | Older cars, many motorcycles and three-wheelers have no OBD-II. Speed falls back to GPS; rpm (stall detection) is lost |
| Reverse lamp on/off | Isolated tap on the reverse-lamp wire | Intrusive; see 3.5 |
| Video as rolling segments, hashed | Cameras that encode video themselves, copied to disk | Software supports one stream today; several cameras need a protocol change (section 8) |
| A clock close to true time | GNSS time (PPS) | Software measures offset; PPS discipline not yet set up |
| A tamper signal | Enclosure switch, camera link loss | Software has `reportTamper()`; nothing calls it from hardware yet |

## 2. Position and heading: the part that decides accuracy

- **Own base station, not a public network.** A fixed base at the yard sends corrections to every car. I could not verify that a usable public correction network (CORS/NTRIP) exists in Ethiopia, so the plan does not depend on one. A yard is small (about 150 × 90 m in the demo), so a short baseline gives fast, reliable fixed solutions.
- **Two antennas for heading.** Rollback, wheel positions and kerb distance all need the car's direction. Direction from movement alone fails when the car is still or reversing. Dual-antenna heading works at standstill.
- **Rule of thumb for error:** heading error ≈ antenna position error ÷ baseline. With about 1 cm relative error over 1 m, that is **about 0.6°**. At a 2 m lever arm (antenna to far wheel) that is **about 2 cm** of sideways error, on top of about 2 cm position error.
- **Consequence for the software:** the edge default `boundaryNoiseCm = 3` looks **optimistic**; a 4–5 cm margin is more defensible until measured. Decide it from field data, not from this estimate.
- **Short vehicles lose accuracy:** a three-wheeler or motorcycle cannot carry a 1 m baseline, so heading is worse. Plan a separate kit (section 6).
- **Cost note:** the receiver is the most uncertain line ($350–1,000): two single receivers, one heading-capable module or a premium receiver all work differently. Bench-test one before buying many.

## 3. Design decisions

### 3.1 Cameras: encode in the camera, not the computer
Many small single-board computers have **no hardware video encoder** (VERIFY for the board you pick). Encoding 6 streams in software would overwhelm them. So use **PoE IP cameras that encode H.264/H.265 themselves** and copy the stream to disk without re-encoding (the `ffmpeg -c copy` approach in EDGE.md). One cable per camera carries data and power.

### 3.2 Storage and upload numbers
At 2–4 Mbps per camera, six cameras make 12–24 Mbps, which is **0.9–1.8 GB per 10-minute test**. A 512 GB drive holds about **250 tests**. Over a 10 Mbps mobile uplink (assumed), one test takes **12–24 minutes** and costs real mobile data. **So upload video over yard Wi-Fi or a wired link, and send only the small session record over mobile.** The uploader does not do this yet (section 8).

### 3.3 Power
Estimated draw 45–70 W (computer, receiver, six cameras, switch, router). A 12 V 20 Ah LiFePO4 battery gives about **4.5 h at 45 W and 2.9 h at 70 W** (85% usable). Options:
- **Portable (recommended for the pilot):** battery only, no vehicle wiring, so install is fast and nothing in the car is modified. Swap or recharge at lunch.
- **Permanent test cars:** a dedicated, fused feed from the vehicle battery with the kit battery as a buffer. Never share a circuit with safety systems.
A hold-up capacitor or battery and a power-fail signal let the computer shut down cleanly so the last test is not corrupted.

### 3.4 Vehicle data
Read-only OBD-II. Cheap clone adapters are unreliable; buy a reputable one and **test each car model** because PID support varies. The kit never writes to the vehicle bus.

### 3.5 Reverse lamp (the awkward one)
Rollback detection needs to know whether the driver selected reverse. Options:
- **A. Fused tap through an opto-isolator** on the reverse-lamp wire (recommended for dedicated test cars; reliable, needs a one-time harness).
- **B. Light sensor clipped near the reverse lamp** (no wiring; needs field testing in sunlight, unproven).
- **C. Drop the rollback rule** for kits without A or B.
Never connect a vehicle wire straight to a computer pin: use isolation and a fuse.

### 3.6 Tamper and integrity
Sealed enclosure with tamper-evident seals and a switch wired to an input. Camera cable unplugged (link down on the switch) should also count as tamper. The software already hashes video and signs uploads; the hardware must make interference visible, not impossible. Store the device key in a **TPM or secure element**, not a file, for production.

### 3.7 Time
Feed the receiver's PPS pulse to the computer so its clock follows GNSS time. The software already reports clock offset; PPS makes it small and trustworthy.

### 3.8 Environment
Yards are dusty and hot: sealed enclosure, no open fans (conduction or filtered fan), exterior cameras IP67, vibration-proof connectors and strain relief on every cable. Test at high cabin temperature in direct sun; a closed car in the sun gets far hotter than the weather forecast.

## 4. Bill of materials

Rough ranges, USD, **excluding shipping, import duty, VAT and labour.** Verify everything.

### 4.1 Car kit (full: 4 exterior + 2 cabin cameras)

| Group | Item | Qty | Unit (USD) | Line (USD) | Notes |
|---|---|---|---|---|---|
| Position | Dual-antenna RTK GNSS receiver (heading capable) | 1 | 350–1000 | 350–1000 | Needs GGA+RMC+HDT NMEA at >=4 Hz. Candidates: u-blox ZED-F9P x2 boards, ZED-F9H board, or Septentrio mosaic-H. VERIFY it outputs HDT (some modules give UBX relative-position instead) |
| Position | Multi-band GNSS antenna | 2 | 60–130 | 120–260 | Survey-grade, with ground plane, magnetic roof mount. Baseline between the two >= 1 m, along the car's centreline |
| Position | Antenna cable (low-loss, SMA/TNC) + roof pass-through | 2 | 10–30 | 20–60 | Short runs; seal the door/window pass-through |
| Compute | Single-board computer, 8 GB (e.g. Raspberry Pi 5 class) with active cooling | 1 | 80–300 | 80–300 | Or an industrial fanless PC (upper end). Many SBCs have NO hardware video encoder, so use cameras that encode on-board |
| Compute | NVMe SSD 512 GB (endurance-rated) + carrier board | 1 | 70–160 | 70–160 | ~250 ten-minute 6-camera tests of local buffer |
| Compute | Real-time clock + supercap/battery hold-up | 1 | 10–40 | 10–40 | Clean shutdown when power drops |
| Video | Weatherproof PoE IP camera, H.264/H.265, RTSP, wide angle | 4 | 40–120 | 160–480 | Front, rear, left, right. Exterior magnetic mounts + safety tether. Choose ones with on-board encoding |
| Video | Indoor PoE camera for the cabin (driver face / cabin wide) | 2 | 35–100 | 70–200 | Driver face camera needs good low-light and anti-glare behaviour (sun glare broke the demo's mirror check) |
| Video | PoE switch, 8-port, 12 V input, industrial | 1 | 50–120 | 50–120 | Total PoE budget >= 40 W |
| Network | 4G/LTE router with Wi-Fi (kit Wi-Fi + uplink) | 1 | 80–200 | 80–200 | Check Ethiopian operator bands and ECA type approval |
| Vehicle link | OBD-II adapter, read-only (reputable, not a bare clone) | 1 | 30–120 | 30–120 | Many cheap ELM327 clones misbehave. Test each car model |
| Vehicle link | Reverse-lamp sense: opto-isolator board + fused tap harness | 1 | 15–40 | 15–40 | Taps the reverse-lamp wire through an opto-isolator. Never connect the vehicle wire straight to a GPIO |
| Integrity | Enclosure tamper switch + tamper-evident seals | 1 | 10–30 | 10–30 | Switch wired to a GPIO |
| Power | 12 V LiFePO4 battery 20 Ah with BMS | 1 | 120–200 | 120–200 | ~3 h at 70 W. Buffer battery; charge from the car or mains |
| Power | Fused distribution, isolated DC-DC (12 to 5 V, 12 V rails), connectors | 1 | 50–120 | 50–120 | Fuse close to the battery. Separate fused feeds per load |
| Mechanical | IP65 enclosure, mounts, glands, cable, strain relief | 1 | 100–250 | 100–250 | Dust is the main enemy on unpaved yards |
| Operator | Operator tablet (any rugged Android/Windows) | 1 | 100–250 | 100–250 | Starts and stops tests; shows pre-test check |
| Misc | Spares (fuses, cables, connectors), labels, SIM | 1 | 60–150 | 60–150 |  |
| | **Total** | | | **1,495–3,980** | Excludes shipping, duty, VAT, labour |

### 4.2 Yard base station (one per yard)

| Group | Item | Qty | Unit (USD) | Line (USD) | Notes |
|---|---|---|---|---|---|
| Position | RTK base receiver (single-band-pair multi-band, e.g. ZED-F9P class) | 1 | 200–300 | 200–300 | Outputs RTCM3 corrections |
| Position | Survey-grade GNSS antenna + mast/mount on a fixed monument | 1 | 150–300 | 150–300 | Open sky, rigid, no multipath. Surveyed once |
| Compute | Small computer to run the base (SBC or mini PC) | 1 | 60–120 | 60–120 |  |
| Network | Outdoor Wi-Fi access point covering the whole yard | 1 | 50–150 | 50–150 | Carries corrections to cars and uploads; or a licensed UHF radio (check ECA licensing) |
| Power | Mains + UPS/battery for the base | 1 | 100–200 | 100–200 | Base must stay on during tests |
| Mechanical | Weatherproof box, surge protection, cabling | 1 | 60–150 | 60–150 |  |
| | **Total** | | | **620–1,220** | Excludes shipping, duty, VAT, labour |

### 4.3 Prototype budget
Two car kits plus one base: **$3,610–$9,180**. Add about 20% for spares and mistakes. Buying one extra receiver and one extra camera early is cheap insurance.

## 5. Install procedure (target under 30 minutes, portable version)

Not yet timed on a real car. Draft:
1. Place the roof antennas on the centreline, at least 1 m apart, rear and front. Run cables through a sealed door pass-through. *(5 min)*
2. Mount exterior cameras on magnetic mounts with tethers. Route cables. *(10 min)*
3. Place the enclosure on the rear seat or boot floor, strapped down. Plug in the cameras, antennas and battery. *(5 min)*
4. Plug in the OBD adapter. Place the cabin cameras. *(3 min)*
5. Run the pre-test check (RTK fixed for 2 s, all cameras live). Calibrate by driving to a surveyed mark and confirming position within a few centimetres. *(5 min)*

A permanent harness for the reverse lamp and a dedicated power feed are done once per test car by a technician.

## 6. Variants

- **Two/three-wheeler kit:** one RTK receiver (or two antennas on a short baseline, with worse heading), front and rear cameras only, GPS speed only, no OBD. Different geometry and detectors; **not covered by the current software.**
- **School Lite:** a phone and a low-cost OBD adapter for driving schools, around $150–250 (rough). Position is metres, not centimetres, so it cannot support centimetre rules. **It is a different software build, not this edge package.**

## 7. Safety and regulatory (to confirm locally, not legal advice)

- **Read-only on the vehicle.** No control of pedals, steering or any safety circuit. Fuse and isolate every vehicle connection.
- **Secure mounting.** Exterior cameras and antennas must not detach at speed; use tethers and test at the highest yard speed.
- **Distraction.** Nothing in the driver's field of view that blocks the road or mirrors; the operator uses the tablet, not the candidate.
- **Public-road tests** keep a non-scoring safety supervisor and dual controls (per the design review).
- **Radio and import rules:** Wi-Fi and mobile modules, and any licensed radio, may need approval from the Ethiopian Communications Authority. Customs treatment of GNSS and camera equipment should be checked early. I have not verified either.
- **Privacy:** in-car video of identifiable people needs a lawful basis, consent wording and retention rules before any real recording.

## 8. Software changes this hardware needs

**Update:** these have now been built and tested against stand-ins, except the operator app. See [HARDWARE-SOFTWARE.md](HARDWARE-SOFTWARE.md) for what is done, what was tested and what must still be verified on real hardware. The list below is the original statement of the gaps.
1. **Multi-camera uploads.** The ingest protocol has one flat list of video segments. Add a camera id to each segment and to the manifest. *(server + edge)*
2. **Serial readers.** The parsers exist; the code that reads the receiver's serial port, the OBD adapter and the GPIO pins does not. *(edge)*
3. **`HDT` adapter** if the chosen receiver does not output it. *(edge)*
4. **Upload policy:** video only on Wi-Fi or wired, metadata on mobile. *(edge)*
5. **Hardware tamper inputs:** enclosure switch, camera link loss, wired into `reportTamper()`. *(edge)*
6. **PPS clock setup** and a **graceful shutdown** on the power-fail signal. *(edge + OS image)*
7. **Operator app** for the tablet: start/stop, pre-test check, candidate entry. *(new)*
8. **Kit health reporting** (battery, temperature, storage, fix quality) to the platform. *(server + edge)*
9. **Base-station service** that publishes corrections and reports its own health. *(new)*
10. **Rule pack delivery:** signed thresholds from the server instead of per-kit config. *(server + edge)*

## 9. Validation plan with go/no-go gates

Proposed acceptance numbers are starting points to agree with the licensing authority, not standards.

| Gate | What | Pass if (proposed) |
|---|---|---|
| G1 Bench | Receiver + computer on a desk with a roof antenna; real serial data into the edge parsers | HDT present; ≥4 Hz; no rejected lines over 30 min |
| G2 One car, yard | Base station + one kit; drive marked courses | RTK fixed ≥ 98% of a test; position within 5 cm of surveyed marks; heading within 1° of a reference line |
| G2b Vehicle data | OBD adapter on 5 car models | Speed on all; rpm on all that support it; list those that do not |
| G2c Environment | Dust, vibration, hot-car soak | No dropped cameras or reboots over a full day at the hottest cabin temperature |
| G3 Fleet | 3 cars, 3 models, a week | Install under 30 min by a trained person; battery lasts a test day with one swap; upload completes nightly |
| G4 Shadow pilot | One centre, parallel with examiners | Per the shadow-pilot plan; review disagreements before any automatic decision |

Also measure the real S-curve and kerb error from repeated drives and set the noise margin from that data.

## 10. Procurement and timeline (estimates, unverified)

- **Lead time:** assume 8–12 weeks for imported parts to arrive. This is a guess; confirm with the forwarder.
- **Buy first:** one heading-capable receiver and two antennas, one computer, two cameras, one OBD adapter. Do G1 before ordering anything else.
- **Foreign currency and duty** may dominate cost and delay. Ask suppliers for landed prices.
- **Local fabrication:** brackets, enclosure mounts and harnesses can likely be made locally; confirm capability and quality.
- **Spares:** at least one spare of each part that can fail in the field (cameras, cables, receiver).

Rough sequence: G1 in weeks 1–4 after parts arrive; G2 weeks 5–8; G3 weeks 9–14; G4 begins after. Parts lead time comes first.

## 11. Main risks

| Risk | Why it matters | Mitigation |
|---|---|---|
| Heading error from a short baseline | Bad wheel positions → wrong boundary and kerb faults | Test early; set margins from data; reject tests with poor heading quality |
| Receiver lacks `HDT` | Software change | Verify before buying many; write the adapter |
| Reverse lamp tap refused or unreliable | No rollback rule | Options A/B/C in 3.5 |
| Heat and dust | Reboots, lost evidence | Sealed enclosure, soak test, local sensor alarms |
| Import delay or cost | Stalls the pilot | Order a minimum set first; keep spares |
| Cameras miss the mirror check in glare | Same failure as the demo's mirror-check case | Test cabin cameras in low sun before choosing |

## 12. Questions to answer by checking datasheets or suppliers
1. Does the chosen receiver output `HDT` (or equivalent) at ≥4 Hz with two antennas?
2. Does the chosen computer have a hardware video encoder (it does not matter if cameras encode)?
3. Real landed prices and lead times in Ethiopia.
4. ECA approval needed for Wi-Fi, LTE and any radio modules.
5. Which vehicle models are used at the pilot centres, and do they support OBD-II mode 01 PID 0D/0C?
