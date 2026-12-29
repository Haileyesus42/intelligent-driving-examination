import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { Load } from '../components/Load';
import { sampleAt, YardMap } from '../components/YardMap';
import { DataTable, type Column } from '../design/DataTable';
import { timecode } from '../design/logic';
import { EventTimeline, PlayerControls, useMasterClock, type PlayerEvent } from '../design/Player';
import { Button, Panel, StateView, StatusBadge } from '../design/primitives';
import { t } from '../design/strings';
import { dateTimeOf } from '../format';
import { useLoad } from '../hooks';
import type { AssessmentEntry, AssessmentRow, AssessmentWork, Track } from '../types';

const columns: Column<AssessmentRow>[] = [
  { key: 'session', label: t('colSession'), value: (r) => r.sessionId, render: (r) => <Link className="mono" tabIndex={-1} to={`/assessments/${r.id}`} onClick={(e) => e.stopPropagation()}>{r.sessionId}</Link> },
  { key: 'category', label: t('colCategory'), value: (r) => r.category },
  { key: 'assigned', label: t('colAssigned'), value: (r) => r.assignedAt, render: (r) => dateTimeOf(r.assignedAt) },
  { key: 'status', label: t('colStatus'), value: (r) => r.status, render: (r) => <StatusBadge tone={r.status === 'submitted' ? 'ok' : 'info'}>{t(r.status)}</StatusBadge> },
];

export function AssessmentsPage() {
  const state = useLoad(() => api.assessments(), []);
  const nav = useNavigate();
  return (
    <div className="stack-v">
      <div><h1>{t('navAssessments')}</h1><p className="muted">{t('assessmentsIntro')}</p></div>
      <Load state={state}>{({ assessments }) => assessments.length === 0
        ? <StateView state="empty" detail={t('noAssessments')} />
        : <Panel title={t('navAssessments')} flush><DataTable label={t('navAssessments')} rows={assessments} columns={columns} rowKey={(r) => r.id} onOpen={(r) => nav(`/assessments/${r.id}`)} /></Panel>}
      </Load>
    </div>
  );
}

export function AssessmentPage() {
  const { id = '' } = useParams();
  const state = useLoad(async () => {
    const work = await api.assessment(id);
    return { work, track: work.trackId ? await api.track(work.trackId) : null };
  }, [id]);
  return <Load state={state}>{({ work, track }) => (track ? <Sheet key={`${work.id}:${work.revision}`} work={work} track={track} reload={state.reload} /> : <StateView state="partial" />)}</Load>;
}

