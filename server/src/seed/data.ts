import type { Fault, RuleSet } from '@fetena/shared';

export const RULE_SET: RuleSet = {
  id: 'ET-PRACTICAL-B',
  version: '2027.1',
  passMark: 70,
  failOn: ['critical'],
  domains: [
    { id: 'ready', name: 'Vehicle readiness', max: 10 },
    { id: 'control', name: 'Vehicle control', max: 20 },
    { id: 'observe', name: 'Observation', max: 20 },
    { id: 'position', name: 'Positioning and path', max: 20 },
    { id: 'speed', name: 'Speed management', max: 10 },
    { id: 'rules', name: 'Rule compliance', max: 20 },
  ],
};

export const DEMO_PASSWORD = 'Demo-Passw0rd!';

export const USERS = [
  { id: 'u-mgr', username: 'manager', name: 'Centre manager', role: 'manager' },
  { id: 'u-r05', username: 'r05', name: 'Reviewer R-05', role: 'reviewer' },
  { id: 'u-f02', username: 'f02', name: 'Second reviewer F-02', role: 'second_reviewer' },
  { id: 'u-f03', username: 'f03', name: 'Second reviewer F-03', role: 'second_reviewer' },
  { id: 'u-a01', username: 'auditor', name: 'Auditor A-01', role: 'auditor' },
  { id: 'u-s01', username: 'assessor1', name: 'Assessor S-01', role: 'assessor' },
  { id: 'u-s02', username: 'assessor2', name: 'Assessor S-02', role: 'assessor' },
] as const;

type Template = Omit<Fault, 'id' | 'status'>;

/** Fault templates. Points and times are those of the scripted drive. */
export const T: Record<string, Template> = {
  ROLLBACK: { ruleId: 'SLOPE_ROLLBACK', domain: 'control', severity: 'minor', points: 3, timeSec: 41, title: 'Rolled back on the slope start', measurement: '42 cm back', limit: 'limit 30 cm', source: 'RTK GPS + rear camera', confidence: 0.97, tip: 'Hold the car on the handbrake until the engine pulls, then release it smoothly.', toleranceCm: 30, measurements: [{ source: 'RTK GPS', valueCm: 42, quality: 'RTK fixed', used: true }, { source: 'Rear camera', valueCm: 40, quality: 'sharpness 0.95', used: true }] },
  STALL: { ruleId: 'STALL', domain: 'control', severity: 'minor', points: 3, timeSec: 118, title: 'Stalled the engine', measurement: 'Engine stopped while moving', limit: 'no stall allowed', source: 'Vehicle data (OBD) + IMU', confidence: 0.99, tip: 'Press the clutch fully before the car slows below walking pace.', measurements: [{ source: 'Vehicle data (OBD)', quality: 'RPM 0 with ignition on', used: true }, { source: 'IMU', quality: 'sudden stop', used: true }] },
  SPEED: { ruleId: 'YARD_SPEED', domain: 'speed', severity: 'minor', points: 3, timeSec: 60, title: 'Too fast on the straight', measurement: '26 km/h for about 6 s', limit: 'yard limit 20 km/h', source: 'RTK GPS + vehicle speed (OBD)', confidence: 0.99, tip: 'Keep to the posted yard speed; check the speedometer on long straights.', measurements: [{ source: 'RTK GPS', quality: 'RTK fixed', used: true }, { source: 'Vehicle speed (OBD)', quality: 'valid', used: true }] },
  HARSH: { ruleId: 'HARSH_BRAKE', domain: 'speed', severity: 'minor', points: 4, timeSec: 200, title: 'Harsh braking', measurement: 'Peak 0.41 g', limit: 'limit 0.30 g', source: 'IMU + RTK GPS', confidence: 0.98, tip: 'Start slowing earlier and brake progressively.', measurements: [{ source: 'IMU', quality: 'peak 0.41 g', used: true }, { source: 'RTK GPS', quality: 'speed drop confirms', used: true }] },
  BAY: { ruleId: 'BAY_CORRECTIONS', domain: 'position', severity: 'minor', points: 4, timeSec: 178, title: 'Too many corrections in the bay', measurement: '4 corrections', limit: 'limit 3', source: 'RTK GPS + gear changes (OBD)', confidence: 0.99, tip: 'Start the turn when your shoulder passes the second bay line; steer slowly and fully.', measurements: [{ source: 'RTK GPS', quality: 'RTK fixed', used: true }, { source: 'Gear changes (OBD)', quality: 'valid', used: true }] },
  SCURVE: { ruleId: 'SCURVE_BOUNDARY', domain: 'position', severity: 'serious', points: 10, timeSec: 251, title: 'Right rear wheel crossed the S-curve boundary', measurement: '18 cm over the line', limit: 'tolerance 0 cm', source: 'RTK GPS 18 cm, right camera 16 cm (agree)', confidence: 0.96, tip: 'Slow down before the second bend and keep your eyes on the exit of the curve.', toleranceCm: 0, measurements: [{ source: 'RTK GPS + track map', valueCm: 18, quality: 'RTK fixed', used: true }, { source: 'Right camera', valueCm: 16, quality: 'sharpness 0.93', used: true }, { source: 'Rear camera', quality: 'line partly hidden', used: false }] },
  KERB: { ruleId: 'KERB_DISTANCE', domain: 'position', severity: 'minor', points: 2, timeSec: 294, title: 'Parked too far from the kerb', measurement: '46 cm from the kerb', limit: 'limit 40 cm', source: 'RTK GPS + left camera', confidence: 0.95, tip: 'Use the left mirror to judge the kerb as you straighten up.', toleranceCm: 40, measurements: [{ source: 'RTK GPS', valueCm: 46, quality: 'RTK fixed', used: true }, { source: 'Left camera', valueCm: 44, quality: 'sharpness 0.91', used: true }] },
  MIRROR: { ruleId: 'MOVE_OFF_MIRROR', domain: 'observe', severity: 'serious', points: 10, timeSec: 301, title: 'Moved off without a mirror check', measurement: 'No check seen in the 5 s before moving', limit: 'check required', source: 'Driver phone camera', confidence: 0.91, tip: 'Check the mirror and over your shoulder every time before moving off.', measurements: [{ source: 'Driver phone camera', quality: 'face view quality 0.41 (sun glare)', used: true }] },
  LATE: { ruleId: 'SIGNAL_LATE', domain: 'rules', severity: 'minor', points: 2, timeSec: 310, title: 'Signalled too late before turning', measurement: 'Signal 1.2 s before the turn', limit: 'at least 3 s', source: 'Vehicle data (OBD) + RTK GPS', confidence: 0.97, tip: 'Signal as soon as you have checked the mirror, well before the turn.', measurements: [{ source: 'Vehicle data (OBD)', quality: 'indicator timing valid', used: true }, { source: 'RTK GPS', quality: 'turn point', used: true }] },
};

