/* A RUN FILED AS THE DAY'S RUNNING DAY FINISHES THE DAY. Dec 7: a 4-mile run
   synced and was filed as "Long Run"; Today showed it as done and then
   suggested the Long Run again right under it. A run under a lifting day (or
   no day) still leaves the lift day open — liftafterrun.mjs covers that. */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { setup, goals, days } from './seed.mjs';
const BASE = process.env.RD_BASE || 'http://localhost:4191';
const b = await chromium.launch(existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? { executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' } : {});
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };
const n = new Date(); const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
const run = { id: 'r1', structure: 'steady', activity: 'Run', summary: 'Run · 4.01 mi · 33:30 · 8:21 /mi', prescription: { distance: 4.01, distanceUnit: 'miles', duration: 33.5 } };
const open = async title => {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const history = [...days.filter(d => d.date !== today), { id: 'today', date: today, title, muscles: [], hasCardio: true, cardioSessions: [run] }];
  await c.addInitScript(([s, g, d, z]) => { try { if (location.protocol === 'about:' || sessionStorage.getItem('x')) return; sessionStorage.setItem('x', '1'); } catch { return; } localStorage.setItem('forge-athlete-setup-v1:preview-user', JSON.stringify(s)); localStorage.setItem('forge-goals', JSON.stringify(g)); localStorage.setItem('forge-workout-history-v1', JSON.stringify(d)); localStorage.setItem('forge-checkin-snooze', z); localStorage.setItem('forge-today-mode', 'plan'); }, [setup, goals, history, today]);
  const p = await c.newPage(); await p.goto(`${BASE}/`); await p.waitForTimeout(2800);
  const text = await p.evaluate(() => document.querySelector('main')?.innerText.replace(/\n+/g, ' | ') || '');
  await c.close(); return text;
};
const asRunDay = await open('Tempo run');
check('filed as a running day: the day reads Complete', asRunDay.includes('Complete') && asRunDay.includes('Tempo run'), asRunDay.slice(0, 300));
check('the run is on the card', asRunDay.includes('4.01'), asRunDay.slice(0, 300));
check('and no day is offered again', !asRunDay.includes('What are you training today'), asRunDay.slice(0, 400));
const asOther = await open('Morning run');
check('a run not filed as a split day still leaves the lift day open', asOther.includes('Done today') && asOther.includes('What are you training today'), asOther.slice(0, 400));
await b.close(); if (fails) process.exit(1);