function Sheet({ work, track, reload }: { work: AssessmentWork; track: Track; reload: () => void }) {
  const tel = work.telemetry;
  const [entries, setEntries] = useState<AssessmentEntry[]>(work.draft.entries);
  const [note, setNote] = useState(work.draft.note);
  const [revision, setRevision] = useState(work.revision);
  const [locked, setLocked] = useState(work.status !== 'draft');
  const [saved, setSaved] = useState(() => JSON.stringify([work.draft.entries, work.draft.note]));
  const [ruleId, setRuleId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify([entries, note]) !== saved;
  const item = (r: string) => work.rules.items.find((i) => i.ruleId === r);

  // The timeline shows only what this assessor has recorded.
  const events: PlayerEvent[] = entries.map((e, n) => ({ id: n + 1, timeSec: e.timeSec, title: item(e.ruleId)?.title ?? e.ruleId, tone: 'info' }));
  const clock = useMasterClock((tel.samples.length - 1) * tel.dt, events);
  const cur = sampleAt(tel.samples, tel.dt, clock.time);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const attempt = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : t('errorTitle')); } finally { setBusy(false); }
  };
  const save = async (): Promise<number> => {
    if (!dirty) return revision;
    const r = await api.saveDraft(work.id, { revision, entries, note });
    setRevision(r.revision);
    setSaved(JSON.stringify([entries, note]));
    return r.revision;
  };
  const submit = () => {
    if (!window.confirm(t('submitConfirm', { n: entries.length }))) return;
    void attempt(async () => { await api.submitAssessment(work.id, await save()); setLocked(true); });
  };
  const edit = (n: number, change: Partial<AssessmentEntry> | null) =>
    setEntries(change ? entries.map((e, i) => (i === n ? { ...e, ...change } : e)) : entries.filter((_, i) => i !== n));

  return (
    <div className="stack-v">
      <div className="fx-row">
        <h1 className="mono">{work.sessionId}</h1>
        <span className="muted">{work.category} · {t('rules')} <span className="mono">{work.rules.id} {work.rules.version}</span></span>
        <StatusBadge tone={locked ? 'ok' : 'info'}>{t(locked ? 'submitted' : 'draft')}</StatusBadge>
        <StatusBadge tone="provisional">{t('dryRun')}</StatusBadge>
      </div>
      <StateView state="partial" title={t('dryRun')} detail={t('noVideoScoring')} />
      <div className="cols-work">
        <Panel title={t('replay')}>
          <div role="group" aria-label="Evidence player" tabIndex={0} onKeyDown={clock.onKeyDown} className="stack-v">
            <YardMap track={track} samples={tel.samples} dt={tel.dt} t={clock.time} />
            <EventTimeline clock={clock} events={events} phases={work.phases} />
            <PlayerControls clock={clock} />
          </div>
          <dl className="kv">
            <div><dt>{t('laneSpeed')}</dt><dd>{Math.abs(cur[4] ?? 0).toFixed(1)} km/h</dd></div>
            <div><dt>{t('direction')}</dt><dd>{t((cur[4] ?? 0) < -0.5 ? 'reversing' : (cur[4] ?? 0) > 0.5 ? 'forward' : 'stopped')}</dd></div>
            <div><dt>{t('acceleration')}</dt><dd>{Math.abs(cur[5] ?? 0).toFixed(2)} g</dd></div>
            <div><dt>{t('rtk')}</dt><dd>{work.integrity ? `${work.integrity.rtkFixedPct}%` : '—'}</dd></div>
          </dl>
        </Panel>

        <Panel title={t('scoreSheet')} actions={<span className="muted">{t('deducted', { n: entries.reduce((n, e) => n + (item(e.ruleId)?.points ?? 0), 0) })}</span>}>
          <div className="stack-v">
            {!locked && (
              <div className="fx-row">
                <select className="fx-input" style={{ flex: 1, minWidth: 0 }} aria-label={t('rule')} value={ruleId} onChange={(e) => setRuleId(e.target.value)}>
                  <option value="">{t('chooseRule')}</option>
                  {work.rules.items.map((i) => <option key={i.ruleId} value={i.ruleId}>{i.title} (−{i.points}, {i.limit})</option>)}
                </select>
                <Button variant="primary" disabled={!ruleId || entries.length >= 100} onClick={() => { setEntries([...entries, { ruleId, timeSec: Math.round(clock.time * 100) / 100, note: '' }]); setRuleId(''); }}>
                  {t('cite', { time: timecode(clock.time) })}
                </Button>
              </div>
            )}
            {entries.length === 0 && <span className="muted">{t('noDeductions')}</span>}
            {entries.map((e, n) => (
              <div key={n} className="stack-v" data-testid="entry" style={{ borderTop: '1px solid var(--fx-line)', paddingTop: 'var(--fx-s2)' }}>
                <div className="fx-row">
                  <StatusBadge tone="info">{n + 1}</StatusBadge><b style={{ flex: 1 }}>{item(e.ruleId)?.title ?? e.ruleId}</b><span className="mono">−{item(e.ruleId)?.points}</span>
                  <Button onClick={() => clock.select(events[n]!)}>{timecode(e.timeSec)}</Button>
                  {!locked && <Button onClick={() => edit(n, null)} aria-label={`${t('remove')} ${n + 1}`}>{t('remove')}</Button>}
                </div>
                <input className="fx-input" style={{ width: '100%' }} maxLength={500} aria-label={`${t('note')} ${n + 1}`} placeholder={t('note')} value={e.note} readOnly={locked} onChange={(ev) => edit(n, { note: ev.target.value })} />
              </div>
            ))}
            <label className="stack-v">{t('overallNote')}<textarea rows={3} maxLength={500} value={note} readOnly={locked} onChange={(e) => setNote(e.target.value)} /></label>
            {error && <div role="alert" className="fx-row" style={{ color: 'var(--fx-crit)' }}>{error}<Button onClick={reload}>{t('reload')}</Button></div>}
            {locked ? (
              <div className="fx-row"><span className="muted">{t('lockedNote')}</span><Link to={`/sessions/${work.sessionId}/comparison`}>{t('compare')}</Link></div>
            ) : (
              <div className="fx-row">
                <Button disabled={busy || !dirty} onClick={() => void attempt(async () => { await save(); })}>{t('save')}</Button>
                <Button variant="primary" disabled={busy} onClick={submit}>{t('submitLock')}</Button>
                <span className="muted" role="status">{t(dirty ? 'unsaved' : 'saved')}</span>
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
