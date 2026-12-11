/* THE WALKTHROUGH (second version) AND THE PAGE TIPS.
   Tour: opens once on Today; every card says where you are; no blur; Today
   is not switched or rearranged; Skip on every step but the last; the lit
   part is on screen and the card never covers it; Replay works.
   Tips: each main page shows one tip with an arrow the first time, never
   covering what it points at, and never again after Got it. */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { setup, goals, days } from './seed.mjs';
const BASE = process.env.TOUR_BASE || 'http://localhost:4191';
const SHOTS = process.env.TOUR_SHOTS;
const b = await chromium.launch(existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? { executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' } : {});
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };
const n = new Date(); const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;

async function run(mode) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: SHOTS ? 3 : 1 });
  await c.addInitScript(([s, g, d, z, m]) => { try { if (location.protocol === 'about:' || sessionStorage.getItem('x')) return; sessionStorage.setItem('x', '1'); } catch { return; } localStorage.setItem('forge-athlete-setup-v1:preview-user', JSON.stringify(s)); localStorage.setItem('forge-goals', JSON.stringify(g)); localStorage.setItem('forge-workout-history-v1', JSON.stringify(d)); localStorage.setItem('forge-checkin-snooze', z); localStorage.setItem('forge-tour-test', '1'); localStorage.setItem('forge-split-guide-v1', 'later'); localStorage.setItem('forge-today-mode', m); }, [setup, goals, days, today, mode]);
  const p = await c.newPage(); const errors = []; p.on('pageerror', e => errors.push(String(e)));
  await p.goto(`${BASE}/`); await p.waitForTimeout(3200);
  return { c, p, errors };
}
const state = p => p.evaluate(() => { const card = document.querySelector('.tour-card'); if (!card) return null; const ring = document.querySelector('.tour-ring'); const r = ring?.getBoundingClientRect(); const cr = card.getBoundingClientRect(); const dim = document.querySelector('.tour-dim');
  return { where: card.querySelector('.tour-where')?.textContent, title: card.querySelector('h2')?.textContent, count: card.querySelector('.tour-count')?.textContent, skip: Boolean(card.querySelector('.tour-skip')), arrow: card.className.match(/arrow-(up|down)/)?.[1] || null,
    lit: r ? { top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width) } : null, card: { top: Math.round(cr.top), bottom: Math.round(cr.bottom) }, overlap: r ? !(cr.bottom <= r.top || cr.top >= r.bottom) : false,
    blur: dim ? getComputedStyle(dim).backdropFilter : 'none', mode: document.querySelector('.ct-switch [aria-pressed="true"], .ct-switch .on, .ct-switch [aria-checked="true"]')?.textContent || '' }; });

for (const mode of ['plan', 'coach']) {
  console.log(`\nToday on ${mode === 'plan' ? 'My plan' : 'Coach me'}`);
  const { c, p, errors } = await run(mode);
  const modeBefore = await p.evaluate(() => localStorage.getItem('forge-today-mode'));
  const seen = [];
  for (let k = 0; k < 9; k++) { const s = await state(p); if (!s) break; seen.push(s); if (SHOTS && mode === 'plan') await p.screenshot({ path: `/tmp/tour-${k + 1}.png` }); await p.evaluate(() => document.querySelector('.tour-next')?.click()); await p.waitForTimeout(800); }
  check('the tour opens on Today', seen.length > 0);
  check('it starts by saying this is Today', /Today/.test(seen[0]?.title || ''), JSON.stringify(seen[0]));
  check('every card says where you are', seen.every(s => s.where), JSON.stringify(seen.map(s => s.where)));
  check('no blur over the page', seen.every(s => s.blur === 'none' || !s.blur), JSON.stringify(seen.map(s => s.blur)));
  check('Skip on every step but the last', seen.slice(0, -1).every(s => s.skip) && !seen.at(-1)?.skip);
  check('every pointing card has an arrow', seen.filter(s => s.lit).every(s => s.arrow), JSON.stringify(seen.map(s => [s.title, s.arrow])));
  check('the lit part is on screen', seen.filter(s => s.lit).every(s => s.lit.top >= 0 && s.lit.bottom <= 844), JSON.stringify(seen.map(s => [s.title, s.lit])));
  check('the card never covers the lit part', seen.every(s => !s.overlap), JSON.stringify(seen.map(s => [s.title, s.lit, s.card])));
  check('every card is on screen', seen.every(s => s.card.top >= 0 && s.card.bottom <= 844), JSON.stringify(seen.map(s => s.card)));
  check('the audio workout is explained', seen.some(s => s.title === 'The audio workout'));
  check('Today was not switched', await p.evaluate(() => localStorage.getItem('forge-today-mode')) === modeBefore);
  check('after Got it it is gone', !(await state(p)));
  await p.reload(); await p.waitForTimeout(2500);
  check('and it does not come back', !(await state(p)));
  check('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
  if (mode === 'plan') {
    console.log('\nPage tips');
    const tip = () => p.evaluate(() => { const t = document.querySelector('.page-tip'); const ring = document.querySelector('.page-tip-ring'); if (!t) return null; const r = ring.getBoundingClientRect(), cr = t.getBoundingClientRect(); return { title: t.querySelector('strong')?.textContent, arrow: t.className.match(/arrow-(up|down)/)?.[1], ring: [Math.round(r.top), Math.round(r.bottom)], card: [Math.round(cr.top), Math.round(cr.bottom)], overlap: !(cr.bottom <= r.top || cr.top >= r.bottom) }; });
    let k = 0;
    for (const path of ['/goals', '/partners', '/history', '/insights', '/profile', '/coach', '/plan', '/workout']) {
      await p.evaluate(x => { location.hash = `#${x}`; }, path); await p.waitForTimeout(2600);
      const t = await tip();
      check(`${path} shows its tip with an arrow`, t && t.arrow, JSON.stringify(t));
      check(`${path}: the tip does not cover what it points at, and is on screen`, t && !t.overlap && t.card[0] >= 0 && t.card[1] <= 844, JSON.stringify(t));
      if (SHOTS) await p.screenshot({ path: `/tmp/tip-${++k}.png` });
      await p.evaluate(() => document.querySelector('.page-tip button')?.click()); await p.waitForTimeout(300);
    }
    await p.evaluate(() => { location.hash = '#/goals'; }); await p.waitForTimeout(2600);
    check('a page tip shows once', !(await tip()));
    await p.evaluate(() => { location.hash = '#/profile?view=settings'; }); await p.waitForTimeout(1500);
    await p.evaluate(() => [...document.querySelectorAll('button')].find(x => /Replay the tour/.test(x.textContent))?.click()); await p.waitForTimeout(3200);
    const again = await state(p);
    check('Replay the tour brings it back on Today', /Today/.test(again?.title || ''), JSON.stringify(again));
    await p.evaluate(() => document.querySelector('.tour-skip')?.click()); await p.waitForTimeout(500);
    check('Skip ends it', !(await state(p)));
  }
  await c.close();
}
await b.close(); if (fails) process.exit(1);
