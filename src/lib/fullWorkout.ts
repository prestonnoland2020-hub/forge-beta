import { canonicalLiftKey } from './liftAliases';
/* BUILD MY WORKOUT — only when the athlete asks Forge to write the whole
   session (Today's "Build my workout", and the voice-guided walk-through of
   it). Top-set logging is untouched: progression still reads the top sets.

   THE RULES ARE PRESTON'S (Nov 30, project doc
   forge-build-my-workout-rules-2026-11-30). Same inputs, same workout.
     Back-offs   2 sets at 85% of the top set, its reps + 2. Heavy days too.
     Accessories every muscle the day trains gets two: a compound for 3 sets,
                 then an isolation for 2 — muscles with a top set included.
     Order       top sets, then every 3-set accessory, then every 2-set one.
     Reps        strength goal 6–8; muscle, weight loss, hybrid 8–10.
     Progression up one plate step when the FIRST set reaches the top of the
                 range; down one step after missing the range twice running.
     Rest        legs 4–5 min top / 3 min accessory; chest & back 3 / 2:30;
                 arms & shoulders 2 / 2.
     Repeat      the same accessories every time a day comes round.
     Time        13 min a top set; an accessory set is its rest plus 45 s. If
                 the day does not fit, one set comes off everything first.
     No kit      bodyweight versions, lowered over three seconds. */
export type TopLine = { exercise: string; muscle: string; weight: number; reps: number };
export type LibraryLike = { name: string; kind: string; muscles: string[]; detail: string; enabled: boolean };
export type HistoryLike = { date: string; topSets?: Array<{ lift: string; weight: number; reps: number; completed?: boolean }> };
export type BuildGoal = 'strength' | 'muscle' | 'weight' | 'hybrid';
export type WorkoutBlock = {
  exercise: string;
  muscle: string;
  kind: 'top' | 'accessory';
  /* The top set (kind top) or the working weight (accessory); 0 = not known yet. */
  weight: number;
  reps: number;
  /* What the line says under the name: "Then 2 × 8 @ 230 lb", "3 × 8–10 @ 40 lb". */
  plan: string;
  /* Accessories: working sets. Top sets: back-off sets after the top set. */
  sets?: number;
  /* Back-offs after a top set: their weight and reps, for the guided walk-through. */
  backOff?: { sets: number; reps: number; weight: number };
  /* Seconds between sets, by muscle. */
  rest: number;
};

/* REST, BY MUSCLE. Legs are the biggest and the most tiring. */
const LEGS = new Set(['Quads', 'Hamstrings', 'Glutes', 'Calves', 'Legs']);
const TORSO = new Set(['Chest', 'Back', 'Lats', 'Traps']);
export function restFor(muscle: string, kind: 'top' | 'accessory') {
  if (LEGS.has(muscle)) return kind === 'top' ? 270 : 180;
  if (TORSO.has(muscle)) return kind === 'top' ? 180 : 150;
  return 120;
}
export const repRange = (goal: BuildGoal = 'hybrid'): [number, number] => goal === 'strength' ? [6, 8] : [8, 10];

/* COMPOUND OR ISOLATION, from the name: one joint moving is isolation. */
const ISOLATION = /curl|raise|fly|flye|pushdown|push-down|extension|kickback|pullover|crossover|pec deck|shrug|calf|wrist|crunch|face pull|rear delt|leg raise|abduct|adduct|plank/i;
export const isIsolation = (name: string) => ISOLATION.test(name);

/* WHAT FITS. A top set with its warm-up and back-offs is about 13 minutes;
   an accessory set is its rest plus 45 seconds of work. */
const TOP_MINUTES = 13, WORK_SECONDS = 45, MAX_ACCESSORIES = 8;
export const setMinutes = (muscle: string) => (restFor(muscle, 'accessory') + WORK_SECONDS) / 60;
export function accessoryMinutes(topSets: number, minutes?: number) {
  return minutes && minutes > 0 ? Math.max(0, minutes - topSets * TOP_MINUTES) : Infinity;
}

/* WHAT THE ATHLETE HAS TO TRAIN WITH. Every library movement names its
   equipment first ("Dumbbell · Accessory"). At a gym everything is on the
   floor. At home only what they said they own is. Top sets are the
   athlete's own split and are never filtered. */
/* THE FALLBACK SHELF. Most libraries hold a lift or two per muscle, not a
   compound AND an isolation; a slot the athlete's own library cannot fill is
   filled from here, so every muscle still gets its two. Their own movements
   always come first. */
