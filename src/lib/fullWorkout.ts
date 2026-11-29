import { canonicalLiftKey } from './liftAliases';

/* BUILD MY WORKOUT.

   Today's top sets are the point; this wraps them in a whole session for the
   athlete who wants one written: each top set gets two back-off sets under it,
   and every muscle the day trains gets an accessory with a rep range and a
   weight from the last time it was logged. Nothing here changes what counts:
   progression still reads the top sets. */

export type TopLine = { exercise: string; muscle: string; weight: number; reps: number };
export type LibraryLike = { name: string; kind: string; muscles: string[]; detail: string; enabled: boolean };
export type HistoryLike = { date: string; topSets?: Array<{ lift: string; weight: number; reps: number; completed?: boolean }> };

export type WorkoutBlock = {
  exercise: string;
  muscle: string;
  kind: 'top' | 'accessory';
  /* The top set (kind top) or the working weight (accessory); 0 = not known yet. */
  weight: number;
  reps: number;
  /* What the line says under the name: "2 × 7 @ 190 back-off", "3 × 10–12". */
  plan: string;
};

/* HOW MANY ACCESSORIES FIT. A top set with its warm-up and back-offs is about
   13 minutes; an accessory, three sets with rest, about 6. The day's own
   length decides: a 45-minute day with one top set gets five, a day with four
   top sets gets the minimum. Never fewer than two, never more than six. */
const TOP_MINUTES = 13, ACCESSORY_MINUTES = 6;
export function accessoryRoom(topSets: number, minutes?: number) {
  if (!minutes || !(minutes > 0)) return 6;
  return Math.max(2, Math.min(6, Math.floor((minutes - topSets * TOP_MINUTES) / ACCESSORY_MINUTES)));
}
const plate = (weight: number, metric: boolean) => { const step = metric ? 2.5 : 5; return Math.round(weight / step) * step; };

/* A back-off set: 85% of the top set for two more reps, twice. The volume
   that builds the top set without asking for another one. */
export function backOff(weight: number, reps: number, metric: boolean) {
  return { sets: 2, reps: reps + 2, weight: weight > 0 ? plate(weight * 0.85, metric) : 0 };
}

const lastSet = (records: HistoryLike[], name: string) => {
  const key = canonicalLiftKey(name);
  let best: { date: string; weight: number; reps: number } | null = null;
  for (const record of records) for (const set of record.topSets || []) {
    if (set.completed === false || canonicalLiftKey(set.lift) !== key || !(Number(set.weight) > 0)) continue;
    if (!best || record.date > best.date) best = { date: record.date, weight: Number(set.weight), reps: Number(set.reps) || 0 };
  }
  return best;
};
const lastWeight = (records: HistoryLike[], name: string) => lastSet(records, name)?.weight || 0;

/* AN ACCESSORY MOVES TOO. It used to repeat the last weight logged, forever.
   Now it is the oldest rule in the gym: stay at a weight until you get the
   top of the range, then add the smallest plate and start again at the
   bottom. Miss the range by a lot and it comes down a step.
     12 or more last time  → weight up (about 5%, at least one plate step), aim for 10
     8 to 11               → same weight, one more rep than last time
     under 8               → weight down 10% */
const RANGE_LOW = 10, RANGE_HIGH = 12;
export function accessoryTarget(last: { weight: number; reps: number } | null, metric: boolean, unit: string): { weight: number; reps: number; plan: string } {
  if (!last || !(last.weight > 0)) return { weight: 0, reps: RANGE_LOW, plan: `3 × ${RANGE_LOW}–${RANGE_HIGH} · pick a weight you could do 14 times` };
  const step = metric ? 2.5 : 5;
  const range = `3 × ${RANGE_LOW}–${RANGE_HIGH}`;
  if (last.reps >= RANGE_HIGH) {
    const weight = Math.max(last.weight + step, plate(last.weight * 1.05, metric));
    return { weight, reps: RANGE_LOW, plan: `${range} @ ${weight} ${unit} · up from ${last.weight}, you got ${last.reps}` };
  }
  if (last.reps > 0 && last.reps < 8) {
    const weight = Math.max(step, Math.min(last.weight - step, plate(last.weight * 0.9, metric)));
    return { weight, reps: RANGE_LOW, plan: `${range} @ ${weight} ${unit} · down from ${last.weight}, to get back in range` };
  }
  const reps = Math.min(RANGE_HIGH, Math.max(RANGE_LOW, last.reps + 1));
  return { weight: last.weight, reps, plan: `${range} @ ${last.weight} ${unit}${last.reps > 0 ? ` · ${last.reps} last time, get ${RANGE_HIGH} to move up` : ''}` };
}

/* `plateaus`: lifts the plan has found stuck (lib/plateau), each with the
   variation chosen to break it, if the library has one. */
