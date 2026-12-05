/* SKIPPED TWICE, SWAPPED. An accessory skipped in two workouts in a row is
   left out of Build my workout and the next pick for that muscle takes over.
   Doing it once resets the count. */
const store = {}; globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
const { noteSkipped, noteDone, skippedOut } = await import('./src/lib/accessorySkips.ts');
const { buildFullWorkout } = await import('./src/lib/fullWorkout.ts');
const { planWorkout } = await import('./src/lib/guided/fromPlan.ts');
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };

const library = [
  { name: 'Bench Press', kind: 'Strength', muscles: ['Chest'], detail: 'Barbell', enabled: true },
  { name: 'Cable Fly', kind: 'Strength', muscles: ['Chest'], detail: 'Cable', enabled: true },
  { name: 'Pec Deck', kind: 'Strength', muscles: ['Chest'], detail: 'Machine', enabled: true },
  { name: 'Incline Dumbbell Press', kind: 'Strength', muscles: ['Chest'], detail: 'Dumbbell', enabled: true },
];
const build = missing => buildFullWorkout({ topSets: [{ exercise: 'Bench Press', muscle: 'Chest', weight: 225, reps: 5 }], dayMuscles: ['Chest'], library, records: [], metric: false, unit: 'lb', missing }).filter(b => b.kind === 'accessory').map(b => b.exercise);
const first = build(new Set());
const target = first[0];
check('there is an accessory to skip', !!target, first.join(','));

let w1 = new Set(); noteSkipped(target, w1); noteSkipped(target, w1);
check('saying skip twice in one workout counts once', !skippedOut().has(target.toLowerCase().replace(/\s+/g, ' ')) && skippedOut().size === 0);
noteDone(target);
noteSkipped(target, new Set());
check('doing it in between resets the count', skippedOut().size === 0);
noteSkipped(target, new Set());
check('skipped in two workouts running, it is out', skippedOut().size === 1, JSON.stringify(store));
const after = build(skippedOut());
check('Build my workout swaps it for another', !after.includes(target) && after.length === first.length, `${first.join(',')} → ${after.join(',')}`);

const plan = planWorkout('Chest', [{ exercise: 'Cable Fly', muscle: 'Chest', weight: 0, reps: 10, sets: 3, accessory: true }], false);
check('the guided workout knows which steps are accessories', plan.steps.some(s => s.accessory === 'Cable Fly'), JSON.stringify(plan?.steps?.map(s => s.accessory)));
if (fails) process.exit(1);
