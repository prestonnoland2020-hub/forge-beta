import type { Session, User } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { isDemoMode } from '../../lib/env';
import { signOut as signOutOfSupabase } from './authService';
import { backupDeviceState, flushDeviceState, restoreDeviceState, restoredFor } from '../profile/deviceState';

type AuthState = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | undefined>(undefined);

/* WHOSE DATA IS ON THIS DEVICE. Training history, goals, the split, the AI
   block and the library are cached in localStorage under fixed keys — the
   right choice for a phone that is one athlete's, and a leak the moment a
   second account signs in on the same browser: the first athlete's goals
   merged into the second's, their history showed until the server answered,
   and the next save wrote it under the new owner. The cache belongs to one
   account at a time; a different account arriving clears it first.
   Appearance is the device's, not the account's, and stays. */
const LAST_USER_KEY = 'forge-last-user-id';
const DEVICE_KEYS = ['forge-appearance-v5', 'forge-appearance-v4', 'forge-appearance-v3', 'forge-appearance-v2', LAST_USER_KEY];
export function clearAccountCache() {
  try {
    Object.keys(localStorage)
      .filter(key => key.startsWith('forge-') && !DEVICE_KEYS.includes(key))
      .forEach(key => localStorage.removeItem(key));
  } catch { /* storage unavailable — nothing cached to leak */ }
}
/* Returns true when a DIFFERENT account was here before — the cache is
   already cleared by then, and the app needs a fresh start to forget the
   state its providers read at mount. */
function claimDevice(userId: string): boolean {
  try {
    const last = localStorage.getItem(LAST_USER_KEY);
    if (last && last !== userId) { clearAccountCache(); localStorage.setItem(LAST_USER_KEY, userId); return true; }
    localStorage.setItem(LAST_USER_KEY, userId);
  } catch { /* ignore */ }
  return false;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const previewSession = isDemoMode ? ({
    user: { id: 'preview-user', email: 'preston@example.com' },
  } as Session) : null;
  const [session, setSession] = useState<Session | null>(previewSession);
  const [loading, setLoading] = useState(!isDemoMode);

  useEffect(() => {
    if (isDemoMode) return;
    let active = true;

    /* THE USER IS THE SAME PERSON UNTIL THEY ARE NOT. auth-js hands over a
       freshly parsed session on every event — token refresh, tab focus,
       INITIAL_SESSION — and each one used to become a new `user` object,
       which every provider keyed its hydration on. An hour into a workout
       the JWT refreshed, the profile reloaded, the gate showed "Loading your
       training profile…", and the log with its unsaved sets unmounted. The
       session only changes here when the account does. */
    const commit = (next: Session | null) => {
      setSession(current => !next ? null : current?.user?.id === next.user?.id ? current : next);
      setLoading(false);
    };
    /* WHAT THE PHONE KEPT IS PUT BACK BEFORE THE APP READS IT. A device that
       has just signed in holds none of the things that only ever lived in its
       storage (the guided coach's setup, learned weights, voice and
       notification choices); the account's copy goes back first, so every
       screen opens on it instead of on empty. Once per sign-in, a few seconds
       at most; if the account cannot be reached the app opens anyway and the
       copy goes back when it can. */
    const restoring = new Set<string>();
    const adopt = (next: Session | null) => {
      const id = next?.user?.id;
      if (id && claimDevice(id)) { window.location.reload(); return; }
      if (id && !restoredFor(id)) {
        if (restoring.has(id)) return;
        restoring.add(id);
        void restoreDeviceState(id).then(done => {
          restoring.delete(id);
          if (!done) window.addEventListener('online', () => { void restoreDeviceState(id); }, { once: true });
          if (active) commit(next);
        });
        return;
      }
      commit(next);
    };

    void supabase.auth.getSession().then(({ data }) => { if (active) adopt(data.session); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => adopt(nextSession));

    /* And kept up to date: when the app is put away, and every minute it is
       open. Only what changed is sent. */
    const backup = () => { void backupDeviceState(); };
    const onHide = () => { if (document.visibilityState === 'hidden') backup(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', backup);
    const timer = window.setInterval(backup, 60_000);

    return () => {
      active = false;
      listener.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', backup);
      window.clearInterval(timer);
    };
  }, []);

  /* NOTHING UNSAVED IS THROWN AWAY, AND NOTHING IS CLEARED UNTIL THE SIGN-OUT
     ACTUALLY HAPPENS.

     This wiped the cache first and signed out second. Two ways that cost
     someone their training. A session logged with no signal sits in the
     outbox — the banner says it is still saved on this device — and sign-out
     deleted it under a dialog reading "Your training is saved to your
     account", when it was not. And when the sign-out itself failed (offline is
     exactly when the outbox has something in it), the cache was already gone
     while the session stayed live.

     So: refuse while work is pending, sign out first, clear only once it has
     succeeded. */
  const lastSettingsWarning = useRef(0);
  const signOut = useCallback(async () => {
    let pending = 0;
    try { pending = (JSON.parse(localStorage.getItem('forge-workout-pending-v1') || '[]') as unknown[]).length; } catch { pending = 0; }
    if (pending) {
      throw new Error(`${pending === 1 ? 'One training day has' : `${pending} training days have`} not reached your account yet. Stay signed in until the sync finishes, or they will be lost.`);
    }
    /* The last copy of what only this phone holds goes to the account before
       the phone is cleared. If it cannot be sent, signing out now would lose
       it — so say so, the same as an unsynced workout. */
    if (!(await flushDeviceState())) {
      /* Said once, never a locked door: asking again within a minute signs
         out anyway. Workouts are refused outright above; these are settings. */
      const now = Date.now();
      if (now - lastSettingsWarning.current > 60_000) {
        lastSettingsWarning.current = now;
        throw new Error('Your coach setup and settings on this phone have not reached your account yet. Check your connection and try again. To sign out anyway and lose them, tap Sign out again.');
      }
    }
    await signOutOfSupabase();
    clearAccountCache();
    try { localStorage.removeItem(LAST_USER_KEY); } catch { /* ignore */ }
    if (!isDemoMode) { setSession(null); window.location.hash = '/login'; }
  }, []);

  const value = useMemo(
    () => ({ session, user: session?.user ?? null, loading, signOut }),
    [session, loading, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
