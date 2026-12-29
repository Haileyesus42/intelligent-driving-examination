import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { AppShell, ConnectionState, type NavItem } from '../design/AppShell';
import '../design/tokens.css';
import '../design/components.css';
import '../design/layout.css';
import { Button, StatusBadge, type IconName } from '../design/primitives';
import { t, type StringKey } from '../design/strings';
import { useOnline } from '../design/useOnline';
import { ROLE_LABEL } from '../format';
import { useQueueData } from '../queueData';
import { mayLeave } from '../unsaved';
import { RecordsTabs } from './RecordsTabs';

const REVIEWERS = ['reviewer', 'second_reviewer'];
const SECTIONS: { href: string; label: StringKey; icon: IconName; roles: string[]; also?: string[] }[] = [
  { href: '/queue', label: 'navQueue', icon: 'list', roles: ['manager', 'auditor', ...REVIEWERS, 'assessor'], also: ['/appeals', '/assessments'] },
  { href: '/live', label: 'navLive', icon: 'video', roles: ['manager', 'auditor'] },
  { href: '/sessions', label: 'navRecords', icon: 'layers', roles: ['manager', 'auditor', ...REVIEWERS], also: ['/requests', '/audit'] },
  { href: '/oversight', label: 'navInsight', icon: 'chart', roles: ['manager', 'auditor'] },
  { href: '/devices', label: 'navAdmin', icon: 'device', roles: ['manager', 'auditor'] },
];

/** Where each role starts. */
export const homeFor = (role: string): string => (role === 'auditor' ? '/audit' : '/queue');

export function useTheme(): ['dark' | 'light', () => void] {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => (localStorage.getItem('fetena-theme') === 'light' ? 'light' : 'dark'));
  return [theme, () => { const next = theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('fetena-theme', next); setTheme(next); }];
}

/** The signed-in frame: sections allowed for the role, and a status strip. The server enforces access; this only hides links. */
export function Shell() {
  const { user, signedOut } = useAuth();
  const loc = useLocation();
  // After signing out on purpose, the next person starts at their own home, not on this page.
  if (!user) return <Navigate to="/login" state={signedOut ? undefined : { from: loc.pathname + loc.search }} replace />;
  return <SignedIn />;
}

function SignedIn() {
  const { user, signOut, demoMode } = useAuth();
  const { pathname } = useLocation();
  const online = useOnline();
  const [theme, toggleTheme] = useTheme();
  const queue = useQueueData(user!.id, user!.role, pathname === '/queue');
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);

  const under = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const nav: NavItem[] = SECTIONS.filter((s) => s.roles.includes(user!.role)).map((s) => ({
    href: s.href === '/sessions' && user!.role === 'auditor' ? '/audit' : s.href,
    label: t(s.label), icon: s.icon, current: [s.href, ...(s.also ?? [])].some(under),
    count: s.href === '/queue' && queue.count > 0 ? queue.count : undefined,
  }));

  // A new page gets its own title and takes focus. Opening the queue refreshes it.
  useEffect(() => {
    const parts = pathname.split('/').filter(Boolean);
    const name = parts[1] ?? nav.find((n) => n.current)?.label ?? '';
    document.title = name ? `${name} · Fetena` : 'Fetena';
    if (first.current) { first.current = false; return; }
    main.current?.focus({ preventScroll: true });
    // Not on every page: each refresh is several requests, and the server rate-limits.
    if (pathname === '/queue') queue.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return (
    <div className="fx app-full" data-theme={theme}>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>{t('skip')}</a>
      <AppShell nav={nav} brand={<Link className="brand" to={homeFor(user!.role)}>Fetena</Link>} status={<>
        <b>{ROLE_LABEL[user!.role]}</b>
        <ConnectionState online={online} />
        {demoMode && <StatusBadge tone="provisional">{t('demoMode')}</StatusBadge>}
        <span className="end fx-row">
          <Link to="/">{t('portalHome')}</Link>
          <Button aria-pressed={theme === 'light'} onClick={toggleTheme}>{t('lightTheme')}</Button>
          <span className="muted">{user!.name}</span>
          <Button onClick={() => { if (mayLeave()) void signOut(); }}>{t('signOut')}</Button>
        </span>
      </>}>
        <main id="main" ref={main} tabIndex={-1} className="page stack-v"><RecordsTabs /><Outlet context={queue} /></main>
      </AppShell>
    </div>
  );
}
