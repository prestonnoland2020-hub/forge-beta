import { MOVES, MOVE, type Move } from './catalog';
import type { Step, Workout } from './builder';
import { canonicalLiftKey } from '../liftAliases';
import { warmupRamp } from '../fullWorkout';

/* COACH ME THROUGH TODAY'S PLAN.

   The same coach and flashcards, but the workout is the one Forge already
   planned: each planned lift becomes one card for its top set, with the
   warm-up ramp said out loud before it. Weights and reps are the plan's, not
   Guided's guesses, and the result is logged under the plan's lift names so
   progression reads it like any other session.

   A lift that is in the Guided move list keeps its photos and cues; one that
   is not (a barbell bench press, a machine Forge knows but Guided does not)
   gets a card with the muscle map in place of photos. */

export type PlanLift = { exercise: string; muscle: string; weight: number; reps: number; sets?: number; accessory?: boolean; /* seconds between sets */ rest?: number; /* the sets after a top set */ backOff?: { sets: number; reps: number; weight: number } };
export const FROM_PLAN_KEY = 'forge-guided-fromplan-v1';

/* Forge's muscle names to the body map's. */
const MAP: Record<string, string[]> = {
  Chest: ['chest'], Back: ['upper-back'], Lats: ['upper-back'], Shoulders: ['front-deltoids', 'back-deltoids'], Biceps: ['biceps'], Triceps: ['triceps'],
  Quads: ['quadriceps'], Hamstrings: ['hamstring'], Glutes: ['gluteal'], Calves: ['calves'], Abs: ['abs'], Core: ['abs', 'obliques'], Forearms: ['forearm'], Traps: ['trapezius'],
};

const plate = (weight: number, metric: boolean) => { const step = metric ? 2.5 : 5; return Math.max(step, Math.round(weight / step) * step); };

/* WHAT A LIFT GUIDED DOES NOT KNOW IS LOADED WITH, read from its name. It
   used to be "barbell if the plan had a number, else nothing", so a first
   bench press or barbell row (no number yet) became a no-weight card: no
   empty bar to start from, nothing to adjust, and the top set was never
   logged. */
function loadOf(lift: PlanLift): Move['load'] {
  const name = lift.exercise.toLowerCase();
  if (/push[- ]?up|pull[- ]?up|chin[- ]?up|\bdips?\b|plank|bodyweight|sit[- ]?up|crunch|burpee/.test(name)) return 'none';
  if (/dumbbell|\bdb\b/.test(name)) return 'dumbbell';
  if (/kettlebell/.test(name)) return 'kettlebell';
  if (/machine|cable|pulldown|press machine|leg press|extension|curl machine|pec deck|smith/.test(name)) return 'machine';
  return 'barbell';
}

function moveFor(lift: PlanLift, metric: boolean): Move {
  const key = canonicalLiftKey(lift.exercise);
  const known = MOVES.find(move => canonicalLiftKey(move.name) === key);
  const unit = metric ? 'kilos' : 'pounds';
  const ramp = lift.accessory
    ? `${lift.sets || 3} sets of ${lift.reps}${lift.weight > 0 ? ` at ${lift.weight} ${unit}` : ''}.`
    : lift.weight > 0
    ? `Your top set: ${lift.weight} ${unit} for ${lift.reps}. Stop with one or two reps left.`
    : `Work up to a weight you could do for ${lift.reps} with two reps left in the tank. That one set is your top set.`;
  if (known) return { ...known, name: lift.exercise, cue: ramp };
  return {
    id: `plan-${key}`, name: lift.exercise, photo: '', pattern: 'push', equip: ['none'], load: loadOf(lift), styles: [],
    map: { primary: MAP[lift.muscle] || ['abs'], secondary: [] }, muscles: [lift.muscle || 'Full body'],
    cue: ramp,
    steps: ['Warm up with a couple of lighter sets, fewer reps each time.', 'Load your top-set weight and take a breath.', `Do ${lift.reps} clean reps, then rack it.`],
    feel: `Your ${(lift.muscle || 'target muscles').toLowerCase()}.`,
    mistake: 'Skipping the warm-up. Build up to the top set.',
  };
}

export function planWorkout(title: string, lifts: PlanLift[], metric: boolean): Workout {
  const steps: Step[] = [];
  const warm = MOVE('worlds-greatest') || MOVE('hip-circles');
  if (warm) steps.push({ move: warm, sets: 1, reps: 60, weight: null, rest: 10, part: 'warmup' });
  for (const raw of lifts) {
    /* A first-time lift arrives with no reps yet; Today says "work up to 5". */
    const lift = { ...raw, reps: raw.reps > 0 ? raw.reps : 5 };
    const move = moveFor(lift, metric);
    /* No number yet: start from the empty bar and let her set what she lifted
       with − and +, so the set is logged with a real weight. */
    const bare = move.load === 'dumbbell' || move.load === 'kettlebell' ? (metric ? 5 : 10) : (metric ? 20 : 45);
    /* THE WARM-UP SETS TODAY PRESCRIBES, as real cards before the top set:
       the same ramp the Today card lists (e.g. 180 × 5, 250 × 3, 305 × 1), each
       said with its weight. They are not logged as top sets. */
    if (!raw.accessory && lift.weight > 0) {
      warmupRamp(lift.weight, metric).forEach((weight, index) => {
        steps.push({ move: { ...move, id: `${move.id}:warmup`, cue: index === 0 ? 'Warm-up set. Easy, smooth reps.' : 'Warm-up set. Stay crisp, save the effort.' }, sets: 1, reps: [5, 3, 1][index] ?? 1, weight, rest: 60, part: 'warmup' });
      });
    }
    /* An accessory from Build my workout: its working sets, shorter rest. */
    const rest = raw.rest || (raw.accessory ? 120 : 180);
    steps.push({ move, sets: raw.sets && raw.accessory ? raw.sets : 1, reps: lift.reps, weight: lift.weight > 0 ? lift.weight : (move.load === 'none' ? null : bare), weightNote: lift.weight > 0 ? undefined : 'Set the weight you actually lift with − and +.', rest, part: 'main', ...(raw.accessory ? { accessory: raw.exercise } : {}) });
    /* THE BACK-OFFS, said and counted like any set: the top set is logged, the
       back-offs are the work under it (id ends ":backoff", so they are not
       logged as top sets). */
    const back = raw.backOff;
    if (!raw.accessory && back && back.sets > 0) {
      steps.push({ move: { ...move, id: `${move.id}:backoff`, cue: `Back-off sets: ${back.sets} × ${back.reps}${back.weight ? ` at ${back.weight} ${metric ? 'kilos' : 'pounds'}` : ', a little lighter'}. Same form, steady reps.` }, sets: back.sets, reps: back.reps, weight: back.weight > 0 ? back.weight : null, rest, part: 'main' });
    }
  }
  return { title, focus: 'Full body', minutes: Math.max(10, Math.round(lifts.reduce((sum, lift) => sum + (lift.accessory ? (lift.sets || 3) * ((lift.rest || 120) + 45) / 60 : 13), 0))), steps };
}
