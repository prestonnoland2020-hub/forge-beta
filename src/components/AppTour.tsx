import { useEffect, useLayoutEffect, useState } from 'react';
import { Overlay } from './Overlay';

/* THE WALKTHROUGH. Most new athletes could not tell how Forge is meant to be
   used: what a top set is, that the day can be swiped, what Coach me does,
   that the guided workout listens. Seven steps over a frosted screen, one
   part lit at a time, each with Skip and Next. Shown once per account (the
   key is a forge-* key, so it travels with the account backup); Profile →
   Settings → Replay the tour shows it again.

   A step whose part is not on screen (a day already logged, a coached
   athlete with no plan card) shows its card in the middle instead. */
export const TOUR_KEY = 'forge-tour-v1';
export const TOUR_REPLAY_EVENT = 'forge-tour-replay';

type Step = { target?: string; mode?: 'plan' | 'coach'; title: string; body: string; lines?: Array<[string, string]> };

export const TOUR_STEPS: Step[] = [
  { target: '.tp-sets > li:first-child, .tp-groups .tp-group:first-child, .tp-goal', mode: 'plan', title: 'What a top set is',
    body: 'Your one hardest set for each lift. That is all you log. Forge works out your warm-ups, next weights and progress from it.' },
  { target: '.tp-days', mode: 'plan', title: 'Swipe to pick today',
    body: 'Forge suggests the day from your split. Swipe to train a different one.' },
  { target: '.ct-switch', title: 'My plan or Coach me',
    body: 'My plan: train your own way and log your top sets. Coach me: Forge builds the whole workout (warm-ups, back-offs, accessories) and talks you through it.' },
  { title: 'The audio workout',
    body: 'On Coach me, tap Start guided workout and put the phone down. The coach reads each set out loud. Answer out loud:',
    lines: [['“Done”', 'set finished'], ['“Too easy” · “Too hard”', 'changes the next weight'], ['“Ready”', 'end the rest early'], ['“Skip”', 'skip this move'], ['A full question', 'the coach answers it']] },
  { target: '[data-tour="start"]', mode: 'plan', title: 'Log your top sets',
    body: 'On My plan, tap Start session and enter the weight and reps of each top set.' },
  { target: '.coach-bubble-toggle', title: 'Your coach',
    body: 'Ask about your plan, your progress or what to do today. It knows your lifts, runs and goals.' },
  { target: '.tab-bar a[href$="/goals"], .side-nav a[href$="/goals"]', title: 'Goals',
    body: 'How close you are to each goal and whether you are on track.' },
];

/* Automated test browsers (navigator.webdriver) skip it unless a test asks
   for it with forge-tour-test, so the 160 other suites are not blocked. */
export function tourSeen(): boolean { try { if (navigator.webdriver && !localStorage.getItem('forge-tour-test')) return true; return Boolean(localStorage.getItem(TOUR_KEY)); } catch { return true; } }
function markSeen(how: 'done' | 'skipped') { try { localStorage.setItem(TOUR_KEY, `${how}:${new Date().toISOString()}`); } catch { /* fine */ } }
export function replayTour() { try { localStorage.removeItem(TOUR_KEY); } catch { /* fine */ } window.dispatchEvent(new Event(TOUR_REPLAY_EVENT)); }

type Box = { top: number; left: number; width: number; height: number };
const PAD = 8;

