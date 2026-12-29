import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { t } from './design/strings';

let unsaved = false;
/** For actions that leave without navigating, such as signing out. */
export const mayLeave = (): boolean => !unsaved || window.confirm(t('leaveUnsaved'));

/** Asks before unsaved work is left behind: closing the tab, following a link or going back. */
export function useUnsavedGuard(dirty: boolean): void {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm(t('leaveUnsaved'))) blocker.proceed(); else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    if (!dirty) return;
    unsaved = true;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => { unsaved = false; window.removeEventListener('beforeunload', warn); };
  }, [dirty]);
}
