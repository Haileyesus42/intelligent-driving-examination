import type { Appeal, AppealAction, AppealStage, Fault, ResultState, Role, RuleItem, RuleSet, ScoreResult } from '@fetena/shared';

export type AssessmentStatus = 'draft' | 'submitted' | 'voided';
export interface AssessmentRow { id: string; sessionId: string; category: string; status: AssessmentStatus; assignedAt: string; submittedAt: string | null; assessorName?: string }
export interface AssessmentEntry { ruleId: string; timeSec: number; note: string }
export interface AssessmentWork {
  id: string; sessionId: string; category: string; status: AssessmentStatus; revision: number;
  rules: RuleSet & { items: RuleItem[] };
  telemetry: Telemetry; trackId: string | null; phases: [number, number, string][];
  integrity: { segmentsVerified: number; segmentsTotal: number; tamperEvents: number; rtkFixedPct: number } | null;
  draft: { entries: AssessmentEntry[]; note: string };
}
export interface Comparison {
  system: { total: number; passed: boolean } | null;
  assessors: { assessmentId: string; name?: string; status: AssessmentStatus; total: number | null; passed: boolean | null }[];
  items: { ruleId: string; title: string; system: { points: number; timeSec: number } | null; assessors: ({ points: number; times: number[] } | null)[]; differs: boolean }[];
}

export interface User { id: string; name: string; role: Role }
export interface SessionSummary {
  id: string; startedAt: string; candidateName: string | null; candidateRef: string | null; category: string; kit: string;
  centre: string | null; state: ResultState; stateNote: string | null; score: number | null; firstScore: number | null;
  appealId: string | null; appealStage: AppealStage | null;
}
export interface ConsentRecord { check: 'ok' | 'missing' | 'simulated' | 'timing'; confirmedAt?: string; wordingVersion?: string; method?: 'candidate_on_tablet' | 'operator_attested' | 'simulated'; operatorId?: string }
export interface Observations {
  consent?: ConsentRecord;
  phases: [number, number, string][];
  gaze: [number, string, number?][];
  identity: [number, number][];
  positives: [number, string][];
  integrity: { segmentsVerified: number; segmentsTotal: number; signaturesValid: number; signaturesTotal: number; clockOffsetMs: number; tamperEvents: number; rtkFixedPct: number; calibration: string; cameras?: { name: string; verified: number; total: number }[]; tamperDetail?: { kind: string; tSec: number }[] };
}
export interface Telemetry { dt: number; samples: number[][] }
export interface SessionDetail {
  session: SessionSummary; rules: RuleSet; faults: Fault[]; result: ScoreResult | null;
  observations: Observations | null; telemetry: Telemetry | null; trackId: string | null;
  appeal: { id: string; stage: AppealStage; faultId: number } | null;
}
export interface Track {
  id: string; viewBox: [number, number, number, number];
  roads: { d: string; width: number; cap: 'butt' | 'square' | 'round'; join: 'round' | 'miter' }[];
  hatch: { x: number; y: number; w: number; h: number };
  lines: { d: string; width: number; kind: 'paint' | 'kerb' }[];
  cones: [number, number, number][];
  signal: { x: number; y: number };
  labels: { text: string; x: number; y: number; anchor?: 'end' | 'middle' }[];
  signalPhases: [number, number, 'green' | 'amber' | 'red'][];
}
export interface AppealListItem { id: string; stage: AppealStage; faultId: number; session: SessionSummary }
export interface AppealDetail {
  appeal: Appeal; reviewerName: string | null; secondReviewerName: string | null; session: SessionSummary; fault: Fault;
  allowedActions: AppealAction['type'][] | ('approve' | 'reject')[];
  createdAt: string; updatedAt: string;
  candidateStatements: { faultId: number; text: string }[];
  reanalysis: { faultId: number; outcome: 'overturned' | 'upheld'; text: string }[];
  events: { at: string; text: string }[];
}
export interface Oversight {
  source: string; headline: string; tests: number; examinerPass: number; systemPass: number;
  matrix: { bothPass: number; examinerOnlyPass: number; systemOnlyPass: number; bothFail: number };
  examinerPassWithSerious: number; appeals: { total: number; settledByReanalysis: number }; overridesWithTwoApprovals: number;
  centres: [string, number, number][]; reviewers: [string, number][]; networkOverrideAvg: number;
  commonFaults: [string, number][]; weekly: { examiner: number[]; system: number[] };
}
export interface AuditEvent { seq: number; at: string; actor_id: string | null; actor_role: string | null; action: string; entity: string; detail: Record<string, unknown>; hash: string; prev_hash: string }
export interface AuditVerification { ok: boolean; count: number; headHash: string; brokenAtSeq?: number; reason?: string }

export interface DeviceHealth {
  at: string; softwareVersion: string; uptimeSec: number; recording: boolean; diskFreeGb: number; diskTotalGb: number;
  camerasUp: number; camerasTotal: number; queued: number; rulePackVersion?: number; batteryV?: number; tempC?: number;
  rtkFixedPct?: number; network?: 'unmetered' | 'metered' | 'offline'; correctionClients?: number; correctionBytesPerSec?: number; lastTestAt?: string;
}
export interface Device { id: string; kit: string; status: 'active' | 'revoked'; createdAt: string; lastSeenAt: string | null; sessions: number; health: DeviceHealth | null }

export interface CandidateFault { id: number; title: string; domain: string; severity: 'minor' | 'serious' | 'critical'; points: number; timeSec: number; measurement: string; limit: string; tip: string; status: 'confirmed' | 'overturned_auto' | 'overturned_override'; statusNote?: string }
export interface CandidateReport {
  reference: string; startedAt: string; centre: string; category: string; name: string;
  state: 'pass' | 'fail' | 'scoring' | 'invalid'; stateNote: string | null;
  score: number | null; passMark: number; passed: boolean | null; failedByFault: boolean;
  domains: { id: string; name: string; max: number; earned: number; deducted: number }[];
  faults: CandidateFault[]; positives: { timeSec: number; text: string }[];
  consent: { check: string; confirmedAt: string | null; wordingVersion: string | null; method: string | null } | null;
  appeal: { id: string; faultId: number; createdAt: string; status: string; decided: boolean } | null;
  appealWindow: { until: string; open: boolean; canAppeal: boolean };
  requests: { id: number; kind: 'withdraw_consent' | 'delete_data' | 'correct_details'; createdAt: string; status: 'open' | 'closed' }[];
}
export interface CandidateAccessStatus { issuedAt: string; expiresAt: string; appealUntil: string; lastLoginAt: string | null; locked: boolean }
export interface CandidateRequestRow { id: number; sessionId: string; candidateName: string; centre: string; kind: string; note: string; createdAt: string; status: 'open' | 'closed'; handledAt: string | null; handledNote: string | null }
