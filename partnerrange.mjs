/* PARTNER CHARTS HAVE A TIME RANGE. They were fixed at 12 weeks; now 4W,
   12W, 6M or 1Y, the partner's history is asked for that many days, and a
   near-zero gain reads "+0.7%", not "0%". Partner RPCs stubbed at the
   network edge, the way partnershot.mjs does. */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { setup, goals, days } from './seed.mjs';
const BASE = process.env.PR_BASE || 'http://localhost:4194';
const b = await chromium.launch(existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? { executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' } : {});
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };
const local = n => { const d = new Date(Date.now() - n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const FEED = [{ friend_id: 'a1', username: 'adamgomez', display_name: 'Adam Gomez', block_week: 6, block_weeks: 10, wave_slot: 2, trained_today: false, last_trained: local(3), top_lift: null, top_weight: null, top_reps: null, cardio_summary: null }];
/* Adam's real shape: a bench below his start, a hack squat a little up. */
const HISTORY = [
  { performed_on: local(300), kind: 'lift', name: 'Bench', weight: 185, reps: 8, summary: null },
  { performed_on: local(80), kind: 'lift', name: 'Bench', weight: 210, reps: 7, summary: null },
  { performed_on: local(8), kind: 'lift', name: 'Bench', weight: 220, reps: 3, summary: null },
  { performed_on: local(78), kind: 'lift', name: 'Hack Squat', weight: 245, reps: 9, summary: null },
  { performed_on: local(2), kind: 'lift', name: 'Hack Squat', weight: 275, reps: 5, summary: null },
  { performed_on: local(5), kind: 'cardio', name: 'Run', weight: null, reps: null, summary: 'Run · 4 mi · 36:00' },
  { performed_on: local(200), kind: 'cardio', name: 'Run', weight: null, reps: null, summary: 'Run · 6 mi · 54:00' },
];
const asked = [];
const page = await b.newPage({ viewport: { width: 390, height: 844 } });
await page.route('**/*', route => {
  const url = route.request().url();
  if (url.startsWith(BASE)) return route.continue();
  const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  if (url.includes('/rpc/forge_partner_feed')) return json(FEED);
  if (url.includes('/rpc/forge_partner_history')) { const days = JSON.parse(route.request().postData() || '{}').p_days; asked.push(days); return json(HISTORY.filter(row => row.performed_on >= local(days))); }
  if (url.includes('/rpc/forge_partner_recent')) { asked.push(28); return json(HISTORY.filter(row => row.performed_on >= local(28))); }
  if (url.includes('/rpc/')) return json([]);
  if (url.includes('/rest/v1/profiles')) return json({ username: 'p', display_name: 'Preston Noland', onboarding_completed: true, updated_at: new Date().toISOString() });
  if (/\/rest\/v1\/(goals|exercise_library|workout_days|training_splits|athlete_notes|cardio_sessions|top_sets)/.test(url)) return json([]);
  if (url.includes('/rest/v1/') || url.includes('/auth/v1/')) return route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
  return route.abort();
});
await page.addInitScript(([s, g, d, z]) => {
  try { if (sessionStorage.getItem('x')) return; sessionStorage.setItem('x', '1'); } catch { return; }
  localStorage.clear();
  const user = { id: 'preview-user', aud: 'authenticated', role: 'authenticated', email: 'p@example.com', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  localStorage.setItem('sb-test-auth-token', JSON.stringify({ access_token: 'test', refresh_token: 'test', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user }));
  localStorage.setItem('forge-athlete-setup-v1:preview-user', JSON.stringify(s)); localStorage.setItem('forge-goals', JSON.stringify(g)); localStorage.setItem('forge-workout-history-v1', JSON.stringify(d)); localStorage.setItem('forge-checkin-snooze', z);
}, [setup, goals, days, local(0)]);
await page.goto(`${BASE}/`); await page.waitForTimeout(2500);
await page.evaluate(() => { location.hash = '#/partners/a1'; }); await page.waitForTimeout(2500);
const read = () => page.evaluate(() => ({ range: [...document.querySelectorAll('.partner-range button')].map(x => `${x.textContent}${x.classList.contains('active') ? '*' : ''}`), charts: [...document.querySelectorAll('.partner-chart')].map(c => c.innerText.replace(/\n+/g, ' | ')) }));
let r = await read();
check('the partner page has a time range', r.range.join(',') === '4W,12W*,6M,1Y', JSON.stringify(r.range));
check('12 weeks asks for 84 days', asked.at(-1) === 84, JSON.stringify(asked));
check('a small gain reads with one decimal, not 0%', /\+\d+\.\d% \| Adam|\+\d+\.\d%\s*\|?\s*Adam/.test(r.charts[0]) && !/\b0% \| Adam/.test(r.charts[0]), r.charts[0]);
const pick = async label => { await page.evaluate(l => [...document.querySelectorAll('.partner-range button')].find(x => x.textContent === l)?.click(), label); await page.waitForTimeout(1200); return read(); };
r = await pick('1Y');
check('1Y asks for a year', asked.at(-1) === 364, JSON.stringify(asked));
check('1Y labels the charts', r.charts.every(c => /1 year/.test(c)), JSON.stringify(r.charts));
check('the year of bars is grouped so they stay readable', /Miles per 4 weeks/.test(r.charts[1]), r.charts[1]);
check('a year counts the older run', /10 mi \| Adam/.test(r.charts[1].replace(/\s+\|\s+/g, ' | ')), r.charts[1]);
r = await pick('4W');
check('4W uses the 28-day feed', asked.at(-1) === 28, JSON.stringify(asked));
check('4W labels the charts', r.charts.every(c => /4 weeks/.test(c)), JSON.stringify(r.charts));
await b.close(); if (fails) process.exit(1);
