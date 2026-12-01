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
check('no HYROX movement is an accessory', !acc.some(b => b.exercise === 'Wall Balls'));
check('an accessory with history: at the top of the range last time, it goes up one step', acc.find(b => b.exercise === 'Lat Pulldown')?.plan === '3 × 8–10 @ 145 lb · up from 140, you got 10', acc.find(b => b.exercise === 'Lat Pulldown')?.plan);
check('rest by muscle: chest top set 3 min, back accessory 2:30', tops[0].rest === 180 && acc.find(b => b.muscle === 'Back')?.rest === 150);

console.log('\nPreston’s rules (Nov 30)');
const { accessoryTarget, repRange, isIsolation, restFor } = await import('./src/lib/fullWorkout.ts');
const t = (h, goal = 'hybrid') => accessoryTarget(h.map(([weight, reps]) => ({ weight, reps })), false, 'lb', 3, goal);
check('reps: strength 6–8, everyone else 8–10', repRange('strength').join() === '6,8' && ['muscle', 'weight', 'hybrid'].every(g => repRange(g).join() === '8,10'));
check('up one 5 lb step when the first set hits the top', t([[40, 10]]).weight === 45 && t([[200, 11]]).weight === 205 && t([[40, 10]]).reps === 8, JSON.stringify(t([[40, 10]])));
check('strength range moves up at 8', t([[100, 8]], 'strength').weight === 105);
check('inside the range: same weight, one more rep', t([[40, 8]]).weight === 40 && t([[40, 8]]).reps === 9);
check('one miss under the range: stays put', t([[40, 6], [40, 9]]).weight === 40);
check('two misses in a row: down one step', t([[40, 6], [40, 7]]).weight === 35 && /down from 40/.test(t([[40, 6], [40, 7]]).plan));
check('metric moves in 2.5s', accessoryTarget([{ weight: 20, reps: 10 }], true, 'kg').weight === 22.5);
check('nothing logged yet: pick a weight', t([]).weight === 0 && /pick a weight/.test(t([]).plan));
check('compound vs isolation from the name', !isIsolation('Incline Dumbbell Press') && isIsolation('Cable Fly') && isIsolation('Hammer Curl') && isIsolation('Lateral Raise') && !isIsolation('Barbell Row'));
check('rest: legs 4:30/3:00, chest & back 3:00/2:30, arms & shoulders 2:00/2:00', restFor('Quads', 'top') === 270 && restFor('Quads', 'accessory') === 180 && restFor('Back', 'top') === 180 && restFor('Chest', 'accessory') === 150 && restFor('Biceps', 'top') === 120 && restFor('Shoulders', 'accessory') === 120);
check('heavy day back-offs: 315 × 2 → 2 × 4 @ 270', buildFullWorkout({ topSets: [{ exercise: 'Squat', muscle: 'Quads', weight: 315, reps: 2 }], dayMuscles: [], library: [], records: [], metric: false, unit: 'lb' })[0].plan === 'Then 2 × 4 @ 270 lb');

const big = [
  { name: 'Shoulder Press', kind: 'Strength', muscles: ['Shoulders'], detail: 'Barbell · Primary lift', enabled: true },
  { name: 'Arnold Press', kind: 'Strength', muscles: ['Shoulders'], detail: 'Dumbbell · Accessory', enabled: true },
  { name: 'Lateral Raise', kind: 'Strength', muscles: ['Shoulders'], detail: 'Dumbbell · Accessory', enabled: true },
  { name: 'Chin Up', kind: 'Strength', muscles: ['Biceps'], detail: 'Bodyweight · Accessory', enabled: true },
  { name: 'Barbell Curl', kind: 'Strength', muscles: ['Biceps'], detail: 'Barbell · Accessory', enabled: true },
  { name: 'Hammer Curl', kind: 'Strength', muscles: ['Biceps'], detail: 'Dumbbell · Accessory', enabled: true },
  { name: 'Close Grip Bench', kind: 'Strength', muscles: ['Triceps'], detail: 'Barbell · Accessory', enabled: true },
  { name: 'Triceps Pushdown', kind: 'Strength', muscles: ['Triceps'], detail: 'Cable · Accessory', enabled: true },
  { name: 'Bench Dip', kind: 'Strength', muscles: ['Triceps'], detail: 'Bodyweight · Accessory', enabled: true },
];
const arms = (extra = {}) => buildFullWorkout({ topSets: [{ exercise: 'Shoulder Press', muscle: 'Shoulders', weight: 270, reps: 6 }], dayMuscles: ['Shoulders', 'Biceps', 'Triceps'], library: big, records: [], metric: false, unit: 'lb', ...extra }).filter(b => b.kind === 'accessory');
const day = arms();
const of = (list, m) => list.filter(b => b.muscle === m);
check('every muscle gets two, the top-set muscle too', ['Shoulders', 'Biceps', 'Triceps'].every(m => of(day, m).length === 2), day.map(b => `${b.muscle}:${b.exercise}:${b.sets}`).join(', '));
check('a compound for 3 sets, then an isolation for 2', ['Shoulders', 'Biceps', 'Triceps'].every(m => of(day, m)[0].sets === 3 && of(day, m)[1].sets === 2 && isIsolation(of(day, m)[1].exercise) && !isIsolation(of(day, m)[0].exercise)), day.map(b => `${b.exercise}:${b.sets}`).join(', '));
check('order: all the 3-set ones first, then the 2-set ones', day.map(b => b.sets).join() === '3,3,3,2,2,2', day.map(b => b.sets).join());

