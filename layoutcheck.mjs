/* NOTHING WIDER THAN THE PHONE.

   Build my workout once rendered 566px wide on a 390px screen. The page did
   not scroll sideways (a parent clipped it), so every text check passed while
   the weights were cut off. This opens every main screen at iPhone size and
   fails if any text sits past the edge of the screen or past the edge of the
   box it lives in, unless that box scrolls sideways on purpose (a carousel).

     node layoutcheck.mjs            every screen, 390 wide
     LAYOUT_SHOTS=1 node layoutcheck.mjs   also saves /tmp/layout-<screen>.png */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { setup, goals, days } from './seed.mjs';
const BASE = 'http://localhost:4191';
const SHOTS = !!process.env.LAYOUT_SHOTS;
const b = await chromium.launch(existsSync('/opt/pw-browsers/chromium-1194/chrome-linux/chrome') ? { executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' } : {});
let fails = 0; const check = (l, ok, d = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${l}${ok ? '' : ` — ${d}`}`); if (!ok) fails++; };

const today = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };
/* Long names on purpose: real exercise names are long ("Smith Machine Incline Bench"). */
const longDays = days.map(day => day.topSets ? { ...day, topSets: day.topSets.map(set => set.lift === 'Lat Pulldown' ? { ...set, lift: 'Smith Machine Incline Bench Press' } : set) } : day);

/* Text past the screen, or past a parent that clips instead of scrolling. */
const overflowing = () => {
  const vw = innerWidth; const out = [];
  const clipsAt = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (s.overflowX === 'auto' || s.overflowX === 'scroll') return null; if (s.overflowX === 'hidden' || s.overflowX === 'clip') return p.getBoundingClientRect(); } return null; };
  const scrolls = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (s.overflowX === 'auto' || s.overflowX === 'scroll') return true; } return false; };
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('[aria-hidden="true"], svg, canvas, .sr-only, [hidden]')) continue;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || el.matches('button, input, select');
    if (!own) continue;
    const s = getComputedStyle(el); if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    if (scrolls(el)) continue;
    const clip = clipsAt(el);
    /* A name cut off with "…" on purpose is a choice, not a bug. */
    if (s.textOverflow === 'ellipsis' && s.whiteSpace === 'nowrap') continue;
    const edge = Math.min(vw, clip ? clip.right : vw);
    if (r.right > edge + 2 || r.left < (clip ? clip.left : 0) - 2) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${el.textContent.trim().slice(0, 30)}" ${Math.round(r.left)}–${Math.round(r.right)}`);
  }
  /* A CARD WIDER THAN THE BOX IT SITS IN — the Build my workout bug: the
     panels grew past their parent and the edge clipped them. */
  for (const el of document.querySelectorAll('main *')) {
    const s = getComputedStyle(el);
    if (s.position === 'absolute' || s.position === 'fixed' || s.display === 'none' || s.visibility === 'hidden') continue;
    const boxed = parseFloat(s.borderRightWidth) > 0 || (s.backgroundColor && s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent');
    if (!boxed || el.closest('[aria-hidden="true"], svg') || scrolls(el)) continue;
    const parent = el.parentElement; if (!parent) continue;
    const ps = getComputedStyle(parent); if (ps.display === 'contents') continue;
    const r = el.getBoundingClientRect(); const pr = parent.getBoundingClientRect(); if (!r.width || !r.height) continue;
    if (r.right > Math.min(pr.right, vw) + 2) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} box ${Math.round(r.right)} past ${Math.round(Math.min(pr.right, vw))}`);
  }
  return [...new Set(out)].slice(0, 6);
};

const SCREENS = [
  { name: 'Today', path: '/' },
  { name: 'Build my workout', path: '/', then: async p => { await p.evaluate(() => [...document.querySelectorAll('button')].find(x => x.innerText.trim() === 'Build my workout')?.click()); await p.waitForTimeout(800); } },
  { name: 'Goals', path: '/goals' },
  { name: 'Partners', path: '/partners' },
  { name: 'Activities', path: '/history' },
  { name: 'Profile', path: '/profile' },
  { name: 'Plan', path: '/plan' },
  { name: 'Coach', path: '/coach' },
  { name: 'Log a workout', path: '/workout' },
  { name: 'Insights', path: '/insights' },
  { name: 'Exercises', path: '/exercises' },
  { name: 'Guided workout', path: '/guided' },
];

for (const width of [375, 390]) {
  const c = await b.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, locale: 'en-US' });
  await c.addInitScript(([s, g, d, snooze]) => {
    try { if (location.protocol === 'about:' || sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); } catch { return; }
    localStorage.setItem('forge-athlete-setup-v1:preview-user', JSON.stringify(s));
    localStorage.setItem('forge-goals', JSON.stringify(g));
    localStorage.setItem('forge-workout-history-v1', JSON.stringify(d));
    localStorage.setItem('forge-checkin-snooze', snooze);
  }, [setup, goals, longDays, today()]);
  const p = await c.newPage(); const errors = []; p.on('pageerror', e => errors.push(String(e)));
  for (const screen of SCREENS) {
    /* A fresh load per screen: the long-names pass rewrites the page. */
    await p.goto('about:blank'); await p.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1500);
    /* A cold launch always opens Today, so move inside the app; then make
       sure this really is the screen being checked, not Today again. */
    if (screen.path !== '/') { await p.evaluate(path => { location.hash = `#${path}`; }, screen.path); await p.waitForTimeout(1500); }
    const at = await p.evaluate(() => location.hash.replace(/^#/, '').split('?')[0] || '/');
    check(`${screen.name} opened (${screen.path})`, at === screen.path, `landed on ${at}`);
    if (screen.then) await screen.then(p);
    const bad = await p.evaluate(overflowing);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`${screen.name} fits a ${width}px phone`, !bad.length && wide <= 1, `${wide > 1 ? `page scrolls sideways ${wide}px; ` : ''}${bad.join(' | ')}`);
    /* LONGER WORDS THAN THE TEST DATA HAS. Real names run long ("Smith
       Machine Incline Bench", "6 × 800 m @ 2:16/rep · 2:00 jog"). Double every
       line of text and check again: a card must wrap, not grow. */
    await p.evaluate(() => { const walk = document.createTreeWalker(document.querySelector('main') || document.body, NodeFilter.SHOW_TEXT); const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode); for (const n of nodes) { const t = n.textContent.trim(); if (t.length >= 2 && t.length <= 60 && !n.parentElement.closest('nav, [aria-hidden="true"], svg, style, script')) n.textContent = `${n.textContent} ${t}`; } });
    await p.waitForTimeout(150);
    const stretched = await p.evaluate(overflowing);
    const wider = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`${screen.name} still fits with long names`, !stretched.length && wider <= 1, `${wider > 1 ? `page scrolls sideways ${wider}px; ` : ''}${stretched.join(' | ')}`);
    if (SHOTS && width === 390) await p.screenshot({ path: `/tmp/layout-${screen.name.replace(/\s+/g, '-').toLowerCase()}.png`, fullPage: true });
  }
  check(`no page errors at ${width}px`, !errors.length, errors.join(' | ').slice(0, 300));
  await c.close();
}
await b.close(); if (fails) process.exit(1);
