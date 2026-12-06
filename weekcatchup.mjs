/* THE WEEK ADDS UP. Preston ran more than Today asked most days and still
   finished ~11 of the plan's 18 miles, because the long run sat on a split
   day that never came round. An easy day now takes its share of what is
   left, so following Today lands on the week. */
const { catchUpMiles } = await import('./src/lib/weekCatchUp.ts');
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };

check('a week on pace keeps the plan\'s number', catchUpMiles({ allotted: 3, weekMiles: 18, runSoFar: 9, runDaysLeft: 3, longRunMiles: 6 }) === 3);
check('ahead of the week, it never shrinks below the plan', catchUpMiles({ allotted: 3, weekMiles: 18, runSoFar: 16, runDaysLeft: 2, longRunMiles: 6 }) === 3);
const behind = catchUpMiles({ allotted: 1.9, weekMiles: 19, runSoFar: 7, runDaysLeft: 3, longRunMiles: 6.25 });
check('behind, today\'s easy run grows toward the share left', behind > 1.9, String(behind));
check('but never more than half again the day\'s miles', behind <= 2.9, String(behind));
check('and never past the long run', catchUpMiles({ allotted: 5, weekMiles: 30, runSoFar: 0, runDaysLeft: 2, longRunMiles: 6 }) === 6);
check('no plan numbers, no change', catchUpMiles({ allotted: 2, weekMiles: 0, runSoFar: 0, runDaysLeft: 2 }) === 2);
check('no run days left counts as on plan', catchUpMiles({ allotted: 2, weekMiles: 18, runSoFar: 0, runDaysLeft: 0 }) === 2);
if (fails) process.exit(1);