export const REANALYSIS_NOTE =
  'Re-analysis found a right-mirror check at 5:00.6 on the cabin camera. The phone camera missed it because low sun washed out the face view.';

interface SessionSeed {
  id: string;
  at: [number, number]; // local hour, minute
  name: string;
  ref: string;
  category: string;
  kit: string;
  state: 'pass' | 'fail' | 'scoring' | 'invalid';
  note?: string;
  faults: (keyof typeof T)[];
  firstScore?: number;
}

export const SESSIONS: SessionSeed[] = [
  { id: 'S-0421', at: [9, 48], name: 'Biruk A.', ref: 'Fayda ••••3307', category: 'Light truck', kit: 'K-03', state: 'scoring', faults: [] },
  { id: 'S-0420', at: [9, 31], name: 'Selam M.', ref: 'Fayda ••••9154', category: 'Private car', kit: 'K-07', state: 'pass', faults: ['SCURVE', 'ROLLBACK', 'SPEED'] },
  { id: 'S-0419', at: [9, 14], name: 'Dawit K.', ref: 'Fayda ••••6620', category: 'Private car', kit: 'K-02', state: 'fail', faults: ['SCURVE', 'MIRROR', 'BAY', 'ROLLBACK', 'SPEED', 'KERB', 'STALL', 'HARSH'] },
  { id: 'S-0418', at: [8, 57], name: 'Hana T.', ref: 'Fayda ••••4821', category: 'Private car', kit: 'K-07', state: 'pass', faults: ['ROLLBACK', 'SPEED', 'BAY', 'SCURVE', 'KERB', 'MIRROR'], firstScore: 68 },
  { id: 'S-0417', at: [8, 40], name: 'Meron G.', ref: 'Fayda ••••1782', category: 'Private car', kit: 'K-04', state: 'pass', faults: ['ROLLBACK', 'KERB', 'BAY'] },
  { id: 'S-0416', at: [8, 22], name: 'Yonas B.', ref: 'Fayda ••••5043', category: 'Private car', kit: 'K-02', state: 'fail', faults: ['SCURVE', 'MIRROR', 'BAY', 'ROLLBACK', 'SPEED', 'KERB', 'LATE'] },
  { id: 'S-0415', at: [8, 5], name: 'Tigist H.', ref: 'Fayda ••••2268', category: 'Private car', kit: 'K-03', state: 'invalid', note: 'Camera blocked: front camera covered from 2:10. Free re-test offered.', faults: [] },
  { id: 'S-0414', at: [7, 49], name: 'Abel S.', ref: 'Fayda ••••7391', category: 'Private car', kit: 'K-04', state: 'pass', faults: ['SCURVE', 'MIRROR', 'ROLLBACK', 'SPEED', 'KERB'] },
];

