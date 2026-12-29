/** All user-facing text of the design system. Add `am` and `om` tables with the same keys to localise. */
const en = {
  loading: 'Loading',
  emptyTitle: 'Nothing to show',
  errorTitle: 'Could not load this',
  offlineTitle: 'You are offline',
  offlineBody: 'Showing what was already loaded. Changes are not being sent.',
  deniedTitle: 'No access',
  partialTitle: 'Partial data',
  retry: 'Try again',
  noVideo: 'No video',
  noVideoWhy: 'The server cannot serve recorded video yet.',
  simulated: 'Simulated feed',
  buffering: 'Buffering',
  cameraOffline: 'Camera offline',
  missingSegment: 'Segment missing',
  play: 'Play',
  pause: 'Pause',
  notAvailable: 'Not available',
  provisional: 'Provisional',

  // shell
  navSessions: 'Sessions', navLive: 'Live', navAppeals: 'Appeals', navOversight: 'Oversight', navDevices: 'Devices', navRequests: 'Requests', navAudit: 'Audit log',
  portalHome: 'Portal home', demoMode: 'Mock data · demo mode', lightTheme: 'Light theme', signOut: 'Sign out', connected: 'Connected', offline: 'Offline',
  noAccessRole: 'Your role cannot open this page.', backToSessions: 'Back to sessions',
  // sessions
  sessionsTitle: 'Test sessions', sessionsBlind: 'Assigned sessions only. Candidate names hidden.', sessionsOpen: 'Select a session to review evidence.',
  filterAll: 'All', filterPass: 'Pass', filterFail: 'Fail', filterAppeal: 'Appealed', filterOther: 'Scoring / invalid', filterGroup: 'Filter sessions', allSessions: 'Sessions',
  colSession: 'Session', colStart: 'Start', colCandidate: 'Candidate', colCategory: 'Category', colKit: 'Kit', colScore: 'Score', colResult: 'Result', colAppeal: 'Appeal', colCentre: 'Centre',
  hiddenName: 'Hidden (blind review)',
  // evidence
  candidateHidden: 'Candidate hidden', rules: 'Rules', passMark: 'Pass mark {n}', firstResult: 'first result {n}', scoreProvisional: 'System score, provisional',
  report: 'Candidate report', appealState: 'Appeal: {stage}', invalidTitle: 'No replay: this test was invalid', invalidBody: 'The evidence was not complete enough to score.',
  scoringTitle: 'Scoring in progress', scoringBody: 'Evidence is still being processed. Refresh in a moment.',
  replay: 'Replay', birdsEye: 'Bird\'s-eye', driver: 'Driver', viewGroup: 'View', noCameraList: 'No camera list for this session', segments: '{a}/{b} segments verified',
  laneGaze: 'Driver gaze', laneIdentity: 'Identity', laneSpeed: 'Speed',
  vehicle: 'Vehicle data', heading: 'Heading', direction: 'Direction', reversing: 'Reversing', forward: 'Forward', stopped: 'Stopped', acceleration: 'Acceleration', position: 'Position',
  integrity: 'Integrity', videoSegments: 'Video segments verified', perCamera: 'Verified per camera', tamperReported: 'Tamper reported', consent: 'Candidate consent',
  signatures: 'Device signatures valid', rtk: 'RTK GPS fixed', tamperEvents: 'Tamper events', clockNote: 'Clock {ms} ms · Calibration {c}',
  faults: 'Faults', faultsMeta: '{n} detected · pass mark {p}', noFaults: 'No faults.', removedAuto: 'Removed by re-analysis', removedOverride: 'Removed by two reviewers', underAppeal: 'Under appeal',
  evidenceFor: 'Evidence for fault {n}', chooseFault: 'Choose a fault, or press ] for the next one.', source: 'Source', value: 'Value', quality: 'Quality', used: 'Used', yes: 'Yes', no: 'No',
  competency: 'Competency',
} as const;
export type StringKey = keyof typeof en;
export const t = (key: StringKey, vars: Record<string, string | number> = {}): string =>
  en[key].replace(/\{(\w+)\}/g, (m, name: string) => String(vars[name] ?? m));
