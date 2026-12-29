import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { t, type StringKey } from '../design/strings';

const TABS: [string, StringKey, string[]][] = [
  ['/sessions', 'tabTests', ['manager', 'auditor', 'reviewer', 'second_reviewer']],
  ['/requests', 'navRequests', ['manager', 'auditor']],
  ['/audit', 'navAudit', ['auditor']],
];

export function RecordsTabs() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const tabs = TABS.filter(([, , roles]) => roles.includes(user!.role));
  // Only on the list pages themselves, not on a single record.
  if (tabs.length < 2 || !tabs.some(([href]) => href === pathname)) return null;
  return <nav className="tabs" aria-label={t('navRecords')}>{tabs.map(([href, label]) => <Link key={href} to={href} aria-current={pathname === href ? 'page' : undefined}>{t(label)}</Link>)}</nav>;
}
