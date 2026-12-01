/* GYMS, AS SIMPLE AS IT GETS. Preston trains at more than one gym and not
   every gym has every machine. Forge keeps a list of gym names, which one
   you are at, and — per exercise — the gyms that do NOT have it ("Not here"
   on a row). An exercise nobody marked is everywhere. Build my workout leaves
   out what is not at the gym you are at. Stored on the phone and backed up
   with the account (forge-* keys travel with it). */
import { canonicalLiftKey } from './liftAliases';

export const GYMS_KEY = 'forge-gyms-v1';
export type Gyms = { gyms: string[]; current: string | null; notAt: Record<string, string[]> };
const empty = (): Gyms => ({ gyms: [], current: null, notAt: {} });

export function readGyms(): Gyms {
  try {
    const raw = JSON.parse(localStorage.getItem(GYMS_KEY) || 'null') as Partial<Gyms> | null;
    if (!raw) return empty();
    const gyms = Array.isArray(raw.gyms) ? raw.gyms.filter(name => typeof name === 'string' && name.trim()) : [];
    return { gyms, current: raw.current && gyms.includes(raw.current) ? raw.current : null, notAt: raw.notAt && typeof raw.notAt === 'object' ? raw.notAt : {} };
  } catch { return empty(); }
}
export function writeGyms(next: Gyms) { try { localStorage.setItem(GYMS_KEY, JSON.stringify(next)); } catch { /* fine */ } }

export function addGym(state: Gyms, name: string): Gyms {
  const clean = name.trim().slice(0, 40);
  if (!clean) return state;
  const existing = state.gyms.find(gym => gym.toLowerCase() === clean.toLowerCase());
  return existing ? { ...state, current: existing } : { ...state, gyms: [...state.gyms, clean], current: clean };
}
export const atGym = (state: Gyms, name: string | null): Gyms => ({ ...state, current: name && state.gyms.includes(name) ? name : null });

/* "Not here": this exercise is not at the gym you are at. */
export function markNotHere(state: Gyms, exercise: string): Gyms {
  if (!state.current) return state;
  const key = canonicalLiftKey(exercise);
  const list = state.notAt[key] || [];
  return list.includes(state.current) ? state : { ...state, notAt: { ...state.notAt, [key]: [...list, state.current] } };
}

/* What is not at the gym you are at, as lift keys. */
export function missingHere(state: Gyms): Set<string> {
  const here = state.current;
  return new Set(here ? Object.entries(state.notAt).filter(([, gyms]) => gyms.includes(here)).map(([key]) => key) : []);
}
