/* BUILD MY WORKOUT FITS THE PHONE: no card wider than the screen, weights visible. */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { onboard } from './onboardflow.mjs';
const BASE = 'http://localhost:4191';
const b = await chromium.launch(existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? { executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' } : {});
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'en-US' });
const p = await c.newPage(); let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };
await onboard(p, { base: BASE, name: 'Dana', focus: 'Get stronger', days: '4', lift: 'Bench', target: '275', current: '225', numbers: { Bench: 205 } });
await p.evaluate(() => { const n = new Date(); localStorage.setItem('forge-checkin-snooze', `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`); });
await p.reload(); await p.waitForTimeout(2500);
await p.evaluate(() => [...document.querySelectorAll('button')].find(x => x.innerText.trim() === 'Build my workout')?.click()); await p.waitForTimeout(900);
// Worst case: very long names and a long cardio line.
await p.evaluate(() => { document.querySelectorAll('.tp-g-line span').forEach(s => s.textContent = 'Smith Machine Incline Bench Press With Pause'); const last = document.querySelector('.tp-groups'); const g = document.createElement('section'); g.className = 'tp-group'; g.innerHTML = '<p class="tp-group-head">Cardio</p><div class="tp-g-row cardio"><div class="tp-g-line"><span>Tempo intervals</span><b class="soft">6 × 800 m @ 2:16/rep · 2:00 jog between · 10 min warm up</b></div></div>'; last.appendChild(g); });
await p.waitForTimeout(300);
const r = await p.evaluate(() => { const vw = innerWidth; const cards = [...document.querySelectorAll('.tp-group')].map(g => Math.round(g.getBoundingClientRect().right)); const weights = [...document.querySelectorAll('.tp-group.top .tp-g-line b')].map(x => Math.round(x.getBoundingClientRect().right)); return { vw, cards, weights, doc: document.documentElement.scrollWidth }; });
check('every card fits inside the screen', r.cards.every(x => x <= r.vw), JSON.stringify(r));
check('top-set weights are on screen', r.weights.length > 0 && r.weights.every(x => x <= r.vw), JSON.stringify(r));
check('page does not scroll sideways', r.doc <= r.vw, JSON.stringify(r));
await p.evaluate(() => document.querySelector('.tp-groups').scrollIntoView()); await p.waitForTimeout(300); await p.screenshot({ path: '/tmp/buildfit.png' });
await b.close(); if (fails) process.exit(1);
