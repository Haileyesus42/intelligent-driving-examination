import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { t } from './strings';

export type Tone = 'ok' | 'warn' | 'crit' | 'info' | 'neutral' | 'provisional';

const PATHS = {
  ok: 'M5 13l4 4L19 7', warn: 'M12 4l9 16H3zM12 10v4M12 17v.5', crit: 'M6 6l12 12M18 6L6 18',
  info: 'M12 11v6M12 7v.5', neutral: 'M6 12h12', provisional: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z',
  play: 'M8 5l11 7-11 7z', pause: 'M8 5v14M16 5v14', back: 'M15 6l-6 6 6 6', fwd: 'M9 6l6 6-6 6', loop: 'M17 4l3 3-3 3M4 11V9a2 2 0 012-2h14M7 20l-3-3 3-3M20 13v2a2 2 0 01-2 2H4',
  video: 'M3 6h13v12H3zM16 10l5-3v10l-5-3', offline: 'M4 4l16 16M5 10a11 11 0 014-2.5M12 6c3 0 5.5 1.3 7 3M8.5 13.5a6 6 0 012-1M12 18v.5',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  list: 'M4 6h16M4 12h16M4 18h10', layers: 'M12 3l9 4-9 4-9-4zM3 12l9 4 9-4M3 17l9 4 9-4', chart: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  device: 'M7 4h10v16H7zM11 17h2', chat: 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;

/** Status is always icon + text + colour, never colour alone. */
export const StatusBadge = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className="badge" data-tone={tone}><Icon name={tone} />{children}</span>
);

export function Button({ variant, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'danger' }) {
  return <button type="button" className="fx-btn" data-variant={variant} {...p} />;
}

export function Panel({ title, actions, children, className = '', flush }: { title: string; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`panel ${className}`} aria-label={title}>
      <header><h2>{title}</h2>{actions}</header>
      {flush ? children : <div className="body">{children}</div>}
    </section>
  );
}

export type ViewState = 'loading' | 'empty' | 'error' | 'offline' | 'denied' | 'partial';
export function StateView({ state, detail, onRetry, title }: { state: ViewState; detail?: string; onRetry?: () => void; title?: string }) {
  if (state === 'loading') {
    return <div className="state" role="status" aria-busy="true"><span className="sr">{t('loading')}</span><div className="skeleton" /><div className="skeleton" style={{ width: '70%' }} /><div className="skeleton" style={{ width: '45%' }} /></div>;
  }
  const m = {
    empty: { title: t('emptyTitle'), icon: 'neutral', body: '' },
    error: { title: t('errorTitle'), icon: 'crit', body: '' },
    offline: { title: t('offlineTitle'), icon: 'offline', body: t('offlineBody') },
    denied: { title: t('deniedTitle'), icon: 'lock', body: '' },
    partial: { title: t('partialTitle'), icon: 'warn', body: '' },
  } as const;
  const v = m[state];
  return (
    <div className="state" role={state === 'error' ? 'alert' : 'status'}>
      <span className="fx-head"><Icon name={v.icon} />{title ?? v.title}</span>
      <span className="muted">{detail ?? v.body}</span>
      {onRetry && <Button onClick={onRetry}>{t('retry')}</Button>}
    </div>
  );
}

/** For anything the backend cannot do yet. Says so, and why. */
export const CapabilityNotice = ({ feature, why }: { feature: string; why: string }) => (
  <div className="state" role="note">
    <span className="fx-head"><StatusBadge tone="neutral">{t('notAvailable')}</StatusBadge>{feature}</span>
    <span className="muted">{why}</span>
  </div>
);
