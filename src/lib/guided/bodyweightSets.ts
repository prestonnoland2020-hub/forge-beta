/* BODYWEIGHT BEST SETS. A move with no weight (squat, push-up, plank) used to
   save no top set, so Progress and the plan engine saw nothing of a Home
   workout. Each such move now saves ONE best set: most reps, weight 0.

   A weight-0 set is NOT a strength set. It lives on the day as
   `bodyweightSets`, apart from `topSets`, so every max, goal %, plan wave and
   coach "best lift" number reads only real loads (no 0-lb maxes, no NaN). On
   the account it is a top_sets row with weight 0 (the column allows it). */
import { bodyweightLines } from './notes';

export type BodyweightSet = { lift: string; muscle: string; reps: number };
type Done = { name: string; muscles: string[]; weight: number | null; reps: number; feel: unknown; moveId: string };

/* The best set (most reps) of each unloaded move. */
export function bestBodyweightSets(sets: Done[]): BodyweightSet[] {
  const best = new Map<string, BodyweightSet>();
  for (const item of sets) {
    if (item.feel === null || item.weight !== null || item.moveId.endsWith(':warmup') || !(item.reps > 0)) continue;
    const seen = best.get(item.name);
    if (!seen || item.reps >= seen.reps) best.set(item.name, { lift: item.name, muscle: item.muscles[0] || 'Full body', reps: item.reps });
  }
  return [...best.values()];
}

/* Server rows -> strength sets and bodyweight sets. */
export function splitBodyweight<T extends { lift: string; muscle: string; weight: number; reps: number }>(rows: T[]): { strength: T[]; bodyweight: BodyweightSet[] } {
  const strength: T[] = []; const bodyweight: BodyweightSet[] = [];
  for (const row of rows) { if (row.weight > 0) strength.push(row); else if (row.reps > 0) bodyweight.push({ lift: row.lift, muscle: row.muscle, reps: row.reps }); }
  return { strength, bodyweight };
}

/* Two lists of a day's bodyweight sets: one move keeps its best reps. */
export function mergeBodyweight(a: BodyweightSet[] | undefined, b: BodyweightSet[] | undefined): BodyweightSet[] | undefined {
  /* Keyed by move and compared by reps only: not a strength bests map
     (oneauthority.mjs keeps that one in aiPlanService). */
  const byMove = new Map<string, BodyweightSet>();
  for (const set of [...(a || []), ...(b || [])]) { const seen = byMove.get(set.lift); if (!seen || set.reps >= seen.reps) byMove.set(set.lift, set); }
  return byMove.size ? [...byMove.values()] : undefined;
}

/* "Bodyweight × 14" for the Logbook and Today; seconds for a timed move.
   Days saved before this have no sets and read their notes as before. */
export function bodyweightRows(record: { bodyweightSets?: BodyweightSet[]; notes?: string } | undefined): Array<{ name: string; detail: string }> {
  if (!record) return [];
  const fromNotes = bodyweightLines(record.notes);
  if (!record.bodyweightSets?.length) return fromNotes;
  return record.bodyweightSets.map(set => {
    const timed = fromNotes.find(line => line.name === set.lift && /\ds$/.test(line.detail));
    return { name: set.lift, detail: `Bodyweight × ${set.reps}${timed ? 's' : ''}` };
  });
}
