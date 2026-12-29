export const mmss = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const mmssd = (t: number): string => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
export const timeOf = (iso: string): string => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Addis_Ababa' });
/** The time for today's sessions; the day as well for older ones. */
export const startOf = (iso: string): string => {
  const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Addis_Ababa' });
  return day(new Date(iso)) === day(new Date()) ? timeOf(iso) : `${day(new Date(iso))}, ${timeOf(iso)}`;
};
export const dateTimeOf = (iso: string): string => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Africa/Addis_Ababa' });
export const STATE_LABEL: Record<string, string> = { pass: 'Pass', fail: 'Fail', scoring: 'Scoring', invalid: 'Invalid' };
export const STATE_CLASS: Record<string, string> = { pass: 'ok', fail: 'bad', scoring: 'warn', invalid: 'neu' };
export const STAGE_LABEL: Record<string, string> = {
  review: 'Awaiting review', challenged: 'AI has objected', escalated: 'Awaiting second reviewer',
  upheld: 'Fault upheld', rejected: 'Override rejected', approved: 'Fault removed',
};
export const ROLE_LABEL: Record<string, string> = { manager: 'Centre manager', reviewer: 'Reviewer', second_reviewer: 'Second reviewer', auditor: 'Auditor', assessor: 'Assessor' };
/** Fault colour class: removed faults look grey, otherwise by severity. */
export const faultClass = (f: { status: string; severity: string }): string => (f.status !== 'confirmed' ? 'off' : f.severity === 'minor' ? 'minor' : 'serious');
