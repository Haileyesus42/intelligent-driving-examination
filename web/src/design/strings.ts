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
  noAccessRole: 'Your role cannot open this page.', backHome: 'Back to your start page',
  // navigation and queue
  navQueue: 'Queue', navRecords: 'Records', navInsight: 'Insight', navAdmin: 'Admin', tabTests: 'Tests', skip: 'Skip to content',
  needsYou: 'Needs you', waitingOthers: 'Waiting on others', queueOpen: 'Open', queueClosed: 'Closed', queueShow: 'Show', queueType: 'Filter by type',
  queueAppeals: 'Appeals', queueRequests: 'Requests', queueKits: 'Kits', queueAssessments: 'Assessments',
  typeAppeal: 'Appeal', typeRequest: 'Request', typeKit: 'Kit', typeAssessment: 'Assessment',
  queueNothing: 'Nothing here.', queueFailed: 'Could not load: {what}. The rest is shown.', updated: 'Updated {time}',
  // case screen
  caseEvents: 'Events', caseEvidence: 'Evidence', caseDecision: 'Decision', caseNav: 'Other cases in this list', previous: 'Previous', next: 'Next',
  zoomFault: 'Zoom on fault', video: 'Video', noVideoStored: 'No video is stored for this test.', stages: 'Jump to stage', shortcuts: 'Keyboard shortcuts',
  selectedFault: 'Selected fault', details: 'Details: vehicle data, integrity, competency', simulatedFigure: '{a}/{b} (simulated)',
  // live template
  notConnected: 'Not connected', liveFeature: 'Live monitoring', liveWhy: 'No live feed is connected. This is the planned layout; nothing on this page comes from a test.',
  liveCameras: 'Cameras', liveYard: 'Yard position', liveYardFigure: 'Outline of the yard. No vehicle position is shown.', liveStage: 'Stage', liveEvents: 'Events', liveNoEvents: 'Events will appear here when a feed is connected.',
  camFront: 'Front', camRear: 'Rear', camLeftFront: 'Left front', camRightFront: 'Right front', camLeftRear: 'Left rear', camRightRear: 'Right rear',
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

  // assessments
  navAssessments: 'My assessments', assessmentsIntro: 'Score each session on your own. You see the system result only after you submit.',
  noAssessments: 'Nothing is assigned to you.', colAssigned: 'Assigned', colStatus: 'Status', colAssessor: 'Assessor',
  draft: 'Draft', submitted: 'Submitted', voided: 'Withdrawn',
  dryRun: 'Dry run',
  noVideoScoring: 'There is no video. You cannot judge mirror checks, signals or anything seen by camera. These results do not validate the system.',
  scoreSheet: 'Your score sheet', rule: 'Rule', chooseRule: 'Choose a rule', cite: 'Add at {time}', noDeductions: 'No deductions yet. Play to the moment, choose a rule and add it.',
  note: 'Note', overallNote: 'Overall note', remove: 'Remove', save: 'Save draft', saved: 'All changes saved', unsaved: 'Unsaved changes',
  submitLock: 'Submit and lock', submitConfirm: 'Submit {n} deductions? You cannot change them afterwards.', lockedNote: 'Submitted. It can no longer change.',
  compare: 'Compare with the system', reload: 'Reload', deducted: '{n} points deducted',
  assessmentsPanel: 'Independent assessment', assign: 'Assign', noneAssigned: 'No one is assigned.', withdraw: 'Withdraw', withdrawReason: 'Reason for withdrawing (at least 10 characters)',
  openComparison: 'Open comparison',
  comparison: 'Comparison', system: 'System', total: 'Total', disagreements: 'Disagreements only', noDifferences: 'No differences to show.',
  advisory: 'Assessments are advisory. They do not change faults, the score, appeals or the candidate report.',
} as const;
export type StringKey = keyof typeof en;
export const t = (key: StringKey, vars: Record<string, string | number> = {}): string =>
  en[key].replace(/\{(\w+)\}/g, (m, name: string) => String(vars[name] ?? m));
