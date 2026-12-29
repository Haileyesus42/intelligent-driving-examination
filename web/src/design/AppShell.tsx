import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon, StatusBadge, type IconName } from './primitives';
import { t } from './strings';

export interface NavItem { label: string; href: string; icon: IconName; current?: boolean; count?: number }
/** Navigation rail, a status strip that is always visible, and the work area. */
export function AppShell({ nav, status, children, brand }: { nav: NavItem[]; status: ReactNode; children: ReactNode; brand?: ReactNode }) {
  return (
    <div className="shell">
      <nav className="rail" aria-label="Sections">
        {brand}
        {nav.map((n) => <Link key={n.href} to={n.href} aria-current={n.current ? 'page' : undefined}><Icon name={n.icon} />{n.label}{n.count !== undefined && <span className="count" aria-label={`${n.count} need you`}>{n.count}</span>}</Link>)}
      </nav>
      <div>
        <header className="status">{status}</header>
        <div className="content">{children}</div>
      </div>
    </div>
  );
}

export const ConnectionState = ({ online }: { online: boolean }) =>
  online ? <span role="status"><StatusBadge tone="ok">{t('connected')}</StatusBadge></span> : <span role="status"><StatusBadge tone="crit">{t('offline')}</StatusBadge></span>;
