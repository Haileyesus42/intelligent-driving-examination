import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon, StatusBadge, type IconName } from './primitives';

export interface NavItem { label: string; href: string; icon: IconName; current?: boolean }
/** Navigation rail, a status strip that is always visible, and the work area. */
export function AppShell({ nav, status, children }: { nav: NavItem[]; status: ReactNode; children: ReactNode }) {
  return (
    <div className="shell">
      <nav className="rail" aria-label="Sections">
        {nav.map((n) => <Link key={n.href} to={n.href} aria-current={n.current ? 'page' : undefined}><Icon name={n.icon} />{n.label}</Link>)}
      </nav>
      <div>
        <div className="status" role="status">{status}</div>
        <div className="content">{children}</div>
      </div>
    </div>
  );
}

export const ConnectionState = ({ online }: { online: boolean }) =>
  online ? <StatusBadge tone="ok">Connected</StatusBadge> : <StatusBadge tone="crit">Offline</StatusBadge>;
