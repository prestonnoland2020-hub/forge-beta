/* 100% MEANS REACHED. A 498 lb squat against a 500 lb goal is 99.6%: it read
   "100%" with a full bar beside "On track". Short of the goal: 99% at most,
   bar visibly short. A reached goal still reads 100%. */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { setup } from './seed.mjs';
const BASE = process.env.GOAL99_BASE || 'http://localhost:4191';
const b = await chromium.launch(existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? { executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' } : {});
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };
const local = n => { const d = new Date(Date.now() - n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const goals = [
  { type: 'Strength', title: '500 lb Squat', exercise: 'Squat', metric: 'Real 1RM', target: '500', current: '450', unit: 'lb', date: local(-28), connection: '' },
  { type: 'Strength', title: '300 lb Bench', exercise: 'Bench Press', metric: 'Real 1RM', target: '300', current: '250', unit: 'lb', date: local(-28), connection: '' },
];
const days = [{ id: 'd1', date: local(2), title: 'Legs', muscles: ['Legs', 'Chest'], hasCardio: false, topSets: [
  { muscle: 'Legs', lift: 'Squat', weight: 498, reps: 1, completed: true },
  { muscle: 'Chest', lift: 'Bench Press', weight: 300, reps: 3, completed: true },
] }];
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, reducedMotion: 'reduce' });
await c.addInitScript(([s, g, d, z]) => { try { if (location.protocol === 'about:' || sessionStorage.getItem('x')) return; sessionStorage.setItem('x', '1'); } catch { return; } localStorage.setItem('forge-athlete-setup-v1:preview-user', JSON.stringify(s)); localStorage.setItem('forge-goals', JSON.stringify(g)); localStorage.setItem('forge-workout-history-v1', JSON.stringify(d)); localStorage.setItem('forge-checkin-snooze', z); }, [setup, goals, days, local(0)]);
const p = await c.newPage(); await p.goto(`${BASE}/`); await p.waitForTimeout(1500); await p.evaluate(() => { location.hash = '#/goals'; }); await p.waitForTimeout(2500);
const cards = await p.evaluate(() => [...document.querySelectorAll('.gx-card')].map(card => ({ title: card.querySelector('.gx-title')?.textContent, pill: card.querySelector('.gx-pill')?.textContent, foot: card.querySelector('.gx-foot b')?.textContent, bar: Math.round(card.querySelector('.gx-bar i').getBoundingClientRect().width / card.querySelector('.gx-bar').getBoundingClientRect().width * 100) })));
const squat = cards.find(x => /Squat/.test(x.title)); const bench = cards.find(x => /Bench/.test(x.title));
check('the squat card is there', !!squat, JSON.stringify(cards));
check('498 of 500 does not say 100%', squat && squat.foot !== '100%' && /^9\d%$/.test(squat.foot), JSON.stringify(squat));
check('and its bar stops short of full', squat && squat.bar < 99, JSON.stringify(squat));
check('a reached goal still says 100% with a full bar', bench && bench.foot === '100%' && bench.bar >= 99, JSON.stringify(bench));
await b.close(); if (fails) process.exit(1);