const SHELF: LibraryLike[] = ([
  ['Chest', 'Incline Dumbbell Press', 'Dumbbell'], ['Chest', 'Cable Fly', 'Cable'], ['Chest', 'Dumbbell Fly', 'Dumbbell'], ['Chest', 'Push Up', 'Bodyweight'], ['Chest', 'Decline Push Up', 'Bodyweight'],
  ['Back', 'Lat Pulldown', 'Cable'], ['Back', 'Seated Cable Row', 'Cable'], ['Back', 'One Arm Dumbbell Row', 'Dumbbell'], ['Back', 'Straight Arm Pulldown', 'Cable'], ['Back', 'Dumbbell Pullover', 'Dumbbell'], ['Back', 'Inverted Row', 'Bodyweight'], ['Back', 'Superman Raise', 'Bodyweight'],
  ['Shoulders', 'Dumbbell Shoulder Press', 'Dumbbell'], ['Shoulders', 'Lateral Raise', 'Dumbbell'], ['Shoulders', 'Rear Delt Fly', 'Dumbbell'], ['Shoulders', 'Pike Push Up', 'Bodyweight'], ['Shoulders', 'Plank Shoulder Tap Raise', 'Bodyweight'],
  ['Biceps', 'Chin Up', 'Bodyweight'], ['Biceps', 'Barbell Curl', 'Barbell'], ['Biceps', 'Hammer Curl', 'Dumbbell'], ['Biceps', 'Dumbbell Curl', 'Dumbbell'], ['Biceps', 'Towel Curl', 'Bodyweight'],
  ['Triceps', 'Close Grip Bench Press', 'Barbell'], ['Triceps', 'Dumbbell Floor Press', 'Dumbbell'], ['Triceps', 'Triceps Pushdown', 'Cable'], ['Triceps', 'Overhead Dumbbell Extension', 'Dumbbell'], ['Triceps', 'Bench Dip', 'Bodyweight'], ['Triceps', 'Diamond Push Up Extension', 'Bodyweight'],
  ['Quads', 'Leg Press', 'Machine'], ['Quads', 'Goblet Squat', 'Dumbbell'], ['Quads', 'Bulgarian Split Squat', 'Dumbbell'], ['Quads', 'Leg Extension', 'Machine'], ['Quads', 'Bodyweight Squat', 'Bodyweight'], ['Quads', 'Wall Sit Extension', 'Bodyweight'],
  ['Hamstrings', 'Romanian Deadlift', 'Barbell'], ['Hamstrings', 'Dumbbell Romanian Deadlift', 'Dumbbell'], ['Hamstrings', 'Lying Leg Curl', 'Machine'], ['Hamstrings', 'Single Leg Hip Hinge', 'Bodyweight'], ['Hamstrings', 'Slider Leg Curl', 'Bodyweight'],
  ['Glutes', 'Hip Thrust', 'Barbell'], ['Glutes', 'Dumbbell Hip Thrust', 'Dumbbell'], ['Glutes', 'Cable Kickback', 'Cable'], ['Glutes', 'Glute Bridge', 'Bodyweight'], ['Glutes', 'Donkey Kickback', 'Bodyweight'],
  ['Calves', 'Standing Calf Raise', 'Machine'], ['Calves', 'Single Leg Calf Raise', 'Bodyweight'],
  ['Abs', 'Hanging Knee Raise', 'Bodyweight'], ['Abs', 'Cable Crunch', 'Cable'], ['Abs', 'Crunch', 'Bodyweight'],
  ['Forearms', 'Farmer Hold', 'Dumbbell'], ['Forearms', 'Wrist Curl', 'Dumbbell'],
] as Array<[string, string, string]>).map(([muscle, name, kit]) => ({ name, kind: 'Strength', muscles: [muscle], detail: `${kit} · Accessory`, enabled: true }));

export function canUseAt(detail: string, place?: string, gear: string[] = []) {
  if (place !== 'Home') return true;
  const kit = (detail.split('·')[0] || '').toLowerCase();
  if (/bodyweight/.test(kit)) return true;
  if (/dumbbell/.test(kit)) return gear.includes('Dumbbells');
  if (/kettlebell/.test(kit)) return gear.includes('Kettlebell');
  return false;
}
const plate = (weight: number, metric: boolean) => { const step = metric ? 2.5 : 5; return Math.round(weight / step) * step; };

/* A back-off set: 85% of the top set for two more reps, twice — heavy days
   included. The volume that builds the top set without asking for another. */
export function backOff(weight: number, reps: number, metric: boolean) {
  return { sets: 2, reps: reps + 2, weight: weight > 0 ? plate(weight * 0.85, metric) : 0 };
}