export function buildFullWorkout(input: { topSets: TopLine[]; dayMuscles: string[]; library: LibraryLike[]; records: HistoryLike[]; metric: boolean; unit: string; plateaus?: Map<string, string | null>; /* how long the day's lifting is meant to take */ minutes?: number }): WorkoutBlock[] {
  const MAX_ACCESSORIES = accessoryRoom(input.topSets.length, input.minutes);
  const { topSets, library, records, metric, unit } = input;
  const plateaus = input.plateaus || new Map<string, string | null>();
  const used = new Set(topSets.map(set => canonicalLiftKey(set.exercise)));
  const blocks: WorkoutBlock[] = topSets.map(set => {
    const stuck = plateaus.has(canonicalLiftKey(set.exercise));
    /* A high-rep top set is already volume: two more of the same, not a
       lighter set of fourteen. */
    if ((set.reps || 5) >= 10) return { exercise: set.exercise, muscle: set.muscle, kind: 'top', weight: set.weight, reps: set.reps, plan: `Then ${stuck ? 3 : 2} more sets of ${set.reps}${stuck ? ' (plateau plan)' : ''}` };
    /* A STUCK LIFT GETS ONE MORE BACK-OFF SET: more work at the weight that
       matters is the first thing a coach changes. */
    const back = backOff(set.weight, set.reps || 5, metric);
    const sets = stuck ? back.sets + 1 : back.sets;
    return { exercise: set.exercise, muscle: set.muscle, kind: 'top', weight: set.weight, reps: set.reps,
      plan: `${back.weight ? `Then ${sets} × ${back.reps} @ ${back.weight} ${unit}` : `Then ${sets} × ${back.reps} a little lighter`}${stuck ? ' (plateau plan)' : ''}` };
  });
  /* AND A VARIATION THAT TRAINS THE STICKING POINT, first among the
     accessories, heavier than the rest: 3 × 6–8. */
  for (const set of topSets) {
    const variation = plateaus.get(canonicalLiftKey(set.exercise));
    if (!variation || used.has(canonicalLiftKey(variation)) || blocks.filter(block => block.kind === 'accessory').length >= MAX_ACCESSORIES) continue;
    used.add(canonicalLiftKey(variation));
    const weight = lastWeight(records, variation);
    blocks.push({ exercise: variation, muscle: set.muscle, kind: 'accessory', weight, reps: 8,
      plan: `Plateau breaker for ${set.exercise} · 3 × 6–8${weight ? ` @ ${weight} ${unit}` : ' · a weight you could do 10 times'}` });
  }
  /* TWO MOVEMENTS FOR EVERY MUSCLE THE DAY TRAINS. A muscle a top set leads
     already has its first (the top set and its back-offs), so it gets one
     accessory; a muscle no top set leads gets two. One pass gives every
     muscle its first accessory — the ones the top sets do not lead come
     first — and a second pass gives the unled ones their second, so when the
     day runs out of room it is the second helpings that go, not a muscle. */
  const muscles = [...new Set([...input.dayMuscles, ...topSets.map(set => set.muscle)])].filter(muscle => muscle && muscle !== 'Cardio' && muscle !== 'Primary');
  const ledByTop = new Set(topSets.map(set => set.muscle));
  const unled = muscles.filter(muscle => !ledByTop.has(muscle));
  const order = [...unled, ...muscles.filter(muscle => ledByTop.has(muscle)), ...unled];
  const strength = library.filter(item => item.enabled && item.kind === 'Strength' && !/hyrox|crossfit/i.test(item.detail));
  for (const muscle of order) {
    if (blocks.filter(block => block.kind === 'accessory').length >= MAX_ACCESSORIES) break;
    const leads = strength.filter(item => item.muscles[0] === muscle && !used.has(canonicalLiftKey(item.name)));
    /* An accessory movement before a second main lift, and one with history
       before one without, so the weight can be given. */
    const pick = [...leads].sort((a, b) => Number(/accessory/i.test(b.detail)) - Number(/accessory/i.test(a.detail)) || Number(lastWeight(records, b.name) > 0) - Number(lastWeight(records, a.name) > 0))[0];
    if (!pick) continue;
    used.add(canonicalLiftKey(pick.name));
    if (/bodyweight/i.test(pick.detail)) { blocks.push({ exercise: pick.name, muscle, kind: 'accessory', weight: 0, reps: 10, plan: '3 × 10–15' }); continue; }
    const target = accessoryTarget(lastSet(records, pick.name), metric, unit);
    blocks.push({ exercise: pick.name, muscle, kind: 'accessory', weight: target.weight, reps: target.reps, plan: target.plan });
  }
  return blocks;
}

/* The main thing today asks for, said once: the first goal lift on the day,
   or the first lift. */
export function todaysObjective(topSets: TopLine[], isGoalLift: (exercise: string) => boolean): TopLine | null {
  return topSets.find(set => isGoalLift(set.exercise)) || topSets[0] || null;
}

/* The warm-up to a top set, in plate steps. */
export function warmupRamp(weight: number, metric: boolean): number[] {
  if (!(weight > 0)) return [];
  const bar = metric ? 20 : 45;
  return [0.5, 0.7, 0.85].map(share => plate(weight * share, metric)).filter((value, index, list) => value > bar && value < weight && list.indexOf(value) === index);
}
