/* HOW LONG I HAVE TODAY. Before a guided workout the athlete picks the time
   and the workout is rebuilt to fit: less time, fewer exercises; the top
   sets always stay. What starts is what the card said. */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { setup, goals, days } from './seed.mjs';
const BASE = process.env.GT_BASE || 'http://localhost:4191';
const b = await chromium.launch(existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? { executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' } : {});
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };
const n = new Date(); const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await c.addInitScript(([s, g, d, z]) => { try { if (location.protocol === 'about:' || sessionStorage.getItem('x')) return; sessionStorage.setItem('x', '1'); } catch { return; } localStorage.setItem('forge-athlete-setup-v1:preview-user', JSON.stringify(s)); localStorage.setItem('forge-goals', JSON.stringify(g)); localStorage.setItem('forge-workout-history-v1', JSON.stringify(d)); localStorage.setItem('forge-checkin-snooze', z); localStorage.setItem('forge-today-mode', 'coach'); }, [setup, goals, days, today]);
const p = await c.newPage(); await p.goto(`${BASE}/`); await p.waitForTimeout(2500);
const count = () => p.evaluate(() => Number((document.querySelector('.ct-card .ct-lead')?.textContent || '').match(/(\d+) exercise/)?.[1] || 0));
const chips = await p.evaluate(() => [...document.querySelectorAll('.ct-card .ct-times button')].map(x => x.textContent));
check('the guided card offers a time choice', chips.includes('30 min') && chips.includes('90 min'), JSON.stringify(chips));
const tap = async label => { await p.evaluate(l => [...document.querySelectorAll('.ct-card .ct-times button')].find(x => x.textContent === l)?.click(), label); await p.waitForTimeout(500); };
await tap('90 min'); const long = await count();
await tap('30 min'); const short = await count();
check('less time, fewer exercises', short > 0 && short < long, `30 min: ${short}, 90 min: ${long}`);
check('the picked time is the one marked', await p.evaluate(() => document.querySelector('.ct-card .ct-times .on')?.textContent) === '30 min');
await p.evaluate(() => [...document.querySelectorAll('.ct-card button')].find(x => x.textContent.trim() === 'Start guided workout')?.click()); await p.waitForTimeout(800);
const started = await p.evaluate(() => { try { return JSON.parse(sessionStorage.getItem('forge-guided-fromplan-v1') || 'null'); } catch { return null; } });
check('the workout that starts has that many exercises', started?.lifts?.length === short, `${started?.lifts?.length} vs ${short}`);
check('no gym line any more', !(await p.evaluate(() => /Add your gym|Missing something\?/.test(document.body.innerText))));
await b.close(); if (fails) process.exit(1);
