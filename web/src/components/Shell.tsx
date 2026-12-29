import { useState } from 'react';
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

const STAFF = ['manager', 'auditor', 'reviewer', 'second_reviewer'];
const SECTIONS: { href: string; label: StringKey; icon: IconName; roles?: string[] }[] = [
  { href: '/assessments', label: 'navAssessments', icon: 'list', roles: ['assessor'] },
  { href: '/sessions', label: 'navSessions', icon: 'list', roles: STAFF },
  { href: '/live', label: 'navLive', icon: 'video', roles: ['manager', 'auditor'] },
  { href: '/appeals', label: 'navAppeals', icon: 'layers', roles: STAFF },
  { href: '/oversight', label: 'navOversight', icon: 'chart', roles: ['manager', 'auditor'] },
  { href: '/devices', label: 'navDevices', icon: 'device', roles: ['manager', 'auditor'] },
  { href: '/requests', label: 'navRequests', icon: 'chat', roles: ['manager', 'auditor'] },
  { href: '/audit', label: 'navAudit', icon: 'shield', roles: ['auditor'] },
];

export function useTheme(): ['dark' | 'light', () => void] {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => (localStorage.getItem('fetena-theme') === 'light' ? 'light' : 'dark'));
  return [theme, () => { const next = theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('fetena-theme', next); setTheme(next); }];
}

/** The signed-in frame: sections allowed for the role, and a status strip. The server enforces access; this only hides links. */
export function Shell() {
  const { user, signOut, demoMode } = useAuth();
  const loc = useLocation();
  const online = useOnline();
  const [theme, toggleTheme] = useTheme();
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  const nav: NavItem[] = SECTIONS.filter((s) => !s.roles || s.roles.includes(user.role))
    .map((s) => ({ href: s.href, label: t(s.label), icon: s.icon, current: loc.pathname.startsWith(s.href) }));
  return (
    <div className="fx app-full" data-theme={theme}>
      <AppShell nav={nav} brand={<Link className="brand" to="/" title={t('portalHome')}>Fetena</Link>} status={<>
        <b>{ROLE_LABEL[user.role]}</b>
        <ConnectionState online={online} />
        {demoMode && <StatusBadge tone="provisional">{t('demoMode')}</StatusBadge>}
        <span className="end fx-row">
          <Link to="/">{t('portalHome')}</Link>
          <Button aria-pressed={theme === 'light'} onClick={toggleTheme}>{t('lightTheme')}</Button>
          <span className="muted">{user.name}</span>
          <Button onClick={() => void signOut()}>{t('signOut')}</Button>
        </span>
      </>}>
        <main className="page"><Outlet /></main>
      </AppShell>
    </div>
  );
}
