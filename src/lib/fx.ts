/* MOTION THAT DOES A JOB (Dec 29). Small effects, each in one place:
   - busy(): the screen edges glow while the coach is thinking (EdgeGlow);
   - ringCheck(): a ring closes into a tick where a top set was saved;
   - arcTo(): a dot flies in an arc from what was saved to where it went.
   All of them do nothing under Reduce Motion. */
export const reducedMotion = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

/* BUSY. A count, so two calls at once keep the glow on until both finish. */
export const BUSY_EVENT = 'forge-busy';
let busyCount = 0;
export function busyStart() { busyCount += 1; window.dispatchEvent(new CustomEvent(BUSY_EVENT, { detail: busyCount })); }
export function busyEnd() { busyCount = Math.max(0, busyCount - 1); window.dispatchEvent(new CustomEvent(BUSY_EVENT, { detail: busyCount })); }
export async function whileBusy<T>(work: () => Promise<T>): Promise<T> { busyStart(); try { return await work(); } finally { busyEnd(); } }

const layer = (className: string, box: DOMRect, size: number) => {
  const node = document.createElement('div');
  node.className = className; node.setAttribute('aria-hidden', 'true');
  node.style.left = `${box.left + box.width / 2 - size / 2}px`;
  node.style.top = `${box.top + box.height / 2 - size / 2}px`;
  document.body.appendChild(node);
  return node;
};

/* RING TO CHECKBOX: a spinning ring closes into a circle and draws its own tick. */
export function ringCheck(from: Element | null) {
  if (!from || reducedMotion()) return;
  const box = from.getBoundingClientRect();
  const node = layer('fx-ring-check', box, 44);
  node.innerHTML = '<svg viewBox="0 0 44 44"><circle class="fx-ring-disc" cx="22" cy="22" r="21"/><circle class="fx-ring" cx="22" cy="22" r="18"/><path class="fx-tick" d="M14 22.5l5.5 5.5L30.5 17"/></svg>';
  window.setTimeout(() => node.remove(), 1300);
}

/* ARC PATH: a dot travels on a curve (up, over, down), the way thrown things move. */
export function arcTo(from: Element | null, toSelector: string) {
  const to = document.querySelector(toSelector);
  if (!from || !to || reducedMotion()) return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  /* A target scrolled off screen would send the dot off the edge: skip it. */
  if (b.bottom < 0 || b.top > innerHeight || b.width === 0) return;
  const dot = layer('fx-arc-dot', a, 14);
  const dx = (b.left + b.width / 2) - (a.left + a.width / 2), dy = (b.top + b.height / 2) - (a.top + a.height / 2);
  const lift = Math.min(-60, dy / 2 - 90);
  const frames: Keyframe[] = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; const x = dx * t; const y = dy * t + lift * 4 * t * (1 - t); frames.push({ transform: `translate(${x}px, ${y}px) scale(${1 - t * 0.45})`, opacity: t > .92 ? 0 : 1 }); }
  const run = dot.animate(frames, { duration: 720, easing: 'cubic-bezier(.45,.05,.55,.95)', fill: 'forwards' });
  run.onfinish = () => { dot.remove(); to.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.14, .9)' }, { transform: 'scale(.96, 1.04)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' }); };
}

/* Preview builds only: lets the motion test fire these on a real button. */
if (typeof window !== 'undefined' && import.meta.env.VITE_DEMO_MODE === 'true') (window as unknown as { __forgeFx: unknown }).__forgeFx = { ringCheck, arcTo };