export const PHASES: [number, number, string][] = [[0,20,'Moving off'],[20,56,'Slope start'],[56,78,'Straight'],[86,116,'Reverse'],[146,190,'Bay parking'],[214,264,'S-curve'],[279,304,'Parallel'],[304,330,'Signal'],[330,345,'Finish']];
export const GAZE: [number, string][] = [[4,'R'],[5,'C'],[6,'SR'],[18,'C'],[28,'C'],[44,'R'],[52,'C'],[76,'C'],[88,'SR'],[89,'C'],[92,'R'],[112,'C'],[118,'R'],[132,'L'],[148,'C'],[151,'SR'],[152,'L'],[158,'L'],[162,'R'],[170,'C'],[182,'R'],[188,'SL'],[214,'C'],[230,'L'],[250,'R'],[268,'C'],[280,'R'],[284,'SR'],[287,'L'],[290,'C'],[305,'C'],[318,'L'],[323,'R'],[324,'SL'],[335,'C']];
export const IDENTITY: [number, number][] = [[1,0.97],[60,0.96],[120,0.98],[180,0.95],[240,0.97],[300,0.96],[340,0.97]];
export const POSITIVES: [number, string][] = [[1,'Seatbelt fastened before the engine started'],[6,'Full mirror and shoulder check before moving off'],[112,'Straight reverse kept within the corridor (largest drift 31 cm)'],[186,'Bay parking finished inside the bay, 2° from straight'],[309,'Stopped fully at the red light, 1.1 m before the stop line'],[322,'Waited for green and checked both sides before turning']];

export const APPEAL = {
  id: 'A-0093',
  sessionId: 'S-0418',
  faultId: 4,
  reviewerId: 'u-r05',
  statements: [
    { faultId: 4, text: 'My wheel did not go over the line. I was careful on the second bend.' },
    { faultId: 6, text: 'I looked in my right mirror before I moved off.' },
  ],
  reanalysis: [
    { faultId: 6, outcome: 'overturned' as const, text: 'The phone camera view of the face was washed out by low sun from 5:00.2 to 5:00.9 (quality 0.41). The cabin camera shows a head turn to the right mirror at 5:00.6, held for 0.7 s (confidence 0.94). 10 points restored.' },
    { faultId: 4, outcome: 'upheld' as const, text: 'All angles re-checked: RTK GPS 18 cm, right camera 16 cm. Sent to blind review.' },
  ],
  events: [
    ['16:02', 'Candidate appealed faults 4 and 6'],
    ['16:03', 'Automatic re-analysis started on all 6 streams'],
    ['16:09', 'Fault 6 overturned automatically: cabin camera shows a right-mirror check at 5:00.6'],
    ['16:09', 'Fault 4 upheld by re-analysis: RTK 18 cm, right camera 16 cm'],
    ['16:10', 'Fault 4 sent to blind review; reviewer R-05 chosen at random'],
  ] as [string, string][],
};

/** Mock shadow-pilot statistics. In production these are computed from the database. */
export const OVERSIGHT = {
  source: 'mock',
  headline: 'Examiners passed 95% of candidates; the system passed 56%',
  tests: 412,
  examinerPass: 390,
  systemPass: 232,
  matrix: { bothPass: 228, examinerOnlyPass: 162, systemOnlyPass: 4, bothFail: 18 },
  examinerPassWithSerious: 141,
  appeals: { total: 26, settledByReanalysis: 9 },
  overridesWithTwoApprovals: 3,
  centres: [['Centre A',97,58],['Centre B',95,61],['Centre C',98,55],['Centre D',94,63],['Centre E',99,52],['Centre F',96,60]],
  reviewers: [['R-01',0.8],['R-02',1.1],['R-03',0.6],['R-04',6.9],['R-05',1.4],['R-06',0.9],['R-07',1.0],['R-08',0.7]],
  networkOverrideAvg: 1.1,
  commonFaults: [['No mirror check moving off',23],['Rollback on slope',19],['S-curve boundary',17],['Bay corrections',14],['Kerb distance',12],['Yard speed',9],['Red light',3]],
  weekly: {
    examiner: [95,94,96,95,93,96,95,94,96,95,94,95],
    system: [52,55,57,54,58,56,59,55,58,57,56,57],
  },
};

/** Rule catalogue: points, severity, domain and advice belong to the server's rules, never to the device. */
export const CATALOGUE: Record<string, Template> = Object.fromEntries(Object.values(T).map((t) => [t.ruleId, t]));

export const RULE_ITEMS = Object.values(T).map(({ ruleId, title, domain, severity, points, limit }) => ({ ruleId, title, domain, severity, points, limit }));
