import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, SESSION_EXPIRED } from './api';
import type { User } from './types';

interface AuthState { user: User | null; signedOut: boolean; ready: boolean; demoMode: boolean; signIn: (u: string, p: string) => Promise<void>; signOut: () => Promise<void> }
const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  // The server ended the session while a page was open: go back to sign-in, and return here afterwards.
  useEffect(() => {
    const expired = () => setUser(null);
    window.addEventListener(SESSION_EXPIRED, expired);
    return () => window.removeEventListener(SESSION_EXPIRED, expired);
  }, []);

  useEffect(() => {
    void api.config().then((c) => setDemoMode(c.demoMode)).catch(() => undefined);
    api.me().then((r) => setUser(r.user)).catch(() => setUser(null)).finally(() => setReady(true));
  }, []);

  const value: AuthState = {
    user, signedOut, ready, demoMode,
    signIn: async (u, p) => { setUser((await api.login(u, p)).user); setSignedOut(false); },
    signOut: async () => { await api.logout(); setSignedOut(true); setUser(null); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
