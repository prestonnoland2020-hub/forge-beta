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
  /* Accessories: how many sets. A muscle's first movement is three, its second two. */
  sets?: number;
};

/* WHAT FITS. A top set with its warm-up and back-offs is about 13 minutes;
   an accessory set with its rest about 2. The day's own length decides how
   much is written: never fewer than two accessories, never more than six. */
const TOP_MINUTES = 13, SET_MINUTES = 2, MIN_ACCESSORIES = 2, MAX_ACCESSORIES = 6;
export function accessoryMinutes(topSets: number, minutes?: number) {
  return minutes && minutes > 0 ? Math.max(0, minutes - topSets * TOP_MINUTES) : Infinity;
}

/* WHAT THE ATHLETE HAS TO TRAIN WITH. Every library movement names its
   equipment first ("Dumbbell · Accessory"). At a gym everything is on the
   floor. At home only what they said they own is: a cable pushdown is no use
   in a living room. Top sets are the athlete's own split and are never
   filtered — this is for the movements Forge adds. */
export function canUseAt(detail: string, place?: string, gear: string[] = []) {
  if (place !== 'Home') return true;
  const kit = (detail.split('·')[0] || '').toLowerCase();
  if (/bodyweight/.test(kit)) return true;
  if (/dumbbell/.test(kit)) return gear.includes('Dumbbells');
  if (/kettlebell/.test(kit)) return gear.includes('Kettlebell');
  return false;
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
export function accessoryTarget(last: { weight: number; reps: number } | null, metric: boolean, unit: string, sets = 3): { weight: number; reps: number; plan: string } {
  if (!last || !(last.weight > 0)) return { weight: 0, reps: RANGE_LOW, plan: `${sets} × ${RANGE_LOW}–${RANGE_HIGH} · pick a weight you could do 14 times` };
  const step = metric ? 2.5 : 5;
  const range = `${sets} × ${RANGE_LOW}–${RANGE_HIGH}`;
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
export function buildFullWorkout(input: { topSets: TopLine[]; dayMuscles: string[]; library: LibraryLike[]; records: HistoryLike[]; metric: boolean; unit: string; plateaus?: Map<string, string | null>; /* how long the day's lifting is meant to take */ minutes?: number; /* the accessories this day had last time, so it is the same workout again */ saved?: string[]; /* where they train and what they own (lib canUseAt) */ place?: string; gear?: string[] }): WorkoutBlock[] {
  let room = accessoryMinutes(input.topSets.length, input.minutes);
  const saved = new Set((input.saved || []).map(name => canonicalLiftKey(name)));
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
  /* TWO MOVEMENTS FOR EVERY MUSCLE, THREE SETS THEN TWO. A muscle's first
     movement gets three sets and its second gets two. For a muscle a top set
     leads, the top set and its two back-offs ARE the three, so it gets one
     accessory of two sets; a muscle no top set leads gets an accessory of
     three and then one of two.

     Firsts are chosen before seconds, so when the day runs out of time it is
     a second helping that goes, not a muscle.

     THE SAME WORKOUT NEXT TIME. A movement this day had before is chosen
     again ahead of anything else: an accessory only progresses if it comes
     back, and a day that reshuffles is a day nobody can beat. */
  const muscles = [...new Set([...input.dayMuscles, ...topSets.map(set => set.muscle)])].filter(muscle => muscle && muscle !== 'Cardio' && muscle !== 'Primary');
  const ledByTop = new Set(topSets.map(set => set.muscle));
  const unled = muscles.filter(muscle => !ledByTop.has(muscle));
  const slots = [...unled.map(muscle => ({ muscle, sets: 3 })), ...muscles.filter(muscle => ledByTop.has(muscle)).map(muscle => ({ muscle, sets: 2 })), ...unled.map(muscle => ({ muscle, sets: 2 }))];
  const strength = library.filter(item => item.enabled && item.kind === 'Strength' && !/hyrox|crossfit/i.test(item.detail) && canUseAt(item.detail, input.place, input.gear));
  const count = () => blocks.filter(block => block.kind === 'accessory').length;
  for (const slot of slots) {
    if (count() >= MAX_ACCESSORIES) break;
    const cost = slot.sets * SET_MINUTES;
    if (cost > room && count() >= MIN_ACCESSORIES) continue;
    const leads = strength.filter(item => item.muscles[0] === slot.muscle && !used.has(canonicalLiftKey(item.name)));
    /* What this day had before, then an accessory movement before a second
       main lift, then one with history so the weight can be given. */
    const pick = [...leads].sort((a, b) => Number(saved.has(canonicalLiftKey(b.name))) - Number(saved.has(canonicalLiftKey(a.name))) || Number(/accessory/i.test(b.detail)) - Number(/accessory/i.test(a.detail)) || Number(lastWeight(records, b.name) > 0) - Number(lastWeight(records, a.name) > 0))[0];
    if (!pick) continue;
    used.add(canonicalLiftKey(pick.name));
    room -= cost;
    if (/bodyweight/i.test(pick.detail)) { blocks.push({ exercise: pick.name, muscle: slot.muscle, kind: 'accessory', weight: 0, reps: 10, sets: slot.sets, plan: `${slot.sets} × 10–15` }); continue; }
    const target = accessoryTarget(lastSet(records, pick.name), metric, unit, slot.sets);
    blocks.push({ exercise: pick.name, muscle: slot.muscle, kind: 'accessory', weight: target.weight, reps: target.reps, sets: slot.sets, plan: target.plan });
  }
  /* Read muscle by muscle, the way it is trained: both biceps movements,
     then both triceps. The plateau breaker, if any, stays first. */
  const rank = (block: WorkoutBlock) => block.kind === 'top' ? -2 : block.sets === undefined ? -1 : [...unled, ...muscles].indexOf(block.muscle);
  blocks.sort((a, b) => rank(a) - rank(b) || (b.sets || 0) - (a.sets || 0));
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
