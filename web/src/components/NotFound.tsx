import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { StateView } from '../design/primitives';
import { t } from '../design/strings';
import { homeFor } from './Shell';

export function NotFound({ detail }: { detail: string }) {
  const { user } = useAuth();
  return (
    <div className="stack-v">
      <h1>{t('notFound')}</h1>
      <StateView state="empty" title={t('notFound')} detail={detail} />
      <Link to={user ? homeFor(user.role) : '/login'}>{t('backHome')}</Link>
    </div>
  );
}
