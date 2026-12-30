import { useEffect, useRef, useState } from 'react';
import { BUSY_EVENT, reducedMotion } from '../lib/fx';

/* EDGE GLOW: the screen edges glow, like Siri, while the coach is thinking. */
export function EdgeGlow() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const changed = (event: Event) => setOn(Number((event as CustomEvent).detail) > 0);
    window.addEventListener(BUSY_EVENT, changed);
    return () => window.removeEventListener(BUSY_EVENT, changed);
  }, []);
  return <div className={on ? 'fx-edge-glow on' : 'fx-edge-glow'} aria-hidden="true" />;
}

/* TEXT MORPH: when a word changes, letters the two words share slide to
   their new places and the new letters fade in. Screen readers get the word. */
export function MorphText({ text, className }: { text: string; className?: string }) {
  const [shown, setShown] = useState(text);
  const [from, setFrom] = useState<string | null>(null);
  const [key, setKey] = useState(0);
  useEffect(() => {
    if (text === shown) return;
    if (reducedMotion()) { setShown(text); return; }
    setFrom(shown); setShown(text); setKey(k => k + 1);
    const timer = window.setTimeout(() => setFrom(null), 520);
    return () => clearTimeout(timer);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const kept = new Set<number>();
  const letters = [...shown].map((char, i) => {
    let at = -1;
    if (from) for (let j = 0; j < from.length; j++) if (!kept.has(j) && from[j].toLowerCase() === char.toLowerCase()) { at = j; kept.add(j); break; }
    return { char, i, shift: at >= 0 ? at - i : null };
  });
  return <span className={`fx-morph${className ? ` ${className}` : ''}`} aria-label={shown}>
    <span aria-hidden="true" key={key}>{letters.map(({ char, i, shift }) =>
      <span key={i} className={from ? (shift === null ? 'fx-in' : 'fx-slide') : undefined} style={from && shift !== null ? { ['--from' as string]: `${shift * 0.6}em` } : from ? { animationDelay: `${i * 22}ms` } : undefined}>{char === ' ' ? '\u00a0' : char}</span>)}</span>
  </span>;
}

/* ODOMETER: digits roll up one number at a time and blur while they move. */
export function Odometer({ value, className }: { value: number | string; className?: string }) {
  const text = String(value);
  const [ready, setReady] = useState(false);
  useEffect(() => { const frame = requestAnimationFrame(() => setReady(true)); return () => cancelAnimationFrame(frame); }, []);
  const quiet = useRef(reducedMotion()).current;
  return <span className={`fx-odometer${className ? ` ${className}` : ''}`} >
    <span className="fx-od-text">{text}</span>
    {[...text].map((char, i) => {
      if (!/\d/.test(char)) return <span key={`${i}-${char}`} className="fx-od-sym" aria-hidden="true" data-c={char} />;
      const digit = ready || quiet ? Number(char) : 0;
      return <span key={i} className="fx-od-digit" aria-hidden="true" style={{ ['--d' as string]: digit, ['--i' as string]: text.length - i }}>
        <span className="fx-od-strip" />
      </span>;
    })}
  </span>;
}
