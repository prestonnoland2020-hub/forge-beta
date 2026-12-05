/* SKIPPED TWICE, SWAPPED. Preston's rule: an accessory skipped two workouts
   in a row is swapped for another automatically. A skip in the voice-guided
   workout counts one; doing it resets the count. Two in a row and Build my
   workout leaves it out, the same way "Not at this gym" does, so the next
   pick for that muscle takes its place. Stored on the phone, backed up with
   the account (forge-* keys travel with it). */
import { canonicalLiftKey } from './liftAliases';

export const SKIPS_KEY = 'forge-accessory-skips-v1';
const read = (): Record<string, number> => { try { const raw = JSON.parse(localStorage.getItem(SKIPS_KEY) || '{}'); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; } };
const write = (value: Record<string, number>) => { try { localStorage.setItem(SKIPS_KEY, JSON.stringify(value)); } catch { /* fine */ } };

/* Counted once per workout: saying skip on a set and then on the rest is one skip. */
export function noteSkipped(exercise: string, already: Set<string>) {
  const key = canonicalLiftKey(exercise);
  if (already.has(key)) return; already.add(key);
  const all = read(); write({ ...all, [key]: (all[key] || 0) + 1 });
}
export function noteDone(exercise: string) {
  const key = canonicalLiftKey(exercise); const all = read();
  if (all[key] && all[key] < 2) { const { [key]: _gone, ...rest } = all; write(rest); }
}
/* Lift keys skipped twice running: left out of Build my workout. */
export function skippedOut(): Set<string> { return new Set(Object.entries(read()).filter(([, count]) => count >= 2).map(([key]) => key)); }
