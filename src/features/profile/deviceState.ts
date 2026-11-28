/* NOTHING IS LOST BY SIGNING OUT.

   Workouts, goals, the split and the profile have always lived on the
   account. A long tail of other things lived only in this phone's storage:
   the guided coach's setup and the weights it has learned for each move,
   voice and notification choices, which prompts were dismissed, coach
   overrides. Signing out clears that storage (so the next account on the
   phone does not inherit it), and a new phone never had it — so all of it
   was quietly lost.

   This keeps a copy of that tail on the account, in one row, and puts it
   back at sign-in.

   EVERYTHING BY DEFAULT. The list below is what is left OUT — things that
   already have their own home on the account, things that belong to the
   device, and things that are only true for a moment. A key added to the app
   next month is backed up without anyone remembering to add it here.

   THE ORDER MATTERS. A phone that has just signed in holds nothing; if it
   uploaded first it would replace the copy with nothing. So a device uploads
   only after it has restored for this sign-in (the marker), and sign-out
   uploads one last time before the storage is cleared. */
import { supabase } from '../../lib/supabase';
import { isDemoMode } from '../../lib/env';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
export type DeviceState = Record<string, string>;

const RESTORED_KEY = 'forge-device-state-restored';
const SENT_KEY = 'forge-device-state-sent';

/* Already on the account through their own tables — these are caches of it,
   and restoring an old cache over the real thing would be a step backwards. */
const HAS_OWN_HOME = ['forge-workout-history-v1', 'forge-workout-pending-v1', 'forge-goals', 'forge-training-plan-v1', 'forge-ai-plan-v1',
  'forge-training-library-v1', 'forge-athlete-notes-v1', 'forge-check-ins-v1', 'forge-set-effort-v1', 'forge-plan', 'forge-demo-tier'];
/* The device's own: how it looks, its push token, what its microphone and
   voices are, who was last signed in on it. */
const THE_DEVICES = ['forge-last-user-id', 'forge-boot', 'forge-auto-update', 'forge-guided-mic-v1', 'forge-guided-voice-name', RESTORED_KEY, SENT_KEY];
/* True for a moment: a workout in progress, an invite being accepted. A
   "resume your workout" from three weeks ago on a new phone is worse than
   none. */
const FOR_A_MOMENT = ['forge-guided-resume-v1', 'forge-guided-live-v1', 'forge-partner-invite'];
const SKIP = new Set([...HAS_OWN_HOME, ...THE_DEVICES, ...FOR_A_MOMENT]);
/* Families of keys: appearance and push are the device's, the setup has its
   own home, the goal read-outs are answers that can be asked for again. */
const SKIP_PREFIX = ['forge-appearance', 'forge-native-push', 'forge-athlete-setup', 'forge-goal-assessment-v1', 'forge-goal-coach-v1', 'forge-workout-open-'];
/* One runaway value must not sink the rest. */
const MAX_VALUE = 120_000;
const MAX_TOTAL = 600_000;

export const isBackedUp = (key: string) => key.startsWith('forge-') && !SKIP.has(key) && !SKIP_PREFIX.some(prefix => key.startsWith(prefix));

export function snapshot(store: Store): DeviceState {
  const entries: Array<[string, string]> = [];
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (!key || !isBackedUp(key)) continue;
    const value = store.getItem(key);
    if (value === null || value.length > MAX_VALUE) continue;
    entries.push([key, value]);
  }
  /* Smallest first, so if the total is ever over, what is dropped is the one
     big thing and not forty small ones. */
  entries.sort((a, b) => a[1].length - b[1].length || a[0].localeCompare(b[0]));
  const state: DeviceState = {}; let total = 0;
  for (const [key, value] of entries) { if (total + value.length > MAX_TOTAL) break; state[key] = value; total += value.length; }
  return Object.fromEntries(Object.entries(state).sort(([a], [b]) => a.localeCompare(b)));
}

/* Fills what this device is missing. What is already here is newer — it was
   put here on this device — and is left alone. Returns how many were put back. */
export function restoreInto(store: Store, state: unknown): number {
  if (!state || typeof state !== 'object') return 0;
  let restored = 0;
  for (const [key, value] of Object.entries(state as Record<string, unknown>)) {
    if (typeof value !== 'string' || !isBackedUp(key) || store.getItem(key) !== null) continue;
    try { store.setItem(key, value); restored += 1; } catch { /* full: keep going with the rest */ }
  }
  return restored;
}

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* fine */ } };
export const restoredFor = (userId: string) => isDemoMode || read(RESTORED_KEY) === userId;

const within = <T,>(work: PromiseLike<T>, ms: number): Promise<T> => Promise.race([Promise.resolve(work), new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);

/* Puts the account's copy back on this device. True once it is known what
   the account holds (including "nothing"); false when it could not be
   reached, in which case nothing is marked and nothing will be uploaded over
   it until a later try succeeds. Never throws. */
export async function restoreDeviceState(userId: string, ms = 3500): Promise<boolean> {
  if (isDemoMode) return true;
  if (restoredFor(userId)) return true;
  try {
    const { data, error } = await within(supabase.from('athlete_device_state').select('state').eq('owner_id', userId).maybeSingle(), ms);
    if (error) return false;
    restoreInto(localStorage, (data as { state?: unknown } | null)?.state);
    write(RESTORED_KEY, userId);
    /* What is here now is what the account has, plus anything this device
       already had; the next backup sends the difference. */
    return true;
  } catch { return false; }
}

/* Sends this device's copy if it has changed. 'saved' when the account is up
   to date, 'skipped' when this device has not restored yet (its copy is not
   the whole picture), 'failed' when it could not be sent. Never throws. */
export async function backupDeviceState(ms = 6000): Promise<'saved' | 'skipped' | 'failed'> {
  if (isDemoMode) return 'saved';
  try {
    const { data: auth } = await within(supabase.auth.getSession(), ms);
    const userId = auth.session?.user?.id;
    if (!userId || !restoredFor(userId)) return 'skipped';
    const state = snapshot(localStorage);
    const body = JSON.stringify(state);
    if (read(SENT_KEY) === `${userId}:${body.length}:${hash(body)}`) return 'saved';
    const { error } = await within(supabase.from('athlete_device_state').upsert({ owner_id: userId, state, updated_at: new Date().toISOString() }, { onConflict: 'owner_id' }), ms);
    if (error) return 'failed';
    write(SENT_KEY, `${userId}:${body.length}:${hash(body)}`);
    return 'saved';
  } catch { return 'failed'; }
}

function hash(text: string): string {
  let value = 5381;
  for (let index = 0; index < text.length; index += 1) value = ((value << 5) + value + text.charCodeAt(index)) | 0;
  return (value >>> 0).toString(36);
}

/* BEFORE THE PHONE IS CLEARED: make sure the account has everything. False
   only when there is something here that could not be sent. */
export async function flushDeviceState(): Promise<boolean> {
  if (isDemoMode) return true;
  try {
    const { data: auth } = await within(supabase.auth.getSession(), 4000);
    const userId = auth.session?.user?.id;
    if (!userId) return true;
    if (!restoredFor(userId) && !(await restoreDeviceState(userId))) return false;
    return await backupDeviceState() === 'saved';
  } catch { return false; }
}
