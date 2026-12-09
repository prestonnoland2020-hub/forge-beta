/* THE WALKTHROUGH. Shown once on Today, seven steps, each with Skip and
   Next; the lit part is on screen; Skip and Got it both end it for good;
   Profile → Settings → Replay the tour brings it back. */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { setup, goals, days } from './seed.mjs';
const BASE = process.env.TOUR_BASE || 'http://localhost:4191';
const SHOTS = process.env.TOUR_SHOTS;
const b = await chromium.launch(existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? { executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' } : {});
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };
const n = new Date(); const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: SHOTS ? 3 : 1 });
await c.addInitScript(([s, g, d, z]) => { try { if (location.protocol === 'about:' || sessionStorage.getItem('x')) return; sessionStorage.setItem('x', '1'); } catch { return; } localStorage.setItem('forge-athlete-setup-v1:preview-user', JSON.stringify(s)); localStorage.setItem('forge-goals', JSON.stringify(g)); localStorage.setItem('forge-workout-history-v1', JSON.stringify(d)); localStorage.setItem('forge-checkin-snooze', z); localStorage.setItem('forge-tour-test', '1'); localStorage.setItem('forge-split-guide-v1', 'later'); }, [setup, goals, days, today]);
const p = await c.newPage(); const errors = []; p.on('pageerror', e => errors.push(String(e)));
await p.goto(`${BASE}/`); await p.waitForTimeout(3200);
const state = () => p.evaluate(() => { const card = document.querySelector('.tour-card'); const ring = document.querySelector('.tour-ring'); const r = ring?.getBoundingClientRect(); const cr = card?.getBoundingClientRect();
  return card ? { title: card.querySelector('h2')?.textContent, count: card.querySelector('.tour-count')?.textContent, skip: Boolean(card.querySelector('.tour-skip')), lit: r ? { top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width) } : null, card: { top: Math.round(cr.top), bottom: Math.round(cr.bottom) }, overlap: r && cr ? !(cr.bottom <= r.top || cr.top >= r.bottom) : false } : null; });
const seen = [];
for (let k = 0; k < 7; k++) {
  const s = await state(); if (!s) break; seen.push(s);
  if (SHOTS) await p.screenshot({ path: `/tmp/tour-${k + 1}.png` });
  await p.evaluate(() => document.querySelector('.tour-next')?.click()); await p.waitForTimeout(700);
}
check('the tour opens on Today', seen.length > 0, JSON.stringify(seen[0]));
check('seven steps', seen.length === 7, seen.map(s => s.title).join(' | '));
check('every step but the last has Skip', seen.slice(0, 6).every(s => s.skip) && !seen[6]?.skip);
const lit = seen.filter(s => s.lit);
check('the steps that point at something light it up on screen', lit.length >= 5 && lit.every(s => s.lit.top >= 0 && s.lit.bottom <= 844 && s.lit.w > 20), JSON.stringify(seen.map(s => [s.title, s.lit])));
const goalStep = seen.find(s => s.title === 'Goals');
check('the Goals step lights the Goals tab at the bottom', goalStep?.lit && goalStep.lit.top > 700 && goalStep.lit.w < 120, JSON.stringify(goalStep));
check('the card never covers the lit part', seen.every(s => !s.overlap), JSON.stringify(seen.map(s => [s.title, s.lit, s.card])));
check('every card is on screen', seen.every(s => s.card.top >= 0 && s.card.bottom <= 844), JSON.stringify(seen.map(s => s.card)));
check('the audio step lists what to say', seen.some(s => s.title === 'The audio workout'));
check('after Got it it is gone', !(await state()));
await p.reload(); await p.waitForTimeout(2500);
check('and it does not come back on the next open', !(await state()));
check('Today is back to how it was', await p.evaluate(() => Boolean(document.querySelector('.ct-switch'))));
await p.evaluate(() => { location.hash = '#/profile?view=settings'; }); await p.waitForTimeout(1500);
await p.evaluate(() => [...document.querySelectorAll('button')].find(x => /Replay the tour/.test(x.textContent))?.click()); await p.waitForTimeout(3000);
let s = await state(); check('Replay the tour brings it back on Today', s?.count === '1 of 7', JSON.stringify(s));
await p.evaluate(() => document.querySelector('.tour-skip')?.click()); await p.waitForTimeout(500);
check('Skip ends it', !(await state()));
await p.reload(); await p.waitForTimeout(2500);
check('skipped stays skipped', !(await state()));
check('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
await b.close(); if (fails) process.exit(1);
