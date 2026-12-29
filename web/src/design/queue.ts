import { healthFlags } from '@fetena/shared';
import { STAGE_LABEL } from '../format';
import type { AppealListItem, AssessmentRow, CandidateRequestRow, Device } from '../types';

/** One thing somebody has to decide or do, built from the lists the server already returns. */
export interface QueueItem {
  key: string;
  type: 'kit' | 'appeal' | 'request' | 'assessment';
  ref: string;
  title: string;
  detail: string;
  /** When it arrived. Appeals have none: their list carries no date. */
  at?: string;
  needsYou: boolean;
  closed: boolean;
  href: string;
}

export interface QueueData { appeals?: AppealListItem[]; requests?: CandidateRequestRow[]; devices?: Device[]; assessments?: AssessmentRow[] }

const REQUEST_KIND: Record<string, string> = { withdraw_consent: 'Withdraw consent', delete_data: 'Delete recording and data', correct_details: 'Correct details' };
const CLOSED_STAGES = ['upheld', 'rejected', 'approved'];
const oldest = (a: QueueItem, b: QueueItem) => (a.at ?? '').localeCompare(b.at ?? '');

/** Kit problems first, then appeals, requests and assessments, each oldest first. */
export function buildQueue(role: string, d: QueueData, nowMs: number = Date.now()): QueueItem[] {
  const kits: QueueItem[] = (d.devices ?? []).flatMap((k) => {
    const flags = k.status === 'active' && k.health ? healthFlags(k.health, k.kit.startsWith('B-'), nowMs) : [];
    return flags.length === 0 ? [] : [{ key: `kit:${k.id}`, type: 'kit' as const, ref: k.kit, title: flags.join(', '), detail: 'Kit health', needsYou: role === 'manager', closed: false, href: `/devices#${k.id}` }];
  });
  // The server lists appeals newest first.
  const appeals: QueueItem[] = [...(d.appeals ?? [])].reverse().map((a) => ({
    key: `appeal:${a.id}`, type: 'appeal', ref: a.session.id, title: `${a.id} · fault ${a.faultId}`, detail: STAGE_LABEL[a.stage] ?? a.stage,
    needsYou: (role === 'reviewer' && (a.stage === 'review' || a.stage === 'challenged')) || (role === 'second_reviewer' && a.stage === 'escalated'),
    closed: CLOSED_STAGES.includes(a.stage), href: `/appeals/${a.id}`,
  }));
  const requests: QueueItem[] = (d.requests ?? []).map((r) => ({
    key: `request:${r.id}`, type: 'request' as const, ref: r.sessionId, title: REQUEST_KIND[r.kind] ?? r.kind, detail: r.status === 'open' ? 'Candidate request' : 'Done',
    at: r.createdAt, needsYou: role === 'manager' && r.status === 'open', closed: r.status !== 'open', href: `/requests#r${r.id}`,
  })).sort(oldest);
  const assessments: QueueItem[] = (d.assessments ?? []).map((a) => ({
    key: `assessment:${a.id}`, type: 'assessment' as const, ref: a.sessionId,
    title: a.assessorName ? `Assessment by ${a.assessorName}` : 'Your assessment',
    detail: a.status === 'draft' ? 'Draft' : a.status === 'submitted' ? 'Submitted' : 'Withdrawn',
    at: a.assignedAt, needsYou: role === 'assessor' && a.status === 'draft', closed: a.status !== 'draft',
    href: role === 'assessor' ? `/assessments/${a.id}` : `/sessions/${a.sessionId}`,
  })).sort(oldest);
  return [...kits, ...appeals, ...requests, ...assessments];
}

export function ageOf(iso: string, nowMs: number = Date.now()): string {
  const h = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 3_600_000));
  return h < 1 ? 'under 1 h old' : h < 24 ? `${h} h old` : `${Math.floor(h / 24)} d old`;
}