export function AppTour({ ready, onMode }: { ready: boolean; onMode: (mode: 'plan' | 'coach' | null) => void }) {
  const [open, setOpen] = useState(() => ready && !tourSeen());
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const step = TOUR_STEPS[index];

  useEffect(() => { if (ready && !tourSeen()) setOpen(true); }, [ready]);
  /* WAITS ITS TURN. Another pop-up first (the split question, the daily
     check-in): the tour starts when it closes, never on top of it. */
  const [waiting, setWaiting] = useState(true);
  useEffect(() => {
    if (!open) return;
    const others = ['dialog', 'alertdialog'].map(kind => `[role=${kind}]`).join(', ');
    const other = () => [...document.querySelectorAll(others)].some(node => !node.closest('.tour') && (node as HTMLElement).offsetParent !== null);
    const check = () => setWaiting(other());
    check(); const timer = window.setInterval(check, 700);
    return () => clearInterval(timer);
  }, [open]);
  useEffect(() => { const again = () => { setIndex(0); setOpen(true); }; window.addEventListener(TOUR_REPLAY_EVENT, again); return () => window.removeEventListener(TOUR_REPLAY_EVENT, again); }, []);
  /* The plan card has to be on screen to point at it; Today is put back after. */
  useEffect(() => { onMode(open && !waiting ? step.mode || null : null); }, [open, waiting, step, onMode]);

  useLayoutEffect(() => {
    if (!open || waiting) return;
    setBox(null);
    let frame = 0; let tries = 0;
    const find = () => {
      /* The selectors are in order of preference: the first one on screen wins. */
      const visible = (node: HTMLElement) => node.offsetParent !== null || getComputedStyle(node).position === 'fixed';
      const el = step.target ? step.target.split(',').map(sel => [...document.querySelectorAll<HTMLElement>(sel.trim())].find(visible)).find(Boolean) || null : null;
      if (el) {
        const r0 = el.getBoundingClientRect();
        /* The tab bar slides away on scroll: back to the top brings it back. */
        const pinned = Boolean(el.closest('.tab-bar, .coach-bubble-shell'));
        if (pinned && (r0.bottom > innerHeight || r0.top < 0)) {
          if (tries++ < 12) { scrollTo({ top: 0 }); document.querySelectorAll<HTMLElement>('.app-main, main, .app-shell').forEach(node => { node.scrollTop = 0; }); frame = window.setTimeout(find, 250); return; }
        } else if (!pinned && (r0.top < 70 || r0.bottom > innerHeight - 90)) el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        setBox({ top: r.top - PAD, left: Math.max(4, r.left - PAD), width: Math.min(innerWidth - 8, r.width + PAD * 2), height: Math.min(r.height + PAD * 2, innerHeight * 0.45) });
      } else if (step.target && tries++ < 12) { frame = window.setTimeout(find, 80); return; }
      else setBox(null);
    };
    frame = window.setTimeout(find, 60);
    const again = () => find();
    addEventListener('resize', again);
    return () => { clearTimeout(frame); removeEventListener('resize', again); };
  }, [open, waiting, index, step]);

  if (!open || waiting) return null;
  const last = index === TOUR_STEPS.length - 1;
  const close = (how: 'done' | 'skipped') => { markSeen(how); setOpen(false); setIndex(0); setBox(null); };
  /* The card sits below the lit part when there is room, else above it. */
  const below = box ? box.top + box.height + 220 < innerHeight : false;
  const cardStyle = !box ? { top: '50%', transform: 'translateY(-50%)' } : below ? { top: box.top + box.height + 14 } : { bottom: Math.max(16, innerHeight - box.top + 14) };

  return <Overlay>
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {/* Four frosted panes around the lit part leave it sharp and tappable-looking. */}
      {box ? <>
        <div className="tour-glass" style={{ top: 0, left: 0, right: 0, height: Math.max(0, box.top) }} />
        <div className="tour-glass" style={{ top: box.top + box.height, left: 0, right: 0, bottom: 0 }} />
        <div className="tour-glass" style={{ top: box.top, left: 0, width: Math.max(0, box.left), height: box.height }} />
        <div className="tour-glass" style={{ top: box.top, left: box.left + box.width, right: 0, height: box.height }} />
        <div className="tour-ring" style={{ top: box.top, left: box.left, width: box.width, height: box.height }} />
      </> : <div className="tour-glass" style={{ inset: 0 }} />}
      <div className="tour-card" style={cardStyle}>
        <p className="tour-count">{index + 1} of {TOUR_STEPS.length}</p>
        <h2 id="tour-title">{step.title}</h2>
        <p>{step.body}</p>
        {step.lines && <ul>{step.lines.map(([say, does]) => <li key={say}><b>{say}</b><span>{does}</span></li>)}</ul>}
        <div className="tour-foot">
          <div className="tour-dots" aria-hidden="true">{TOUR_STEPS.map((_, k) => <i key={k} className={k === index ? 'on' : ''} />)}</div>
          {!last && <button type="button" className="tour-skip" onClick={() => close('skipped')}>Skip</button>}
          <button type="button" className="tour-next" onClick={() => last ? close('done') : setIndex(index + 1)}>{last ? 'Got it' : 'Next'}</button>
        </div>
      </div>
    </div>
  </Overlay>;
}