/* The last sessions of a movement, newest first: its first logged set each day. */
const sessions = (records: HistoryLike[], name: string) => {
  const key = canonicalLiftKey(name);
  const days: Array<{ date: string; weight: number; reps: number }> = [];
  for (const record of records) {
    const set = (record.topSets || []).find(item => item.completed !== false && canonicalLiftKey(item.lift) === key && Number(item.weight) > 0);
    if (set) days.push({ date: record.date, weight: Number(set.weight), reps: Number(set.reps) || 0 });
  }
  return days.sort((a, b) => b.date.localeCompare(a.date));
};
const lastWeight = (records: HistoryLike[], name: string) => sessions(records, name)[0]?.weight || 0;

/* AN ACCESSORY MOVES TOO.
     first set reached the top of the range  → up one plate step, aim for the bottom
     missed the range two sessions running    → down one plate step
     otherwise                                → same weight, one more rep */
export function accessoryTarget(history: Array<{ weight: number; reps: number }>, metric: boolean, unit: string, sets = 3, goal: BuildGoal = 'hybrid'): { weight: number; reps: number; plan: string } {
  const [low, high] = repRange(goal);
  const range = `${sets} × ${low}–${high}`;
  const last = history[0];
  if (!last || !(last.weight > 0)) return { weight: 0, reps: low, plan: `${range} · pick a weight you could do ${high + 2} times` };
  const step = metric ? 2.5 : 5;
  if (last.reps >= high) {
    const weight = last.weight + step;
    return { weight, reps: low, plan: `${range} @ ${weight} ${unit} · up from ${last.weight}, you got ${last.reps}` };
  }
  const before = history[1];
  if (last.reps > 0 && last.reps < low && before && before.weight === last.weight && before.reps > 0 && before.reps < low) {
    const weight = Math.max(step, last.weight - step);
    return { weight, reps: low, plan: `${range} @ ${weight} ${unit} · down from ${last.weight}, to get back in range` };
  }
  const reps = Math.min(high, Math.max(low, last.reps + 1));
  return { weight: last.weight, reps, plan: `${range} @ ${last.weight} ${unit}${last.reps > 0 ? ` · ${last.reps} last time, get ${high} to move up` : ''}` };
}

/* `plateaus`: lifts the plan has found stuck (lib/plateau), each with the
   variation chosen to break it, if the library has one. */
