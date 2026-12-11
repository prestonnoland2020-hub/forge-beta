import { useEffect, useLayoutEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { findTarget, placeCard, tourSeen, type Box } from './AppTour';
import { Overlay } from './Overlay';

/* ONE TIP PER PAGE, THE FIRST TIME. Beside the walkthrough on Today, each
   main page says what its one key thing is, with an arrow at it, the first
   time it is opened. No dim, nothing blocked: the page works around it, and
   Got it (or using the page) puts it away for good. Seen pages are kept in a
   forge-* key, so they travel with the account. */
export const TIPS_KEY = 'forge-tips-v1';

const TIPS: Record<string, { target: string; title: string; body: string }> = {
  '/goals': { target: '.gx-face', title: 'Your goals', body: 'Tap a goal to see how far you have come and how fast you are moving toward it.' },
  '/partners': { target: '.ps-search', title: 'Training partners', body: 'Find a friend by name. Their last workout shows here, and tapping them shows your progress side by side.' },
  '/history': { target: '.history-calendar button.trained', title: 'Your training days', body: 'Highlighted days are days you trained. Tap one to see or edit that workout.' },
  '/insights': { target: '.ic-card select, .ic-card .ic-toggle', title: 'Progress', body: 'Pick a lift to see how its top set has grown. Runs are further down.' },
  '/profile': { target: '.simple-settings-list a', title: 'Your split', body: 'Change which days you train and what each day works. Settings are at the bottom of this list.' },
  '/coach': { target: '.question-chips, .coach-composer', title: 'Ask the coach', body: 'Tap a question or type your own. The coach knows your lifts, runs and goals.' },
  '/plan': { target: '.pv-progress', title: 'Your block', body: 'Each dot is a week of your plan. The weights and runs below change week by week.' },
  '/workout': { target: '.top-set-row', title: 'Log a top set', body: 'Tap a lift and enter the weight and reps of your hardest set. That is all.' },
};

function seenTips(): string[] { try { const raw = JSON.parse(localStorage.getItem(TIPS_KEY) || '[]'); return Array.isArray(raw) ? raw : []; } catch { return []; } }
function markTip(path: string) { try { localStorage.setItem(TIPS_KEY, JSON.stringify([...new Set([...seenTips(), path])])); } catch { /* fine */ } }
export function resetTips() { try { localStorage.removeItem(TIPS_KEY); } catch { /* fine */ } }

export function PageTip() {
  const { pathname } = useLocation();
  const tip = TIPS[pathname];
  const [box, setBox] = useState<Box | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [cardHeight, setCardHeight] = useState(140);

  /* A moment after the page settles, and only once the walkthrough is behind them. */
  useEffect(() => {
    setShown(null); setBox(null);
    if (!tip || !tourSeen() || seenTips().includes(pathname)) return;
    let tries = 0;
    const others = ['dialog', 'alertdialog'].map(kind => `[role=${kind}]`).join(', ');
    const look = () => {
      const blocked = [...document.querySelectorAll<HTMLElement>(others)].some(node => node.offsetParent !== null);
      const el = blocked ? null : findTarget(tip.target);
      const r = el?.getBoundingClientRect();
      if (el && r && r.top > 50 && r.bottom < innerHeight - 60) { setShown(pathname); return; }
      if (tries++ < 10) timer = window.setTimeout(look, 500);
    };
    let timer = window.setTimeout(look, 900);
    return () => clearTimeout(timer);
  }, [pathname, tip]);

  useLayoutEffect(() => {
    if (shown !== pathname || !tip) return;
    const measure = () => { const r = findTarget(tip.target)?.getBoundingClientRect(); setBox(r ? { top: r.top - 4, left: r.left - 4, width: r.width + 8, height: r.height + 8 } : null); };
    measure();
    /* Using the page puts the tip away: a scroll moves what it points at. */
    const done = () => { markTip(pathname); setShown(null); };
    const scroller = document.querySelector('.app-main') || window;
    scroller.addEventListener('scroll', done, { passive: true, once: true });
    addEventListener('resize', measure);
    return () => { scroller.removeEventListener('scroll', done); removeEventListener('resize', measure); };
  }, [shown, pathname, tip]);

  if (!tip || shown !== pathname || !box) return null;
  const place = placeCard(box, cardHeight);
  const close = () => { markTip(pathname); setShown(null); };
  return <Overlay>
    <div className="page-tip-ring" style={{ top: box.top, left: box.left, width: box.width, height: box.height }} aria-hidden="true" />
    <div className={`page-tip arrow-${place.arrow}`} role="note" aria-label={tip.title} style={{ ...place.style, ['--arrow-x' as string]: `${place.arrowX}px` }}
      ref={node => { if (node && Math.abs(node.offsetHeight - cardHeight) > 4) setCardHeight(node.offsetHeight); }}>
      <strong>{tip.title}</strong>
      <p>{tip.body}</p>
      <button type="button" onClick={close}>Got it</button>
    </div>
  </Overlay>;
}
