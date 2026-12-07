/* THE CHART SHOWS THE CLIMB. A bench going 360 → 414 over three months
   drew as a flat line, because one 60 lb × 50 burnout set (an "80 lb max")
   pulled the axis down to 0. Past 15 reps a set is not a strength point. */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { setup, goals } from './seed.mjs';
const BASE = process.env.CS_BASE || 'http://localhost:4191';
const b = await chromium.launch(existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? { executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' } : {});
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };
const local = n => { const d = new Date(Date.now() - n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const sets = [[80, 290, 8], [70, 295, 8], [60, 300, 8], [57, 60, 50], [50, 305, 8], [40, 310, 8], [30, 315, 8], [20, 320, 9], [10, 330, 9], [1, 330, 10]];
const days = sets.map(([ago, weight, reps], i) => ({ id: `b${i}`, date: local(ago), title: 'Chest', muscles: ['Chest'], hasCardio: false, topSets: [{ muscle: 'Chest', lift: 'Bench', weight, reps, completed: true }] }));
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, reducedMotion: 'reduce' });
await c.addInitScript(([s, d, z, g]) => { try { if (location.protocol === 'about:' || sessionStorage.getItem('x')) return; sessionStorage.setItem('x', '1'); } catch { return; } localStorage.setItem('forge-athlete-setup-v1:preview-user', JSON.stringify(s)); localStorage.setItem('forge-goals', JSON.stringify(g)); localStorage.setItem('forge-workout-history-v1', JSON.stringify(d)); localStorage.setItem('forge-checkin-snooze', z); }, [setup, days, local(0), goals]);
const p = await c.newPage(); await p.goto(`${BASE}/`); await p.waitForTimeout(1500); await p.evaluate(() => { location.hash = '#/insights'; }); await p.waitForTimeout(2500);
await p.evaluate(() => { const sel = [...document.querySelectorAll('select')].find(x => [...x.options].some(o => o.text === 'Bench')); if (sel) { sel.value = [...sel.options].find(o => o.text === 'Bench').value; sel.dispatchEvent(new Event('change', { bubbles: true })); } });
await p.evaluate(() => [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Est. 1RM')?.click()); await p.waitForTimeout(800);
if (process.env.SHOW) console.log((await p.evaluate(() => location.hash + ' :: ' + document.querySelector('main')?.innerText.replace(/\n+/g,' | ').slice(0, 500))));
const ticks = await p.evaluate(() => { const svg = [...document.querySelectorAll('svg')].find(x => x.querySelector('.chart-axis')); return svg ? [...svg.querySelectorAll('.chart-axis')].map(t => Number(t.textContent)).filter(n => !Number.isNaN(n)) : []; });
const dots = await p.evaluate(() => { const svg = [...document.querySelectorAll('svg')].find(x => x.querySelector('.chart-axis')); return svg ? svg.querySelectorAll('circle').length : 0; });
check('the lift chart drew', ticks.length > 1, JSON.stringify(ticks));
check('the axis does not start at 0', Math.min(...ticks) >= 250, JSON.stringify(ticks));
check('so the climb fills the chart', (Math.max(...ticks) - Math.min(...ticks)) <= 200, JSON.stringify(ticks));
check('the burnout set is not a point on it', dots > 0 && dots <= 10, `${dots} dots`);

/* SAME WEIGHT, MORE REPS IS PROGRESS: 225×5 → 225×6 said "Same". */
await p.evaluate(() => [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Top set')?.click()); await p.waitForTimeout(600);
const rows = await p.evaluate(() => [...document.querySelectorAll('.ic-session')].map(r => r.innerText.replace(/\n+/g, ' ')));
const row = text => rows.find(r => r.includes(text)) || '';
check('more reps at the same weight shows the reps', /\+1 rep\b/.test(row('330 lb ×10')), JSON.stringify(rows));
check('a heavier set shows the pounds', rows.some(r => /\+5 lb/.test(r)), JSON.stringify(rows));
check('Same only when weight and reps both match', !rows.some(r => /Same/.test(r)), JSON.stringify(rows));
await b.close(); if (fails) process.exit(1);
