/** Domain types shared by the API server and the web app. */

export const ROLES = ['manager', 'reviewer', 'second_reviewer', 'auditor', 'assessor'] as const;
export type Role = (typeof ROLES)[number];

export type Severity = 'minor' | 'serious' | 'critical';
export type FaultStatus = 'confirmed' | 'overturned_auto' | 'overturned_override';
export type ResultState = 'pass' | 'fail' | 'scoring' | 'invalid';
export type AppealStage = 'review' | 'challenged' | 'escalated' | 'upheld' | 'rejected' | 'approved';

export interface Domain {
  id: string;
  name: string;
  max: number;
}

/** One thing an assessor can deduct for. Points and severity come from here, never from the client. */
export interface RuleItem {
  ruleId: string;
  title: string;
  domain: string;
  severity: Severity;
  points: number;
  limit: string;
}

export interface RuleSet {
  id: string;
  version: string;
  passMark: number;
  /** A confirmed fault of one of these severities fails the test regardless of points. */
  failOn: Severity[];
  domains: Domain[];
  items?: RuleItem[];
}

/** One measurement behind a fault, e.g. RTK GPS says 18 cm, right camera says 16 cm. */
export interface Measurement {
  source: string;
  valueCm?: number;
  quality: string;
  used: boolean;
}

export interface Fault {
  id: number;
  ruleId: string;
  domain: string;
  severity: Severity;
  points: number;
  timeSec: number;
  title: string;
  measurement: string;
  limit: string;
  source: string;
  confidence: number;
  tip: string;
  status: FaultStatus;
  /** Plain-language reason shown when a fault is no longer confirmed. */
  statusNote?: string;
  toleranceCm?: number;
  measurements: Measurement[];
}

export interface DomainScore extends Domain {
  deducted: number;
  earned: number;
}

export interface ScoreResult {
  total: number;
  passed: boolean;
  /** A confirmed fault whose severity is in the rule set's failOn list. */
  failedByFault: boolean;
  byDomain: DomainScore[];
}

export interface AppealOverride {
  reasonCode: ReasonCode;
  cite: string;
  text: string;
  objection: string;
}

export const REASON_CODES = ['measurement', 'camera', 'rule', 'other'] as const;
export type ReasonCode = (typeof REASON_CODES)[number];
export const REASON_LABELS: Record<ReasonCode, string> = {
  measurement: 'Measurement error',
  camera: 'Camera view blocked or unclear',
  rule: 'Rule applied wrongly',
  other: 'Other',
};

export interface Appeal {
  id: string;
  sessionId: string;
  stage: AppealStage;
  faultId: number;
  reviewerId: string;
  secondReviewerId: string | null;
  override: AppealOverride | null;
}

export type AppealAction =
  | { type: 'uphold' }
  | { type: 'propose'; reasonCode: ReasonCode; cite: string; text: string }
  | { type: 'withdraw' }
  | { type: 'escalate' }
  | { type: 'second_decide'; decision: 'approve' | 'reject' };

export interface Actor {
  id: string;
  role: Role;
}
