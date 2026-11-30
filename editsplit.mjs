/* PICKING A SPLIT DAY WHILE EDITING BRINGS THE DAY'S LIFTS. Nov 30: Preston
   assigned Chack 2 to his morning run and got muscle chips to tick instead of
   the day's top sets. */
import { chromium } from 'playwright';
import { onboard } from './onboardflow.mjs';
const BASE = 'http://localhost:4191';
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'en-US' });
const p = await c.newPage();
const errors = []; p.on('pageerror', e => errors.push(String(e)));
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };
const text = () => p.evaluate(() => document.body.innerText.replace(/\n+/g, ' | '));
const click = async label => { await p.evaluate(l => { [...document.querySelectorAll('button,a')].filter(x => x.offsetParent && x.innerText.trim() === l).pop()?.click(); }, label); await p.waitForTimeout(1000); };
await onboard(p, { base: BASE, name: 'Dana', focus: 'Both', days: '4', lift: 'Bench', target: '275', current: '225', numbers: { Bench: 205 } });
const day = await p.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
await p.evaluate(t => { const k = 'forge-workout-history-v1'; const cur = JSON.parse(localStorage.getItem(k) || '[]'); cur.unshift({ id: 'run-1', date: t, title: 'Houston Running', muscles: ['Cardio'], topSets: [], hasCardio: true, cardioSessions: [{ id: 'garmin-1', activity: 'Run', structure: 'steady', summary: 'Run · 3.5 mi · 28:00 · 8:00 /mi', prescription: { legacyIntervals: [{ distance: 3.5, unit: 'miles', time: 28, cardioType: 'Run' }] } }] }); localStorage.setItem(k, JSON.stringify(cur)); { const n = new Date(); localStorage.setItem('forge-checkin-snooze', `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`); } }, day);
await p.reload(); await p.waitForTimeout(2000); await p.goto(`${BASE}/#/workout?edit=run-1`); await p.waitForTimeout(2500);
let t = await text();
check('before a day is picked, the muscle chips are there', t.includes('WHAT DID YOU TRAIN'), t.slice(0, 300));
const value = await p.evaluate(() => { const sel = document.querySelector('.edit-split-assign select'); const opt = [...sel.options].find(o => /Chest & Back/.test(o.text)); return opt?.value; });
await p.selectOption('.edit-split-assign select', value); await p.waitForTimeout(1200);
t = await text();
check('picking Chest & Back hides the muscle chips', !t.includes('WHAT DID YOU TRAIN'), t.slice(0, 500));
check('and shows the day’s top sets to log', t.includes('Bench') && t.includes('Barbell Row'), t.slice(0, 900));
await p.locator('button.top-set-row').first().click(); await p.waitForTimeout(1000);
await p.locator('.top-set-entry button', { hasText: 'Add' }).first().click(); await p.waitForTimeout(1000);
for (const label of ['Type it instead', 'Done', 'Save set']) await click(label);
t = await text();
const save = await p.evaluate(() => [...document.querySelectorAll('button')].filter(x => x.offsetParent && /^(Save|Save changes|Save correction|Update|Finish)/.test(x.innerText.trim())).map(x => x.innerText.trim()));
console.log('save buttons:', save.join(' / '));
await p.evaluate(() => [...document.querySelectorAll('button')].filter(x => x.offsetParent && /^(Save changes|Save correction|Update workout|Save workout|Finish)/.test(x.innerText.trim())).pop()?.click()); await p.waitForTimeout(2000);
const rec = await p.evaluate(t2 => JSON.parse(localStorage.getItem('forge-workout-history-v1')).filter(r => r.date === t2), day);
check('the day is one record: the run and the bench, named Chest & Back', rec.length === 1 && rec[0].title === 'Chest & Back' && (rec[0].topSets || []).some(s => /Bench/.test(s.lift)) && (rec[0].cardioSessions || []).length === 1, JSON.stringify(rec.map(r => [r.title, (r.topSets || []).map(s => s.lift + s.weight), (r.cardioSessions || []).length])));
check('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
await b.close(); if (fails) process.exit(1);
