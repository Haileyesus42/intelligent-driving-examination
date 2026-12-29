import type { AppealAction } from '@fetena/shared';
import { t } from './design/strings';
import type { AssessmentEntry, AssessmentRow, AssessmentWork, Comparison, CandidateAccessStatus, CandidateReport, CandidateRequestRow, AppealDetail, Device, AppealListItem, AuditEvent, AuditVerification, Oversight, SessionDetail, SessionSummary, Track, User } from './types';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/** Fired when a signed-in staff request is refused because the session is gone. */
export const SESSION_EXPIRED = 'fetena:session-expired';

/** What the person can do about it, never the parser's or the validator's own words. */
function explain(status: number, method: string, data: { error?: { code?: string; message?: string; requestId?: string } } | null): string {
  if (status === 429) return t('errBusy');
  if (status >= 500) return data?.error?.requestId ? t('errServerRef', { ref: data.error.requestId }) : t('errServer');
  // A page asking for a record the server cannot parse is an address that leads nowhere.
  if (method === 'GET' && (status === 404 || data?.error?.code === 'invalid_input')) return t('errNotFound');
  return data?.error?.message ?? t('errServer');
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), 'x-requested-with': 'fetena' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, 'network', t('errNetwork'));
  }
  if (res.status === 401 && !url.startsWith('/api/candidate/') && url !== '/api/auth/login') window.dispatchEvent(new Event(SESSION_EXPIRED));
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Usually a proxy or an outage page in place of the server's reply.
    throw new ApiError(res.status, 'bad_reply', t('errReply'));
  }
  if (!res.ok) {
    const missing = method === 'GET' && (res.status === 404 || data?.error?.code === 'invalid_input');
    throw new ApiError(res.status, missing ? 'not_found' : data?.error?.code ?? 'error', explain(res.status, method, data));
  }
  return data as T;
}

export const api = {
  config: () => call<{ demoMode: boolean; version: string }>('GET', '/api/config'),
  me: () => call<{ user: User | null }>('GET', '/api/auth/me'),
  login: (username: string, password: string) => call<{ user: User }>('POST', '/api/auth/login', { username, password }),
  logout: () => call<{ ok: boolean }>('POST', '/api/auth/logout'),
  assessors: () => call<{ users: { id: string; name: string }[] }>('GET', '/api/users?role=assessor'),
  assign: (sessionId: string, assessorIds: string[]) => call<{ assessments: { id: string }[] }>('POST', `/api/sessions/${sessionId}/assessments`, { assessorIds }),
  assessments: () => call<{ assessments: AssessmentRow[] }>('GET', '/api/assessments'),
  assessment: (id: string) => call<AssessmentWork>('GET', `/api/assessments/${id}`),
  saveDraft: (id: string, body: { revision: number; entries: AssessmentEntry[]; note: string }) => call<{ revision: number }>('PUT', `/api/assessments/${id}/draft`, body),
  submitAssessment: (id: string, revision: number) => call<{ total: number; passed: boolean }>('POST', `/api/assessments/${id}/submit`, { revision }),
  voidAssessment: (id: string, reason: string) => call<{ status: string }>('POST', `/api/assessments/${id}/void`, { reason }),
  comparison: (sessionId: string) => call<Comparison>('GET', `/api/sessions/${sessionId}/comparison`),
  sessions: () => call<{ sessions: SessionSummary[] }>('GET', '/api/sessions'),
  session: (id: string) => call<SessionDetail>('GET', `/api/sessions/${id}`),
  track: (id: string) => call<Track>('GET', `/api/tracks/${id}`),
  appeals: () => call<{ appeals: AppealListItem[] }>('GET', '/api/appeals'),
  appeal: (id: string) => call<AppealDetail>('GET', `/api/appeals/${id}`),
  appealAction: (id: string, action: AppealAction) => call<{ stage: string }>('POST', `/api/appeals/${id}/actions`, action),
  devices: () => call<{ devices: Device[] }>('GET', '/api/devices'),
  revokeDevice: (id: string) => call<{ id: string }>('POST', `/api/devices/${id}/revoke`),
  oversight: () => call<Oversight>('GET', '/api/oversight'),
  audit: () => call<{ events: AuditEvent[] }>('GET', '/api/audit?limit=100'),
  releaseToCandidate: (sessionId: string) => call<{ code: string; expiresAt: string; appealUntil: string }>('POST', `/api/sessions/${sessionId}/candidate-access`),
  candidateAccess: (sessionId: string) => call<{ access: CandidateAccessStatus | null }>('GET', `/api/sessions/${sessionId}/candidate-access`),
  candidateRequests: () => call<{ requests: CandidateRequestRow[] }>('GET', '/api/candidate-requests'),
  closeCandidateRequest: (id: number, note: string) => call<{ ok: boolean }>('POST', `/api/candidate-requests/${id}/close`, { note }),
  verifyAudit: () => call<AuditVerification>('GET', '/api/audit/verify'),
};

export const candidateApi = {
  login: (code: string, id: string) => call<{ ok: boolean }>('POST', '/api/candidate/login', { code, id }),
  logout: () => call<{ ok: boolean }>('POST', '/api/candidate/logout'),
  me: () => call<CandidateReport>('GET', '/api/candidate/me'),
  appeal: (faultId: number, text: string) => call<{ appealId: string }>('POST', '/api/candidate/appeals', { faultId, text }),
  request: (kind: string, note: string) => call<{ ok: boolean }>('POST', '/api/candidate/requests', { kind, note }),
};
