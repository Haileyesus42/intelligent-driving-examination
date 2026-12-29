import { useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { ROLE_LABEL } from '../format';
import '../design/tokens.css';
import '../design/components.css';
import '../design/layout.css';
import { AppShell, ConnectionState, type NavItem } from '../design/AppShell';
import { Button, StatusBadge } from '../design/primitives';
import { useOnline } from '../design/useOnline';
import { ControlRoom } from './ControlRoom';
import { Live } from './Live';
import { SessionsPage } from '../pages/Sessions';
import { Workspace } from './Workspace';

/** Layout proposal for the new screens. Reads the real API; current pages are untouched. */
export default function Preview() {
  const { user, demoMode, signOut } = useAuth();
  const loc = useLocation();
  const online = useOnline();
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  const oversee = user.role === 'manager' || user.role === 'auditor';
  const at = (p: string) => (p === '/preview' ? loc.pathname === p : loc.pathname.startsWith(p));
  const item = (label: string, href: string, icon: NavItem['icon']): NavItem => ({ label, href, icon, current: at(href) });
  const nav = [
    item('Control room', '/preview', 'info'),
    item('Sessions', '/preview/sessions', 'neutral'),
    ...(oversee ? [item('Live', '/preview/live', 'video')] : []),
  ];
  return (
    <div className="fx app-full" data-theme={theme}>
      <AppShell nav={nav} status={<>
        <b>{ROLE_LABEL[user.role]}</b>
        <ConnectionState online={online} />
        {demoMode && <StatusBadge tone="provisional">Mock data</StatusBadge>}
        <StatusBadge tone="neutral">Layout preview</StatusBadge>
        <span className="end fx-row">
          <Link to="/sessions" className="muted">Current app</Link>
          <Button aria-pressed={theme === 'light'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>Light theme</Button>
          <Button onClick={() => void signOut()}>Sign out {user.name}</Button>
        </span>
      </>}>
        <main>
          <Routes>
            <Route index element={<ControlRoom oversee={oversee} />} />
            <Route path="sessions" element={<SessionsPage base="/preview/sessions" />} />
            <Route path="sessions/:id" element={<Workspace tab="evidence" />} />
            <Route path="sessions/:id/scoring" element={<Workspace tab="scoring" />} />
            <Route path="sessions/:id/comparison" element={<Workspace tab="comparison" />} />
            {oversee && <Route path="live" element={<Live />} />}
            <Route path="*" element={<Navigate to="/preview" replace />} />
          </Routes>
        </main>
      </AppShell>
    </div>
  );
}
