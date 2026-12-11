/* ADULTS ONLY. Launch audit (Dec 11): sign-up never asked an age, and the
   privacy policy says Forge is for 18 and over. Now the name step asks for a
   birthday: under 18 is stopped with a plain message, 18 and over goes on,
   and the birthday is kept. */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
const BASE = process.env.AGE_BASE || 'http://localhost:4191';
const b = await chromium.launch(existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? { executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' } : {});
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };
const ago = years => { const d = new Date(); d.setFullYear(d.getFullYear() - years); return d.toISOString().slice(0, 10); };
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const p = await c.newPage();
await p.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2300);
for (const box of await p.locator('input[type=checkbox]').all()) if (await box.isVisible()) await box.check();
await p.evaluate(() => [...document.querySelectorAll('button')].filter(x => x.offsetParent && x.innerText.trim() === 'Continue').pop()?.click()); await p.waitForTimeout(500);
await p.fill('input[aria-label="Your name"]', 'Kid');
const cont = () => p.evaluate(() => { const el = [...document.querySelectorAll('button')].filter(x => x.offsetParent && x.innerText.trim() === 'Continue').pop(); return el ? !el.disabled : null; });
check('the name step asks for a birthday', Boolean(await p.$('input[aria-label="Birthday"]')));
check('no birthday, no Continue', (await cont()) === false);
await p.fill('input[aria-label="Birthday"]', ago(12));
check('a 12-year-old cannot continue', (await cont()) === false);
check('and is told why', /18 and over/.test(await p.evaluate(() => document.body.innerText)));
await p.fill('input[aria-label="Birthday"]', ago(17));
check('a 17-year-old cannot continue', (await cont()) === false);
await p.fill('input[aria-label="Birthday"]', ago(18));
check('an 18-year-old can', (await cont()) === true);
check('the message is gone', !/18 and over/.test(await p.evaluate(() => document.body.innerText)));
await p.evaluate(() => [...document.querySelectorAll('button')].filter(x => x.offsetParent && x.innerText.trim() === 'Continue').pop()?.click()); await p.waitForTimeout(600);
check('and moves on to the next step', /What do you want/.test(await p.evaluate(() => document.body.innerText)));
await b.close(); if (fails) process.exit(1);
