import { useEffect, useLayoutEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { Overlay } from './Overlay';

/* THE WALKTHROUGH, SECOND VERSION (Dec 10). The first one blurred the whole
   page, flipped Today into My plan and scrolled it around, and its cards never
   said where you were: "I didn't know what page I was on or what I was
   looking at". So now:
   - a light dim, no blur: the page stays readable, the lit part is sharp;
   - Today is left exactly as it is: a step whose part is not on screen is
     skipped, not forced into view;
   - every card opens with where you are ("Today · top") and points at the
     lit part with an arrow.
   Once per account (forge-* key, travels with the backup); Skip on every
   step; Profile → Settings → Replay the tour. */
/* v2: everyone who saw (or skipped) the first, confusing tour sees the new one once. */
export const TOUR_KEY = 'forge-tour-v2';

type Step = { target?: string; where: string; title: string; body: string; lines?: Array<[string, string]> };

export const TOUR_STEPS: Step[] = [
  { where: 'Today', title: 'This is Today, your home screen',
    body: 'Everything for today’s training is here. A quick look around: tap Next.' },
  { target: '.ct-switch', where: 'Today · top', title: 'My plan or Coach me',
    body: 'My plan: train your way and log your top sets. Coach me: Forge builds the whole workout and talks you through it.' },
  { target: '.tp-sets > li:first-child, .tp-groups .tp-group:first-child', where: 'Today · your workout', title: 'A top set',
    body: 'Your one hardest set for each lift. That is all you log. Forge works out warm-ups, next weights and progress from it.' },
  { target: '.tp-days', where: 'Today · day picker', title: 'Swipe to pick the day',
    body: 'Forge suggests today’s day from your split. Swipe to train a different one.' },
  { target: '.ct-card .button.wide, .ct-switch button:last-child', where: 'Today · Coach me', title: 'The audio workout',
    body: 'Start a guided workout and put the phone down. The coach reads each set out loud. Answer out loud:',
    lines: [['“Done”', 'set finished'], ['“Too easy” · “Too hard”', 'next weight changes'], ['“Ready”', 'end the rest'], ['“Skip”', 'skip this move']] },
  { target: '[data-tour="start"]', where: 'Today · bottom', title: 'Log your top sets',
    body: 'Tap Start session and enter the weight and reps for each top set.' },
  { target: '.coach-bubble-toggle', where: 'Every page · bottom right', title: 'Your coach',
    body: 'Ask anything: what to train, how your week is going, whether a weight is too heavy.' },
  { target: '.tab-bar a[href$="/goals"]', where: 'Bottom bar', title: 'Goals',
    body: 'How close you are to each goal and whether you are on track. Each page shows a short tip the first time you open it.' },
];

const visible = (node: HTMLElement) => node.offsetParent !== null || getComputedStyle(node).position === 'fixed';
/* The selectors are in order of preference: the first one on screen wins. */
export function findTarget(selectors?: string): HTMLElement | null {
  if (!selectors) return null;
  for (const sel of selectors.split(',')) { const hit = [...document.querySelectorAll<HTMLElement>(sel.trim())].find(visible); if (hit) return hit; }
  return null;
}

/* Automated test browsers (navigator.webdriver) skip it unless a test asks
   for it with forge-tour-test, so the other suites are not blocked. */
export function tourSeen(): boolean { try { if (navigator.webdriver && !localStorage.getItem('forge-tour-test')) return true; return Boolean(localStorage.getItem(TOUR_KEY)); } catch { return true; } }
function markSeen(how: 'done' | 'skipped') { try { localStorage.setItem(TOUR_KEY, `${how}:${new Date().toISOString()}`); } catch { /* fine */ } }
export function replayTour() { try { localStorage.removeItem(TOUR_KEY); } catch { /* fine */ } }

export type Box = { top: number; left: number; width: number; height: number };
const PAD = 6;

/* Where a card goes and where its arrow points; the page tips use it too. */
export function placeCard(box: Box | null, cardHeight: number) {
  if (!box) return { style: { top: '50%', transform: 'translateY(-50%)' } as CSSProperties, arrow: null as null | 'up' | 'down', arrowX: 0 };
  const roomBelow = innerHeight - (box.top + box.height);
  const below = roomBelow > cardHeight + 30 || roomBelow > box.top;
  const arrowX = Math.min(innerWidth - 40, Math.max(40, box.left + box.width / 2)) - 16;
  return below
    ? { style: { top: box.top + box.height + 14 } as CSSProperties, arrow: 'up' as const, arrowX }
    : { style: { bottom: innerHeight - box.top + 14 } as CSSProperties, arrow: 'down' as const, arrowX };
}

export function AppTour({ ready }: { ready: boolean }) {
  const [open, setOpen] = useState(() => ready && !tourSeen());
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardHeight, setCardHeight] = useState(200);
  useEffect(() => { if (ready && !tourSeen()) setOpen(true); }, [ready]);

  /* WAITS ITS TURN behind another pop-up (the split question, the check-in). */
  const [waiting, setWaiting] = useState(true);
  useEffect(() => {
    if (!open) return;
    const others = ['dialog', 'alertdialog'].map(kind => `[role=${kind}]`).join(', ');
    const check = () => setWaiting([...document.querySelectorAll<HTMLElement>(others)].some(node => !node.closest('.tour') && node.offsetParent !== null));
    check(); const timer = window.setInterval(check, 700);
    return () => clearInterval(timer);
  }, [open]);

  /* Only the steps whose part is on this screen as it is, checked when the
     step comes up (not when the tour opens, before Today has finished
     drawing: that once dropped the top set step). */
  const available = (k: number) => !TOUR_STEPS[k].target || Boolean(findTarget(TOUR_STEPS[k].target));
  const nextFrom = (k: number) => { for (let j = k; j < TOUR_STEPS.length; j++) if (available(j)) return j; return -1; };
  const step = open && !waiting ? TOUR_STEPS[index] : undefined;
  /* "3 of 7": the steps shown so far, plus the ones still to come that are on screen. */
  const [shownCount, setShownCount] = useState(1);
  const total = (open && !waiting) ? shownCount + TOUR_STEPS.filter((_, k) => k > index && available(k)).length : 0;
  /* Today may still be drawing when the tour opens: look again once it has, so
     the count does not jump from "1 of 7" to "2 of 8". */
  const [, settle] = useState(0);
  useEffect(() => { if (!open || waiting) return; const timer = window.setTimeout(() => settle(n => n + 1), 900); return () => clearTimeout(timer); }, [open, waiting]);

  useLayoutEffect(() => {
    if (!open || waiting || !step) return;
    let timer = 0;
    const measure = () => {
      const el = findTarget(step.target);
      if (!el) { setBox(null); return; }
      const r = el.getBoundingClientRect();
      /* Off screen: brought into view gently, never jumped around. */
      if (r.bottom > innerHeight - 80 || r.top < 60) {
        if (!el.closest('.tab-bar, .coach-bubble-shell')) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); timer = window.setTimeout(measure, 450); return; }
      }
      setBox({ top: r.top - PAD, left: Math.max(4, r.left - PAD), width: Math.min(innerWidth - 8, r.width + PAD * 2), height: r.height + PAD * 2 });
    };
    setBox(null); measure();
    addEventListener('resize', measure);
    return () => { clearTimeout(timer); removeEventListener('resize', measure); };
  }, [open, waiting, step]);

  if (!open || waiting || !step) return null;
  if (step.target && !box) return null;
  const last = nextFrom(index + 1) === -1;
  const close = (how: 'done' | 'skipped') => { markSeen(how); setOpen(false); setIndex(0); setShownCount(1); setBox(null); };
  const place = placeCard(step.target ? box : null, cardHeight);

  return <Overlay>
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {box ? <>
        <div className="tour-dim" style={{ top: 0, left: 0, right: 0, height: Math.max(0, box.top) }} />
        <div className="tour-dim" style={{ top: box.top + box.height, left: 0, right: 0, bottom: 0 }} />
        <div className="tour-dim" style={{ top: box.top, left: 0, width: Math.max(0, box.left), height: box.height }} />
        <div className="tour-dim" style={{ top: box.top, left: box.left + box.width, right: 0, height: box.height }} />
        <div className="tour-ring" style={{ top: box.top, left: box.left, width: box.width, height: box.height }} />
      </> : <div className="tour-dim" style={{ inset: 0 }} />}
      <div className={`tour-card${place.arrow ? ` arrow-${place.arrow}` : ''}`} style={{ ...place.style, ['--arrow-x' as string]: `${place.arrowX}px` }}
        ref={node => { if (node && Math.abs(node.offsetHeight - cardHeight) > 4) setCardHeight(node.offsetHeight); }}>
        <p className="tour-where">{step.where}</p>
        <h2 id="tour-title">{step.title}</h2>
        <p>{step.body}</p>
        {step.lines && <ul>{step.lines.map(([say, does]) => <li key={say}><b>{say}</b><span>{does}</span></li>)}</ul>}
        <div className="tour-foot">
          <span className="tour-count">{shownCount} of {total}</span>
          {!last && <button type="button" className="tour-skip" onClick={() => close('skipped')}>Skip</button>}
          <button type="button" className="tour-next" onClick={() => { if (last) close('done'); else { setIndex(nextFrom(index + 1)); setShownCount(count => count + 1); } }}>{last ? 'Got it' : 'Next'}</button>
        </div>
      </div>
    </div>
  </Overlay>;
}
