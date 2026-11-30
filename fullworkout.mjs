/* BUILD MY WORKOUT, AND ADAM'S BENCH.

   The full workout wraps the top sets: back-offs under each, an accessory for
   every muscle the day trains, a weight when one is on file. And a goal a few
   pounds past the ceiling, with nothing heavy logged, says "test it", not
   "out of reach". */
import { buildFullWorkout, warmupRamp, todaysObjective } from './src/lib/fullWorkout.ts';
import { goalFeasibility } from './src/lib/goalFeasibility.ts';
import { goalProgress } from './src/lib/goalProgress.ts';

let fails = 0;
const check = (label, ok, detail = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : detail ? ` — ${detail}` : ''}`); if (!ok) fails += 1; };

console.log('\nBuild my workout');
const library = [
  { name: 'Bench', kind: 'Strength', muscles: ['Chest', 'Triceps'], detail: 'Barbell · Primary lift', enabled: true },
  { name: 'Barbell Row', kind: 'Strength', muscles: ['Back'], detail: 'Barbell · Primary lift', enabled: true },
  { name: 'Dumbbell Fly', kind: 'Strength', muscles: ['Chest'], detail: 'Dumbbell · Accessory', enabled: true },
  { name: 'Lat Pulldown', kind: 'Strength', muscles: ['Back'], detail: 'Cable · Accessory', enabled: true },
  { name: 'Triceps Pushdown', kind: 'Strength', muscles: ['Triceps'], detail: 'Cable · Accessory', enabled: true },
  { name: 'Wall Balls', kind: 'Strength', muscles: ['Triceps'], detail: 'HYROX · reps', enabled: true },
];
const records = [{ date: '2026-11-01', topSets: [{ lift: 'Lat Pulldown', weight: 140, reps: 10 }] }];
const full = buildFullWorkout({ topSets: [{ exercise: 'Bench', muscle: 'Chest', weight: 225, reps: 5 }, { exercise: 'Barbell Row', muscle: 'Back', weight: 185, reps: 6 }],
  dayMuscles: ['Chest', 'Back', 'Triceps'], library, records, metric: false, unit: 'lb' });
const tops = full.filter(b => b.kind === 'top'); const acc = full.filter(b => b.kind === 'accessory');
check('the top sets lead, in order', tops.map(b => b.exercise).join() === 'Bench,Barbell Row', tops.map(b => b.exercise).join());
check('each top set gets back-offs at 85%', tops[0].plan === 'Then 2 × 7 @ 190 lb', tops[0].plan);
check('every muscle of the day gets an accessory', ['Chest', 'Back', 'Triceps'].every(m => acc.some(b => b.muscle === m)), acc.map(b => b.muscle).join());
check('the muscle the top sets do not lead comes first', acc[0].muscle === 'Triceps', acc[0].muscle);
check('no HYROX movement is an accessory', !acc.some(b => b.exercise === 'Wall Balls'));
check('an accessory with history carries its weight, and says what moves it up', acc.find(b => b.exercise === 'Lat Pulldown')?.plan === '2 × 10–12 @ 140 lb · 10 last time, get 12 to move up', acc.find(b => b.exercise === 'Lat Pulldown')?.plan);

console.log('\nAccessories progress');
const { accessoryTarget } = await import('./src/lib/fullWorkout.ts');
const t = (weight, reps) => accessoryTarget({ weight, reps }, false, 'lb');
check('hit 12: the weight goes up one step, back to 10 reps', t(45, 12).weight === 50 && t(45, 12).reps === 10 && /up from 45/.test(t(45, 12).plan), JSON.stringify(t(45, 12)));
check('a heavier lift goes up about 5%', t(200, 13).weight === 210, String(t(200, 13).weight));
check('inside the range: same weight, one more rep', t(45, 10).weight === 45 && t(45, 10).reps === 11 && t(45, 11).reps === 12);
check('8 or 9 stays put and aims for the bottom of the range', t(45, 8).weight === 45 && t(45, 8).reps === 10);
check('well under the range: the weight comes down', t(50, 6).weight === 45 && /down from 50/.test(t(50, 6).plan), JSON.stringify(t(50, 6)));
check('it never drops to nothing', t(5, 3).weight === 5);
check('metric moves in 2.5s', accessoryTarget({ weight: 20, reps: 12 }, true, 'kg').weight === 22.5);
check('nothing logged yet: pick a weight', accessoryTarget(null, false, 'lb').weight === 0 && /pick a weight/.test(accessoryTarget(null, false, 'lb').plan));

console.log('\nTwo movements per muscle: three sets, then two');
const big = [
  { name: 'Shoulder Press', kind: 'Strength', muscles: ['Shoulders'], detail: 'Barbell · Primary lift', enabled: true },
  { name: 'Lateral Raise', kind: 'Strength', muscles: ['Shoulders'], detail: 'Dumbbell · Accessory', enabled: true },
  { name: 'Cable Face Pull', kind: 'Strength', muscles: ['Shoulders'], detail: 'Cable · Accessory', enabled: true },
  { name: 'Barbell Curl', kind: 'Strength', muscles: ['Biceps'], detail: 'Barbell · Accessory', enabled: true },
  { name: 'Hammer Curl', kind: 'Strength', muscles: ['Biceps'], detail: 'Dumbbell · Accessory', enabled: true },
  { name: 'Cable Curl', kind: 'Strength', muscles: ['Biceps'], detail: 'Cable · Accessory', enabled: true },
  { name: 'Triceps Pushdown', kind: 'Strength', muscles: ['Triceps'], detail: 'Cable · Accessory', enabled: true },
  { name: 'Skull Crusher', kind: 'Strength', muscles: ['Triceps'], detail: 'Dumbbell · Accessory', enabled: true },
  { name: 'Bench Dip', kind: 'Strength', muscles: ['Triceps'], detail: 'Bodyweight · Accessory', enabled: true },
];
const arms = (extra = {}) => buildFullWorkout({ topSets: [{ exercise: 'Shoulder Press', muscle: 'Shoulders', weight: 270, reps: 6 }], dayMuscles: ['Shoulders', 'Biceps', 'Triceps'], library: big, records: [], metric: false, unit: 'lb', minutes: 60, ...extra }).filter(b => b.kind === 'accessory');
const of = (list, muscle) => list.filter(b => b.muscle === muscle);
const hour = arms();
check('biceps and triceps each get two: 3 sets then 2', [of(hour, 'Biceps'), of(hour, 'Triceps')].every(pair => pair.length === 2 && pair[0].sets === 3 && pair[1].sets === 2 && /^3 × /.test(pair[0].plan) && /^2 × /.test(pair[1].plan)), hour.map(b => `${b.muscle}:${b.exercise}:${b.sets}`).join(', '));
check('shoulders has its top set (3 sets with back-offs), so one accessory of 2', of(hour, 'Shoulders').length === 1 && of(hour, 'Shoulders')[0].sets === 2);
check('it reads muscle by muscle', hour.map(b => b.muscle).join() === 'Biceps,Biceps,Triceps,Triceps,Shoulders', hour.map(b => b.muscle).join());
const short = arms({ minutes: 25 });
check('a short day keeps a first movement for each muscle and drops the seconds', short.length === 2 && of(short, 'Biceps').length === 1 && of(short, 'Triceps').length === 1 && short.every(b => b.sets === 3), short.map(b => `${b.muscle}:${b.sets}`).join());

console.log('\nThe same workout next time');
const first = arms().map(b => b.exercise);
check('with nothing saved or logged, the picks do not move between builds', arms().map(b => b.exercise).join() === first.join());
const mine = arms({ saved: ['Cable Curl', 'Bench Dip'] });
check('what this day had before is chosen again, first', of(mine, 'Biceps')[0].exercise === 'Cable Curl' && of(mine, 'Triceps')[0].exercise === 'Bench Dip', mine.map(b => b.exercise).join());
const logged = arms({ saved: first, records: [{ date: '2026-11-20', topSets: [{ lift: 'Cable Curl', weight: 50, reps: 12 }] }] });
check('logging a different movement once does not reshuffle the day', logged.map(b => b.exercise).join() === first.join(), logged.map(b => b.exercise).join());

console.log('\nOnly what they have to train with');
const { canUseAt } = await import('./src/lib/fullWorkout.ts');
check('a gym has everything', canUseAt('Cable · Accessory', 'Gym', []) && canUseAt('Barbell · Primary lift', undefined, []));
check('home with dumbbells: dumbbells and bodyweight, no cables or barbells', canUseAt('Dumbbell · Accessory', 'Home', ['Dumbbells']) && canUseAt('Bodyweight · Accessory', 'Home', []) && !canUseAt('Cable · Accessory', 'Home', ['Dumbbells']) && !canUseAt('Barbell · Accessory', 'Home', ['Dumbbells']) && !canUseAt('Dumbbell · Accessory', 'Home', []));
const home = arms({ place: 'Home', gear: ['Dumbbells'] });
check('a home day is built from what is there', home.length > 0 && home.every(b => /Dumbbell|Bodyweight/.test(big.find(item => item.name === b.exercise).detail)), home.map(b => b.exercise).join());
const { accessoryMinutes } = await import('./src/lib/fullWorkout.ts');
check('four top sets in an hour leave eight minutes', accessoryMinutes(4, 60) === 8 && accessoryMinutes(1, 45) === 32 && accessoryMinutes(2, undefined) === Infinity);

console.log("\nAdam's bench: close, nothing heavy logged");
const iso = days => { const d = new Date(); d.setDate(d.getDate() - days); return d.toISOString().slice(0, 10); };
const ahead = days => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); };
const sets = [[100, 225, 3], [70, 205, 8], [60, 205, 8], [40, 210, 7], [30, 205, 8], [5, 215, 3]];
const bench = sets.map(([ago, weight, reps], i) => ({ id: `b${i}`, date: iso(ago), title: 'x', muscles: [], topSets: [{ lift: 'Bench', weight, reps, completed: true }] }));
const goal = { id: 'g', type: 'Strength', title: 'Bench', exercise: 'Bench', target: '275', unit: 'lb', date: ahead(49) };
const [verdict] = goalFeasibility([goal], bench);
check('it is a question, not out of reach', verdict.verdict === 'needs-more', verdict.verdict);
check('and says to test a heavy single', /heavy single/.test(verdict.change || ''), verdict.change);
const pill = goalProgress(goal, bench, verdict, null, 'calculated');
check('with recent sets falling, calc max drives the pill: behind pace, with the reason', pill.label === 'Behind pace' && /lb\/week/.test(pill.trend || ''), `${pill.tone} ${pill.label} ${pill.trend}`);
const tested = [...bench, { id: 's', date: iso(3), title: 'x', muscles: [], topSets: [{ lift: 'Bench', weight: 240, reps: 1, completed: true }] }];
const [after] = goalFeasibility([goal], tested);
check('a recent heavy single settles it', after.verdict !== 'needs-more', after.verdict);
const far = { ...goal, target: '350' };
check('far past the ceiling is still out of reach', goalFeasibility([far], bench)[0].verdict === 'out-of-reach');

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log('\nall passed');
