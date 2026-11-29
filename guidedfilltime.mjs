/* Guided: the workout fills the minutes she picked. A new lifter's 60 min
   came out at about 43 (every move at its three-set cap, nothing added);
   now the coach adds moves. Run: npx vite-node guidedfilltime.mjs */
const { buildWorkout, estimateMinutes, FOCUSES } = await import('./src/lib/guided/builder.ts');

let fails = 0;
const check = (label, ok, detail = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : detail ? ` — ${detail}` : ''}`); if (!ok) fails += 1; };

for (const place of ['Gym', 'Home']) for (const level of ['New to this', 'A little', 'Comfortable']) for (const minutes of [45, 60]) {
  const got = [];
  for (const focus of FOCUSES.filter(f => f !== 'Stretch it out')) for (let seed = 1; seed < 20; seed++) {
    const w = buildWorkout({ styles: ['Strength'], vibe: [], place, gear: [], level }, minutes, focus, { seed });
    const ids = w.steps.map(s => s.move.id);
    if (new Set(ids).size !== ids.length) check(`no repeated move (${place} ${focus})`, false, ids.join(','));
    if (w.steps.at(-1)?.part !== 'cooldown') check(`cooldown stays last (${place} ${focus})`, false, w.steps.at(-1)?.part);
    got.push(estimateMinutes(w));
  }
  got.sort((a, b) => a - b);
  const median = got[got.length >> 1];
  check(`${place} · ${level} · ${minutes} min → median ${median} min (at least 85%)`, median >= minutes * 0.85);
  check(`${place} · ${level} · ${minutes} min → never over 110% (max ${got.at(-1)})`, got.at(-1) <= minutes * 1.1);
}
/* Short workouts did not change. */
const short = buildWorkout({ styles: ['Strength'], vibe: [], place: 'Gym', gear: [], level: 'New to this' }, 20, 'Full body', { seed: 3 });
check('20 min stays about 20', estimateMinutes(short) <= 22, String(estimateMinutes(short)));

console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