check('a library with one move per muscle still gets two: the shelf fills the gap', (() => { const thin = buildFullWorkout({ topSets: [{ exercise: 'Bench', muscle: 'Chest', weight: 225, reps: 5 }], dayMuscles: ['Chest'], library: [{ name: 'Incline Dumbbell Press', kind: 'Strength', muscles: ['Chest'], detail: 'Dumbbell · Accessory', enabled: true }], records: [], metric: false, unit: 'lb' }).filter(b => b.kind === 'accessory'); return thin.length === 2 && thin[0].exercise === 'Incline Dumbbell Press' && isIsolation(thin[1].exercise); })());

console.log('\nWhen the day does not fit');
const short = buildFullWorkout({ topSets: [{ exercise: 'Shoulder Press', muscle: 'Shoulders', weight: 270, reps: 6 }], dayMuscles: ['Shoulders', 'Biceps', 'Triceps'], library: big, records: [], metric: false, unit: 'lb', minutes: 40 });
const shortAcc = short.filter(b => b.kind === 'accessory');
check('one set comes off everything first: 3 → 2, 2 → 1, back-offs 2 → 1', short[0].backOff.sets === 1 && /^Then 1 ×/.test(short[0].plan) && shortAcc[0].sets === 2 && /^2 × /.test(shortAcc[0].plan), `${short[0].plan} | ${shortAcc.map(b => `${b.exercise}:${b.sets}:${b.plan}`).join(', ')}`);
check('and every muscle still has its compound', ['Shoulders', 'Biceps', 'Triceps'].every(m => shortAcc.some(b => b.muscle === m && b.sets === 2)), shortAcc.map(b => `${b.muscle}:${b.sets}`).join(', '));
check('an hour fits the whole thing', arms({ minutes: 75 }).length === 6 && arms({ minutes: 75 })[0].sets === 3);

console.log('\nNot at this gym');
const gymsLib = await import('./src/lib/gyms.ts');
let g = gymsLib.addGym({ gyms: [], current: null, notAt: {} }, "Gold's");
g = gymsLib.markNotHere(g, 'Barbell Curl');
const away = arms({ missing: gymsLib.missingHere(g) });
check('an exercise marked "Not here" is left out at that gym, and another takes its place', !away.some(b => b.exercise === 'Barbell Curl') && of(away, 'Biceps').length === 2, away.map(b => b.exercise).join());
g = gymsLib.addGym(g, 'Home Depot Gym');
check('at another gym it is back', gymsLib.missingHere(g).size === 0 && gymsLib.missingHere(gymsLib.atGym(g, "Gold's")).has('barbell curl') === gymsLib.missingHere(gymsLib.atGym(g, "Gold's")).size > 0);
check('with no gym picked, nothing is left out', gymsLib.missingHere(gymsLib.atGym(g, null)).size === 0);
check('adding a gym twice picks it, does not duplicate', gymsLib.addGym(g, "gold's").gyms.length === 2 && gymsLib.addGym(g, "gold's").current === "Gold's");

console.log('\nThe same workout next time');
const first = arms().map(b => b.exercise);
check('with nothing saved or logged, the picks do not move between builds', arms().map(b => b.exercise).join() === first.join());
const mine = arms({ saved: ['Chin Up'] });
check('what this day had before is chosen again', of(mine, 'Biceps').some(b => b.exercise === 'Chin Up'), mine.map(b => b.exercise).join());

console.log('\nOnly what they have to train with');
const { canUseAt } = await import('./src/lib/fullWorkout.ts');
check('home with dumbbells: dumbbells and bodyweight, no cables or barbells', canUseAt('Dumbbell · Accessory', 'Home', ['Dumbbells']) && canUseAt('Bodyweight · Accessory', 'Home', []) && !canUseAt('Cable · Accessory', 'Home', ['Dumbbells']) && !canUseAt('Barbell · Accessory', 'Home', ['Dumbbells']));
const bare = arms({ place: 'Home', gear: [] });
check('nothing at home: bodyweight versions, lowered for 3 seconds', bare.length === 6 && bare.every(b => /lower for 3 seconds/.test(b.plan)) && !bare.some(b => /Barbell Curl|Hammer Curl|Pushdown|Close Grip/.test(b.exercise)), bare.map(b => `${b.exercise}:${b.plan}`).join(', '));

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
