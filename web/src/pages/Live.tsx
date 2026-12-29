import { CapabilityNotice, Panel, StatusBadge } from '../design/primitives';
import { t } from '../design/strings';

/*
 * A layout template for live monitoring. No feed is connected, so it holds figures and empty
 * fields only: no session, candidate, reading or status that could be taken for a real test.
 */
const CAMERAS = [
  ['camFront', 'front'], ['camRear', 'rear'], ['camLeftFront', 'side'],
  ['camRightFront', 'side'], ['camLeftRear', 'side'], ['camRightRear', 'side'],
] as const;

function CameraFigure({ view }: { view: 'front' | 'rear' | 'side' }) {
  return (
    <svg className="figure" viewBox="0 0 160 90" aria-hidden="true">
      {view === 'side'
        ? <><path d="M0 62H160M0 74H160" /><rect x="30" y="34" width="100" height="24" rx="6" /><circle cx="52" cy="60" r="7" /><circle cx="108" cy="60" r="7" /></>
        : <><path d="M0 36H160" /><path d={view === 'front' ? 'M58 36L18 90M102 36L142 90M80 42V52M80 60V74' : 'M58 36L18 90M102 36L142 90M50 62H110'} /></>}
    </svg>
  );
}

function YardFigure() {
  return (
    <svg className="figure yard" viewBox="0 0 320 150" role="img" aria-label={t('liveYardFigure')}>
      <rect x="14" y="14" width="292" height="122" rx="10" strokeWidth="10" />
      <path d="M100 14C130 45 65 60 100 92S115 125 70 136" strokeWidth="10" />
      <rect x="190" y="38" width="46" height="30" />
      <rect x="146" y="124" width="26" height="14" rx="4" />
    </svg>
  );
}

export function LivePage() {
  return (
    <div className="stack-v">
      <div className="fx-row">
        <h1>{t('navLive')}</h1>
        <StatusBadge tone="neutral">{t('notConnected')}</StatusBadge>
      </div>
      <CapabilityNotice feature={t('liveFeature')} why={t('liveWhy')} />
      <div className="cols-live">
        <div className="stack-v">
          <Panel title={t('liveCameras')}>
            <div className="wall">
              {CAMERAS.map(([name, view]) => (
                <figure className="video template" key={name} style={{ margin: 0 }} aria-label={`${t(name)}: ${t('notConnected')}`}>
                  <CameraFigure view={view} />
                  <figcaption>{t(name)} · {t('notConnected')}</figcaption>
                </figure>
              ))}
            </div>
          </Panel>
          <Panel title={t('liveYard')}><YardFigure /></Panel>
        </div>
        <div className="stack-v">
          <Panel title={t('vehicle')}>
            <dl className="kv" style={{ margin: 0 }}>
              {(['laneSpeed', 'liveStage', 'heading', 'rtk'] as const).map((k) => <div key={k}><dt>{t(k)}</dt><dd>—</dd></div>)}
            </dl>
          </Panel>
          <Panel title={t('liveEvents')}><p className="muted">{t('liveNoEvents')}</p></Panel>
        </div>
      </div>
    </div>
  );
}
