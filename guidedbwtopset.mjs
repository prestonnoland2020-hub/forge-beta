/* Guided: a finished bodyweight workout saves ONE best set per move (weight 0),
   kept apart from strength top sets so no max, goal, plan or coach number sees it.
   Run: npx vite-node guidedbwtopset.mjs */
import { readFileSync } from 'node:fs';
const { bestBodyweightSets, splitBodyweight, mergeBodyweight, bodyweightRows } = await import('./src/lib/guided/bodyweightSets.ts');
const { topSetMax, calculateEstimatedOneRepMax } = await import('./src/lib/strength.ts');
let fails = 0;
const check = (label, ok, detail = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — ${detail}`}`); if (!ok) fails += 1; };
const set = (name, reps, weight = null, feel = 'right', moveId = name.toLowerCase()) => ({ name, muscles: ['Legs'], weight, reps, feel, moveId });

/* save on Done */
const done = [set('Bodyweight squat', 12), set('Bodyweight squat', 14), set('Bodyweight squat', 13), set('Push-up', 10), set('Goblet squat', 10, 20), set('Jumping jacks', 30, null, 'right', 'jj:warmup'), set('Lunge', 8, null, null)];
const best = bestBodyweightSets(done);
const j = JSON.stringify(best);
check('one set per bodyweight move', best.length === 2, j);
check('best set is the most reps', best.find(b => b.lift === 'Bodyweight squat')?.reps === 14, j);
check('loaded moves, warm-ups and skipped sets are left out', !best.some(b => /Goblet|Jumping|Lunge/.test(b.lift)), j);

/* the save sends weight 0, the save filter still drops stray weight-0 strength rows */
const service = readFileSync('src/features/training/workoutHistoryService.ts', 'utf8');
check('save sends bodyweight sets as weight 0', /bodyweightSets\|\|\[\]\)[^]*weight:0,reps:set\.reps/.test(service));
check('strength rows still need weight > 0', /set\.weight>0&&set\.reps>0/.test(service));
check('Done passes them to the log', /bestBodyweightSets\(main\)/.test(readFileSync('src/pages/GuidedPage.tsx', 'utf8')));

/* loading splits weight-0 rows out of the strength list */
const rows = [{ lift: 'Back squat', muscle: 'Legs', weight: 225, reps: 5 }, { lift: 'Push-up', muscle: 'Chest', weight: 0, reps: 14 }];
const { strength, bodyweight } = splitBodyweight(rows);
check('weight-0 rows leave the strength list', strength.length === 1 && strength[0].lift === 'Back squat' && bodyweight.length === 1 && bodyweight[0].reps === 14);

/* strength maths never sees them: no 0-lb max, no NaN */
check('a weight-0 set has no calculated max', calculateEstimatedOneRepMax(0, 14) === null && topSetMax({ weight: 0, reps: 14 }) === 0);
const maxes = strength.map(s => topSetMax(s));
check('strength maths over the split list is clean', maxes.every(Number.isFinite) && Math.max(...maxes) > 0 && !strength.some(s => s.weight === 0));

/* merging a day keeps the best reps per move */
const merged = mergeBodyweight([{ lift: 'Push-up', muscle: 'Chest', reps: 10 }], [{ lift: 'Push-up', muscle: 'Chest', reps: 14 }, { lift: 'Lunge', muscle: 'Legs', reps: 8 }]);
check('merge keeps the best per move', merged.length === 2 && merged.find(m => m.lift === 'Push-up').reps === 14);
check('merge of nothing is nothing', mergeBodyweight(undefined, undefined) === undefined);

/* display */
const notes = 'Forge Guided · Full body. Bodyweight squat 12, 14, 13 · Plank 30s, 40s';
const rowsShown = bodyweightRows({ notes, bodyweightSets: [{ lift: 'Bodyweight squat', muscle: 'Legs', reps: 14 }, { lift: 'Plank', muscle: 'Core', reps: 40 }] });
check('shown as "Bodyweight × 14"', rowsShown[0]?.detail === 'Bodyweight × 14', JSON.stringify(rowsShown));
check('timed move shows seconds', rowsShown[1]?.detail === 'Bodyweight × 40s', JSON.stringify(rowsShown));
check('older days still read their notes', bodyweightRows({ notes }).length === 2 && bodyweightRows(undefined).length === 0);
check('never "0 lb"', !rowsShown.some(r => /lb|kg/.test(r.detail)));

/* the Logbook and Today use it */
check('Logbook and Today read bodyweightRows', /bodyweightRows\(selected\)/.test(readFileSync('src/pages/HistoryPage.tsx', 'utf8')) && /bodyweightRows\(completedToday\)/.test(readFileSync('src/pages/HomePage.tsx', 'utf8')));
check('editing a day keeps its bodyweight sets', /mergeBodyweight\(stored\.bodyweightSets,draft\.bodyweightSets\)/.test(readFileSync('src/features/training/WorkoutHistoryProvider.tsx', 'utf8')));
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
