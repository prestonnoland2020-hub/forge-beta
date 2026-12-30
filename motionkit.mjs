/* MOTION KIT. Each effect fires where it should and lands in the right
   state: the readings stay readable, the search opens, the coach chat goes
   down into its button, nothing throws. Screenshots mid-motion with FX_SHOTS. */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { setup, goals, days } from './seed.mjs';
const BASE = process.env.FX_BASE || 'http://localhost:4191';
const SHOTS = process.env.FX_SHOTS;
const b = await chromium.launch(existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? { executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' } : {});
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };
const n = new Date(); const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `/tmp/fx-${name}.png` }); };
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: SHOTS ? 2 : 1 });
await c.addInitScript(([s, g, d, z]) => { try { if (location.protocol === 'about:' || sessionStorage.getItem('x')) return; sessionStorage.setItem('x', '1'); } catch { return; } localStorage.setItem('forge-athlete-setup-v1:preview-user', JSON.stringify(s)); localStorage.setItem('forge-goals', JSON.stringify(g)); localStorage.setItem('forge-workout-history-v1', JSON.stringify(d)); localStorage.setItem('forge-checkin-snooze', z); localStorage.setItem('forge-today-mode', 'plan'); }, [setup, goals, days, today]);
const p = await c.newPage(); const errors = []; p.on('pageerror', e => errors.push(String(e)));

/* 1. Edge glow while opening. */
await p.goto(`${BASE}/`, { waitUntil: 'commit' }); await p.waitForTimeout(450); await shot(p, '01-boot-glow');
check('the launch screen has the edge glow', await p.evaluate(() => { const boot = document.getElementById('forge-boot'); return !boot || getComputedStyle(boot, '::before').backgroundImage.includes('conic'); }));
await p.waitForTimeout(2600);

/* 4. Text morph: picking another day morphs the lift name. */
const lift = () => p.evaluate(() => document.querySelector('.tp-goal h3 .fx-morph')?.getAttribute('aria-label'));
const before = await lift();
await p.evaluate(() => { const on = document.querySelector('.tp-day.on'); const other = [...document.querySelectorAll('.tp-day')].find(x => x !== on && !/rest|run/i.test(x.textContent)); other?.click(); }); await p.waitForTimeout(160); await shot(p, '04-text-morph');
await p.waitForTimeout(700);
const after = await lift();
check('the day\'s lift name morphs to the new one', before && after && before !== after && await p.evaluate(() => document.querySelector('.tp-goal h3')?.innerText.length > 2), `${before} → ${after}`);

/* 1b. Edge glow while the coach thinks. */
await p.evaluate(() => window.dispatchEvent(new CustomEvent('forge-busy', { detail: 1 }))); await p.waitForTimeout(500); await shot(p, '01b-coach-glow');
check('the edges glow while the coach is busy', await p.evaluate(() => document.querySelector('.fx-edge-glow')?.classList.contains('on')));
await p.evaluate(() => window.dispatchEvent(new CustomEvent('forge-busy', { detail: 0 }))); await p.waitForTimeout(400);
check('and stop when it is done', !(await p.evaluate(() => document.querySelector('.fx-edge-glow')?.classList.contains('on'))));

/* 6. Genie: open the coach, close it. */
await p.evaluate(() => document.querySelector('.coach-bubble-toggle')?.click()); await p.waitForTimeout(700);
await p.evaluate(() => document.querySelector('.coach-bubble-toggle')?.click()); await p.waitForTimeout(170);
const genie = await p.evaluate(() => document.querySelector('.coach-bubble-panel')?.classList.contains('genie')); await shot(p, '06-genie');
check('closing the coach plays the genie into its button', genie);
const shut = await p.waitForFunction(() => { const el = document.querySelector('.coach-bubble-panel'); return !el.classList.contains('genie') && !el.classList.contains('open') && getComputedStyle(el).visibility === 'hidden'; }, null, { timeout: 3000 }).then(() => true, () => false);
check('and the chat is fully closed after', shut);

/* 7 + 8. Icon swap on the tab, odometer on Goals. */
await p.evaluate(() => document.querySelector('.tab-bar a[href$="/goals"]')?.click()); await p.waitForTimeout(260); await shot(p, '07-08-icon-odometer');
await p.waitForTimeout(1600);
const od = await p.evaluate(() => [...document.querySelectorAll('.gx-foot .fx-odometer, .fx-odometer')].map(el => { const label = el.querySelector('.fx-od-text')?.textContent || ''; const digits = [...el.querySelectorAll('.fx-od-digit')].map(d => { const strip = d.querySelector('.fx-od-strip'); const r = d.getBoundingClientRect(); const q = strip.getBoundingClientRect(); return String(Math.round((r.top - q.top) / r.height)); }).join(''); return { label, digits }; }));
check('Goals numbers roll and land on the right digits', od.length > 0 && od.every(x => x.label.replace(/\D/g, '') === x.digits), JSON.stringify(od));
check('the lit tab icon swapped in', await p.evaluate(() => getComputedStyle(document.querySelector('.tab.active svg')).animationName.includes('fx-icon-swap')));

/* 9. Icon to search bar on Partners. */
await p.evaluate(() => { location.hash = '#/partners'; }); await p.waitForTimeout(1800);
const width = () => p.evaluate(() => Math.round(document.querySelector('.ps-search .search-field')?.getBoundingClientRect().width || 0));
const closed = await width(); await shot(p, '09a-search-closed');
await p.evaluate(() => document.querySelector('.ps-search .search-field')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))); await p.waitForTimeout(600);
const open = await width(); await shot(p, '09b-search-open');
check('Partners search starts as a magnifier', closed > 0 && closed <= 48, String(closed));
check('tapping it opens a search bar', open > 200, String(open));
await p.fill('#partner-username', 'jo'); await p.evaluate(() => document.activeElement?.blur()); await p.waitForTimeout(500);
check('with text in it, it stays open', await width() > 200);

/* 5. Staggered choices on the check-in. */
await p.evaluate(() => localStorage.removeItem('forge-checkin-snooze')); await p.evaluate(() => { location.hash = '#/'; }); await p.reload(); await p.waitForTimeout(1500); await shot(p, '05-stagger');
const delays = await p.evaluate(() => [...document.querySelectorAll('.coach-checkin-options > button')].map(x => getComputedStyle(x).animationDelay));
check('check-in choices fan out one after another', delays.length >= 3 && new Set(delays).size === delays.length, JSON.stringify(delays));

/* 6. Ring to checkbox on Save set. */
await p.evaluate(() => { location.hash = '#/workout'; }); await p.waitForTimeout(1500);
const ring = await p.evaluate(async () => { const b = document.querySelector('.top-set-save') || document.querySelector('.button'); if (!b || !window.__forgeFx) return 'no button'; window.__forgeFx.ringCheck(b); await new Promise(r => setTimeout(r, 200)); const on = Boolean(document.querySelector('.fx-ring-check')); await new Promise(r => setTimeout(r, 1500)); return on && !document.querySelector('.fx-ring-check') ? 'ok' : 'stuck'; });
check('saving a set draws a ring that turns into a check, then clears', ring === 'ok', ring);

check('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
await b.close(); if (fails) process.exit(1);