export function buildFullWorkout(input: { topSets: TopLine[]; dayMuscles: string[]; library: LibraryLike[]; records: HistoryLike[]; metric: boolean; unit: string; plateaus?: Map<string, string | null>;
  /* how long the day's lifting is meant to take */ minutes?: number;
  /* the accessories this day had last time, so it is the same workout again */ saved?: string[];
  /* where they train and what they own (canUseAt) */ place?: string; gear?: string[];
  /* sets the accessory rep range */ goal?: BuildGoal;
  /* lift keys not at the gym they are at (lib/gyms) */ missing?: Set<string> }): WorkoutBlock[] {
  const { topSets, library, records, metric, unit } = input;
  const goal = input.goal || 'hybrid';
  const [low, high] = repRange(goal);
  const saved = new Set((input.saved || []).map(name => canonicalLiftKey(name)));
  const plateaus = input.plateaus || new Map<string, string | null>();
  const used = new Set(topSets.map(set => canonicalLiftKey(set.exercise)));

  /* TOP SETS AND THEIR BACK-OFFS. A stuck lift gets one more back-off set. */
  const tops: WorkoutBlock[] = topSets.map(set => {
    const stuck = plateaus.has(canonicalLiftKey(set.exercise));
    const back = backOff(set.weight, set.reps || 5, metric);
    const sets = stuck ? back.sets + 1 : back.sets;
    return { exercise: set.exercise, muscle: set.muscle, kind: 'top', weight: set.weight, reps: set.reps, sets, rest: restFor(set.muscle, 'top'),
      backOff: { sets, reps: back.reps, weight: back.weight },
      plan: `${back.weight ? `Then ${sets} × ${back.reps} @ ${back.weight} ${unit}` : `Then ${sets} × ${back.reps} a little lighter`}${stuck ? ' (plateau plan)' : ''}` };
  });

  /* TWO ACCESSORIES FOR EVERY MUSCLE: a compound for 3 sets, then an
     isolation for 2. A stuck lift's variation takes its muscle's compound
     place. What this day had before is picked again first. */
  const muscles = [...new Set([...input.dayMuscles, ...topSets.map(set => set.muscle)])].filter(muscle => muscle && muscle !== 'Cardio' && muscle !== 'Primary');
  const missing = input.missing || new Set<string>();
  const usable = (item: LibraryLike) => item.enabled && item.kind === 'Strength' && !/hyrox|crossfit/i.test(item.detail) && canUseAt(item.detail, input.place, input.gear) && !missing.has(canonicalLiftKey(item.name));
  const own = library.filter(usable);
  const shelf = SHELF.filter(item => usable(item) && !own.some(mine => canonicalLiftKey(mine.name) === canonicalLiftKey(item.name)));
  const noKit = input.place === 'Home' && !(input.gear || []).some(item => item === 'Dumbbells' || item === 'Kettlebell');
  const choose = (muscle: string, compound: boolean) => {
    const fits = (item: LibraryLike) => item.muscles[0] === muscle && !used.has(canonicalLiftKey(item.name));
    const kind = (name: string) => Number(isIsolation(name) !== compound);
    /* Their own movement of the right kind first; the shelf only fills a gap. */
    const mine = own.filter(fits), spare = shelf.filter(fits);
    const leads = mine.some(item => kind(item.name) || saved.has(canonicalLiftKey(item.name))) ? mine : [...mine, ...spare];
    return [...leads].sort((a, b) => Number(saved.has(canonicalLiftKey(b.name))) - Number(saved.has(canonicalLiftKey(a.name)))
      || kind(b.name) - kind(a.name)
      || Number(/accessory/i.test(b.detail)) - Number(/accessory/i.test(a.detail))
      || Number(lastWeight(records, b.name) > 0) - Number(lastWeight(records, a.name) > 0)
      || a.name.localeCompare(b.name))[0];
  };
  const accessory = (name: string, muscle: string, sets: number, bodyweight: boolean, label = ''): WorkoutBlock => {
    if (bodyweight) return { exercise: name, muscle, kind: 'accessory', weight: 0, reps: low, sets, rest: restFor(muscle, 'accessory'), plan: `${label}${sets} × ${low}–${high} · lower for 3 seconds` };
    const target = accessoryTarget(sessions(records, name), metric, unit, sets, goal);
    return { exercise: name, muscle, kind: 'accessory', weight: target.weight, reps: target.reps, sets, rest: restFor(muscle, 'accessory'), plan: `${label}${target.plan}` };
  };
  const firsts: WorkoutBlock[] = [], seconds: WorkoutBlock[] = [];
  for (const muscle of muscles) {
    const stuckTop = topSets.find(set => set.muscle === muscle && plateaus.get(canonicalLiftKey(set.exercise)));
    const variation = stuckTop ? plateaus.get(canonicalLiftKey(stuckTop.exercise)) : null;
    if (variation && !used.has(canonicalLiftKey(variation))) {
      used.add(canonicalLiftKey(variation));
      firsts.push(accessory(variation, muscle, 3, false, `Plateau breaker for ${stuckTop!.exercise} · `));
    } else {
      const first = choose(muscle, true);
      if (first) { used.add(canonicalLiftKey(first.name)); firsts.push(accessory(first.name, muscle, 3, /bodyweight/i.test(first.detail) || noKit)); }
    }
    const second = choose(muscle, false);
    if (second) { used.add(canonicalLiftKey(second.name)); seconds.push(accessory(second.name, muscle, 2, /bodyweight/i.test(second.detail) || noKit)); }
  }
  let accessories = [...firsts, ...seconds].slice(0, MAX_ACCESSORIES);

  /* IF IT DOES NOT FIT: one set off everything (3 → 2, 2 → 1, back-offs 2 →
     1) before anything is dropped; then the last accessories go, all of them
     if that is what the time allows. The top sets always stay. */
  const room = accessoryMinutes(topSets.length, input.minutes);
  const cost = (list: WorkoutBlock[]) => list.reduce((sum, block) => sum + (block.sets || 0) * setMinutes(block.muscle), 0);
  if (cost(accessories) > room) {
    accessories = accessories.map(block => ({ ...block, sets: Math.max(1, (block.sets || 1) - 1), plan: block.plan.replace(/^(.*?)(\d+) × /, (_, lead, n) => `${lead}${Math.max(1, Number(n) - 1)} × `) }));
    tops.forEach(block => { if (block.backOff && block.backOff.sets > 1) { block.backOff = { ...block.backOff, sets: block.backOff.sets - 1 }; block.sets = block.backOff.sets; block.plan = block.plan.replace(/Then (\d+) ×/, `Then ${block.backOff.sets} ×`); } });
    while (accessories.length && cost(accessories) > room) accessories.pop();
  }
  return [...tops, ...accessories];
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
