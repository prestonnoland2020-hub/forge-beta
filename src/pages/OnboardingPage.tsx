import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthProvider';
import { useAdaptiveTraining } from '../features/training/AdaptiveTrainingProvider';
import { useProfileSetup, type AthleteSetup } from '../features/profile/ProfileSetupProvider';
import { saveProfile } from '../features/profile/profileService';
import { saveTrainingSplit } from '../features/splits/splitService';
import { useGoals } from '../features/goals/GoalsProvider';
import { type CreatedGoal } from '../components/GoalBuilder';
import { isProgrammableStrength, useTrainingLibrary, type LibraryExercise } from '../features/training/TrainingLibraryProvider';
import { canonicalLiftKey } from '../lib/liftAliases';
import { coreFirst, coreOnly, CORE_LIFTS, CORE_LIFT_LABELS, isWeightedBodyweight } from '../lib/coreLifts';
import { LEGAL } from '../lib/legal';
import { formatClock, normalizeGoalValue } from '../lib/goalInput';
import { success, tap, warning } from '../lib/haptics';
import { createNote, extractArea, saveNote } from '../features/training/athleteNotesService';
import { Icon } from '../components/Icon';
import { ForgeLoader } from '../components/ForgeLoader';
import { goalPath, OnboardingGoalPath } from '../components/OnboardingGoalPath';
import { calculateEstimatedOneRepMax, weightForReps } from '../lib/strength';
import { raceMiles } from '../lib/goalFeasibility';
import { coachBuilds, coachSplit, focusOf, goalSlots, guidedPrefsFor, splitFocusFor, toggleWant, wantsFromFocus, withRestDays, type GoalSlot, type GuidedStyle, type Want } from '../lib/onboardingPlan';
import { GUIDED_KEYS } from '../lib/guided/session';

/* ONE QUESTION A SCREEN. Setup was three dense screens — a form of six
   controls, the full goal builder, and a lift picker per day — headed by
   taglines nobody could parse. Now every screen asks one plain question, most
   answer with a single tap that moves on, and the only typing is a name and a
   target number.

   What Forge needs to write week one has not changed: a name, a focus, days a
   week, one goal, a split whose lifting days each name a movement, a runner's
   weekly miles, and the safety promise. So:

     name → what you want → who builds it → days → a goal each → your week

   WHAT YOU WANT IS PICK-ANY, AND IT COMES FIRST. "Coach me" used to end
   setup on the spot, so a coached athlete had no goal for the coach to work
   toward, and the goal path took exactly one focus. Now everyone says what
   they want (stronger, a body weight, faster — any of them), then who builds
   the workout, and each want gets its own short goal screen. A coached
   athlete also says what kind of training (gym, home, Pilates, hybrid), and
   the week is shaped for it (lib/onboardingPlan.ts).

   The goal screens are skipped when goals already exist (editing a profile),
   and running when the split has no cardio. Everything the builder offers
   beyond the common case — custom events, pace metrics, other lifts — is one
   tap away on Goals. */
type StepId = 'agree' | 'name' | 'wants' | 'mode' | 'style' | 'gear' | 'days' | `goal-${GoalSlot}` | `target-${GoalSlot}` | 'running' | 'numbers' | 'week' | 'ready';

const blank: AthleteSetup = {
  displayName: '', username: '', birthDate: '', units: 'Imperial', height: '', startingWeight: '', currentWeight: '',
  primaryFocus: 'Hybrid', strengthExperience: 'Intermediate', runningExperience: 'Recreational', trainingDays: 4,
  runningDays: 0, weeklyMileage: 0, longestRun: 0, strengthSessionMinutes: 60, cardioSessionMinutes: 45,
  combinedSessionMinutes: 75, scheduleStyle: 'Rolling cycle', equipment: '', environment: 'Mixed',
  splitSource: 'Recommended', splitDays: [], injuryConstraint: false, limitationNotes: '', wearableIntent: 'Connect later',
  profileVisibility: 'Private', acceptedSafety: false, completedAt: '',
};

/* Imperial for the US, Liberia and Myanmar; metric everywhere else. A guess
   the athlete can flip in one tap, not a question. */
const guessUnits = (): AthleteSetup['units'] => {
  try { return /-(US|LR|MM)$/i.test(navigator.language || '') ? 'Imperial' : 'Metric'; } catch { return 'Imperial'; }
};

/* Line icons drawn on a 24-unit grid in currentColor, so a selected card
   recolours its icon with the rest of it. */
const icon = (path: string) => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
const wantCards: Array<{ id: Want; label: string; copy: string; icon: ReactElement }> = [
  { id: 'strength', label: 'Get stronger', copy: 'Lift more, build muscle', icon: icon('M6 8v8M3 10v4M18 8v8M21 10v4M6 12h12') },
  { id: 'weight', label: 'Change my weight', copy: 'Lose or gain, steadily', icon: icon('M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM8.5 11a3.5 3.5 0 0 1 7 0M12 11l1.6-2.2') },
  { id: 'run', label: 'Run faster', copy: 'Train for a race or a time', icon: icon('M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2 2M10 2h4') },
  { id: 'fit', label: 'Just get fit', copy: 'A steady routine, no target', icon: icon('M13 2 4 14h7l-1 8 9-12h-7l1-8z') },
];
/* WHO BUILDS THE WORKOUT, and what each answer means in practice — said on
   the screen the moment it is picked, not discovered a week later. */
const modeCards: Array<{ id: 'coach' | 'goals'; label: string; copy: string; how: string[]; icon: ReactElement }> = [
  { id: 'coach', label: 'Build it for me', copy: 'A coach builds every workout and talks you through it.',
    how: ['Open Forge and press start.', 'Your coach shows each move and talks you through every set.', 'Say how each set felt. It sets your next weight and logs it for you.'],
    icon: icon('M3 18v-6a9 9 0 0 1 18 0v6M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z') },
  { id: 'goals', label: 'I know what I’m doing', copy: 'You run your own workout and log your top sets.',
    how: ['Train the way you already do.', 'Log one top set per lift: your heaviest set. No warm-ups, no filler exercises.', 'Forge sets the weight for next time and builds each week toward your goals.'],
    icon: icon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z') },
];
const styleCards: Array<{ id: GuidedStyle; label: string; copy: string }> = [
  { id: 'Gym', label: 'Gym', copy: 'Machines, barbells and dumbbells' },
  { id: 'Home', label: 'Home', copy: 'With whatever you have' },
  { id: 'Pilates', label: 'Pilates', copy: 'Mat work: core, control, low impact' },
  { id: 'Hybrid', label: 'Hybrid', copy: 'Gym and running together' },
];
const homeGear = ['Dumbbells', 'Kettlebell', 'Mat', 'Bench'];
const check = <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17l9-10" /></svg>;

/* The races a first goal is almost always one of. The distance decides the
   clock: anything a recreational runner finishes inside an hour is mm:ss. */
const races = [
  { name: '1 Mile Run', label: '1 mile', unit: 'mm:ss', placeholder: '7:30' },
  { name: '5K Run', label: '5K', unit: 'mm:ss', placeholder: '25:00' },
  { name: '10K Run', label: '10K', unit: 'mm:ss', placeholder: '52:00' },
  { name: 'Half Marathon', label: 'Half marathon', unit: 'hh:mm:ss', placeholder: '1:55:00' },
  { name: 'Marathon', label: 'Marathon', unit: 'hh:mm:ss', placeholder: '3:59:00' },
  { name: 'HYROX', label: 'HYROX', unit: 'hh:mm:ss', placeholder: '1:25:00' },
];
const hyroxDivisions = ["Women's Open", "Men's Open", "Women's Pro", "Men's Pro"];

/* Ranges, not a dial. Nobody knows their weekly mileage to the mile on day
   one, and the ramp only needs to know where to start. */
const mileageChoices = {
  Imperial: [['Not running yet', 0], ['Under 10 miles', 5], ['10–20 miles', 15], ['20–30 miles', 25], ['30+ miles', 35]],
  Metric: [['Not running yet', 0], ['Under 15 km', 8], ['15–30 km', 22], ['30–50 km', 40], ['50+ km', 55]],
} as const;

const weeksFromNow =(weeks: number) => { const date = new Date(); date.setDate(date.getDate() + weeks * 7); return date.toISOString().slice(0, 10); };
const goalWeeks = [8, 12, 16];

type SavedPlanDay = { name?: string; dayType?: string; muscles?: string[]; exercises?: string[] } & Record<string, unknown>;
const readSavedPlan = (): ({ name?: string; days?: SavedPlanDay[] } & Record<string, unknown>) | null => {
  try { return JSON.parse(localStorage.getItem('forge-training-plan-v1') || 'null'); } catch { return null; }
};
const planDayType = (value?: string): AthleteSetup['splitDays'][number]['type'] =>
  value === 'strength' ? 'Strength' : value === 'cardio' ? 'Cardio' : value === 'mixed' ? 'Mixed' : value === 'hyrox' ? 'Hyrox' : 'Rest';

export function starterSplit(focus: AthleteSetup['primaryFocus'], count: number): AthleteSetup['splitDays'] {
  const strength = [
    { name: 'Chest & Back', type: 'Strength' as const, muscles: ['Chest', 'Back'] },
    { name: 'Shoulders & Arms', type: 'Strength' as const, muscles: ['Shoulders', 'Biceps', 'Triceps'] },
    { name: 'Lower Body', type: 'Strength' as const, muscles: ['Quads', 'Hamstrings', 'Glutes'] },
  ];
  const endurance = [
    { name: 'Speed Run', type: 'Cardio' as const, muscles: [] },
    { name: 'Easy Run', type: 'Cardio' as const, muscles: [] },
    { name: 'Long Run', type: 'Cardio' as const, muscles: [] },
  ];
  /* Plain names. "Quality Cardio" meant nothing to a new runner; a hybrid's
     one running day is just "Run" because Forge decides what kind each week. */
  const source = focus === 'Strength' ? strength : focus === 'Endurance' ? endurance : [strength[0], { name: 'Run', type: 'Cardio' as const, muscles: [] }, strength[1], strength[2]];
  /* EVERY DAY GETS ITS OWN NAME. The plan matches days by name, so a 4-day
     strength split with "Chest & Back" twice was one day to the plan and two
     to the cursor. A repeat is numbered: Chest & Back, …, Chest & Back 2. */
  const training = Array.from({ length: Math.max(1, Math.min(7, count)) }, (_, index) => {
    const day = source[index % source.length];
    const repeat = Math.floor(index / source.length);
    return repeat ? { ...day, name: `${day.name} ${repeat + 1}` } : day;
  });
  /* "4 DAYS A WEEK" MEANS THREE DAYS OFF. The starter cycle was the training
     days alone, and Plan draws a cycle onto consecutive dates — so an athlete
     who chose 4 days saw six lifting days and a run in their first week. The
     rest days are part of the cycle, spread between the training days. */
  return withRestDays(training);
}

/* A REAL DAY, NOT ONE LIFT. A starter day used to get a single lift, so a
   new athlete's "Lower Body" was a deadlift and nothing else and their first
   job was building their own program. Now each day gets one staple lift per
   muscle it trains, up to three: Chest & Back is a bench and a row, Shoulders
   & Arms a press, a curl and a pushdown, Lower Body a squat and an RDL.

   The goal lift goes first, on the day it overlaps most (a deadlift goal goes
   to Lower Body, not Chest & Back for its one back muscle), and covers the
   muscles it trains. A repeat day ("Chest & Back 2") takes the second staple
   for each muscle so the week is not the same day twice. Names missing from
   the athlete's library are skipped. */
const STAPLES: Record<string, string[]> = {
  Chest: ['Bench Press', 'Incline Dumbbell Press'],
  Back: ['Barbell Row', 'Pull Ups', 'Lat Pulldown'],
  Shoulders: ['Overhead Press', 'Lateral Raise'],
  Biceps: ['Barbell Curl', 'Hammer Curl'],
  Triceps: ['Triceps Pushdown'],
  Quads: ['Back Squat', 'Hack Squat'],
  Hamstrings: ['Romanian Deadlift', 'Deadlift'],
};
const DAY_LIFT_CAP = 3;

export function defaultLifts(days: AthleteSetup['splitDays'], library: LibraryExercise[], goalLifts: string[]): Record<number, string[]> {
  const out: Record<number, string[]> = {};
  const byKey = new Map(library.map(exercise => [canonicalLiftKey(exercise.name), exercise]));
  const overlap = (exercise: LibraryExercise, muscles: string[]) => exercise.muscles.filter(muscle => muscles.includes(muscle)).length;
  /* Each goal lift's day: the lifting day it overlaps most, first on a tie. */
  const goalDay = new Map<number, LibraryExercise[]>();
  for (const name of goalLifts) {
    const exercise = byKey.get(canonicalLiftKey(name));
    if (!exercise) continue;
    let best = -1, bestScore = 0;
    days.forEach((day, index) => {
      if ((day.type !== 'Strength' && day.type !== 'Mixed') || day.exercises?.length) return;
      const score = (day.muscles || []).length ? overlap(exercise, day.muscles || []) : 0.5;
      if (score > bestScore) { best = index; bestScore = score; }
    });
    if (best >= 0 && !(goalDay.get(best) || []).some(item => item.name === exercise.name)) goalDay.set(best, [...(goalDay.get(best) || []), exercise]);
  }
  const seenName = new Map<string, number>();
  days.forEach((day, index) => {
    if (day.type !== 'Strength' && day.type !== 'Mixed') return;
    if (day.exercises?.length) { out[index] = [...day.exercises]; return; }
    const muscles = day.muscles || [];
    const base = day.name.replace(/\s+\d+$/, '');
    const repeat = seenName.get(base) || 0;
    seenName.set(base, repeat + 1);
    const chosen: LibraryExercise[] = [...(goalDay.get(index) || [])];
    const covered = new Set(chosen.flatMap(exercise => exercise.muscles));
    for (const muscle of muscles) {
      if (chosen.length >= DAY_LIFT_CAP) break;
      if (covered.has(muscle)) continue;
      const options = (STAPLES[muscle] || []).map(name => byKey.get(canonicalLiftKey(name))).filter((item): item is LibraryExercise => Boolean(item) && !chosen.includes(item!));
      const pick = options[repeat % Math.max(1, options.length)];
      if (!pick) continue;
      chosen.push(pick);
      /* A staple covers the muscle it was picked for, not everything it
         touches — a squat lists hamstrings, and Lower Body still gets its RDL. */
      covered.add(muscle);
    }
    /* Nothing matched (custom muscles, a trimmed library): the first core lift
       that fits, as before. */
    if (!chosen.length) {
      const fits = library.filter(exercise => !muscles.length || exercise.muscles.some(muscle => muscles.includes(muscle)));
      const used = new Set(Object.values(out).flat().map(canonicalLiftKey));
      const ordered = coreFirst(fits.map(exercise => exercise.name));
      const first = ordered.find(name => !used.has(canonicalLiftKey(name))) || ordered[0];
      out[index] = first ? [first] : [];
      return;
    }
    out[index] = chosen.map(exercise => exercise.name);
  });
  return out;
}

/* THE FORM READS THE PROFILE AND THE GOALS ONCE, on its first render, so it
   must not be mounted before both have arrived — which steps exist depends on
   whether this athlete already has a goal. */
export function OnboardingPage() {
  const { loading } = useProfileSetup();
  const { hydrated } = useGoals();
  if (loading || !hydrated) return <ForgeLoader label="Loading your training profile…"/>;
  return <OnboardingForm />;
}

function OnboardingForm() {
  const { user } = useAuth();
  const { setup, saveSetup } = useProfileSetup();
  const { goals, saveGoal } = useGoals();
  const { updateProfile } = useAdaptiveTraining();
  const navigate = useNavigate();
  const location = useLocation();
  const suggestedName = String(user?.user_metadata?.full_name || user?.email?.split('@')[0] || '');
  const needsGoal = Boolean((location.state as { needsGoal?: boolean } | null)?.needsGoal);
  const needsExercises = Boolean((location.state as { needsExercises?: boolean } | null)?.needsExercises);
  const isEditing = Boolean(setup?.completedAt);
  const editingFreely = isEditing && !needsGoal && !needsExercises;
  /* Decided once: a goal saved on the last screen must not make the goal
     screens vanish from under the progress bar mid-save. */
  const [askGoal] = useState(() => !goals.length);
  /* AND WHICH KINDS THEY ALREADY HAVE. Someone sent back through setup with
     a lift goal who now also wants a body weight is asked for the weight,
     not for nothing (one goal used to switch every goal screen off) and not
     for the lift again. */
  const [covered] = useState(() => ({ strength: goals.some(goal => goal.type === 'Strength'), run: goals.some(goal => goal.type === 'Endurance'), weight: goals.some(goal => goal.type === 'Body Composition'), any: goals.length > 0 }));

  /* THE SPLIT THEY SAVED IS THE ONE SHOWN. The Plan tab's copy holds each
     day's lifts; the profile's copy did not, so going through setup again
     reseeded every day with Forge's defaults and saved them over the
     athlete's own choices. */
  const [data, setData] = useState<AthleteSetup>(() => {
    const savedDays = readSavedPlan()?.days || [];
    const splitDays = savedDays.length ? savedDays.map(day => ({
      name: String(day.name || ''), type: planDayType(day.dayType), muscles: day.muscles || [], exercises: day.exercises || [],
    })) : setup?.splitDays;
    return { ...blank, units: guessUnits(), ...(setup || {}), ...(splitDays?.length ? { splitDays, trainingDays: splitDays.filter(day => day.type !== 'Rest').length || setup?.trainingDays || blank.trainingDays } : {}), ...(savedDays.length ? { splitSource: 'Custom' as const } : {}), displayName: setup?.displayName || suggestedName,
      /* An account from before wants existed said one focus; a coached one never said any. */
      wants: setup?.wants || (setup?.completedAt && setup.trainingMode !== 'coach' ? wantsFromFocus(setup.primaryFocus) : []) };
  });
  const set = <K extends keyof AthleteSetup>(key: K, value: AthleteSetup[K]) => { setError(''); setData(current => ({ ...current, [key]: value })); };
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  /* CONSENT IS ASKED FOR, NOT ASSUMED. The sign-in screen's "by continuing
     you agree" line is notice, not agreement — and the age gate it relied on
     was never asked at all. Washington's health-data law also wants consent to
     health data that is separate from accepting the terms, so it is its own
     box. Both are stamped with the policy version onto the athlete's settings,
     which sync to their account. */
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [healthConsent, setHealthConsent] = useState(false);

  /* THE GOAL IS HELD, NOT SAVED, until Enter Forge. Saving it on its own
     screen meant Back-and-change wrote a second goal; held here, the last
     answer is the only one that lands. */
  type GoalDraft = { exercise: string; target: string; current: string; date: string; pickDate: boolean; pullUpReps: boolean; division: string; goal: CreatedGoal | null };
  const [drafts, setDrafts] = useState<Record<GoalSlot, GoalDraft>>(() => {
    const blankDraft = (): GoalDraft => ({ exercise: '', target: '', current: '', date: weeksFromNow(12), pickDate: false, pullUpReps: true, division: '', goal: null });
    return { strength: blankDraft(), run: blankDraft(), weight: blankDraft(), any: blankDraft() };
  });

  const { exercises: libraryExercises } = useTrainingLibrary();
  const strengthLibrary = useMemo(() => libraryExercises.filter(exercise => exercise.enabled && isProgrammableStrength(exercise)), [libraryExercises]);
  const liftChoices = useMemo(() => {
    const names = coreOnly(strengthLibrary.map(exercise => exercise.name));
    return names.length ? names : [...CORE_LIFTS];
  }, [strengthLibrary]);
  /* WHAT THEY WANT, WHO BUILDS IT, WHAT KIND. The three answers everything
     below is shaped by. */
  const wants: Want[] = data.wants || [];
  const guided = data.trainingMode === 'coach';
  const style = data.guidedStyle;
  /* Home and Pilates: the coach builds each day, so no day carries lifts. */
  const offPlan = coachBuilds(guided, style);
  const [gear, setGear] = useState<string[]>([]);
  const wantsKey = wants.join();
  const plannedDays = useMemo(() => data.splitDays?.length ? data.splitDays
    : offPlan ? coachSplit(style as 'Home' | 'Pilates', data.trainingDays, wants.includes('run'))
    : starterSplit(splitFocusFor(wants, guided, style), data.trainingDays), [data.splitDays, wantsKey, guided, style, offPlan, data.trainingDays]); // eslint-disable-line react-hooks/exhaustive-deps
  /* One goal is asked per want (lib/onboardingPlan.ts). */
  /* Editing a profile asks for no new goals unless there are none at all. */
  const slots = useMemo(() => isEditing ? (askGoal ? goalSlots(wants, guided, style) : []) : goalSlots(wants, guided, style).filter(slot => !covered[slot]), [covered, askGoal, isEditing, wantsKey, guided, style]); // eslint-disable-line react-hooks/exhaustive-deps
  const runningPlanned = plannedDays.some(day => /Cardio|Mixed/i.test(day.type));
  /* A runner with no lifting day is not asked what they can bench. */
  const liftingPlanned = plannedDays.some(day => /Strength|Mixed/i.test(day.type));
  const plannedCardioDays = plannedDays.filter(day => /Cardio|Mixed/i.test(day.type)).length;

  const massUnit = data.units === 'Metric' ? 'kg' : 'lb';
  const goalSteps = slots.flatMap(slot => slot === 'weight' ? ['target-weight'] : [`goal-${slot}`, `target-${slot}`]) as StepId[];
  /* A new coached athlete has no week of lifts to check: the coach builds
     it, so setup ends on a short "you're set" instead. */
  const steps = useMemo<StepId[]>(() => [
    ...(isEditing ? [] : ['agree'] as StepId[]),
    'name', 'wants',
    ...(isEditing ? [] : ['mode'] as StepId[]),
    ...(!isEditing && guided ? ['style', ...(style === 'Home' ? ['gear'] : [])] as StepId[] : []),
    'days',
    ...goalSteps,
    ...(runningPlanned ? ['running'] as StepId[] : []),
    ...(isEditing ? ['week'] : guided ? ['ready'] : ['numbers', 'week']) as StepId[],
  ], [goalSteps.join(), runningPlanned, isEditing, guided, style]); // eslint-disable-line react-hooks/exhaustive-deps
  const [stepId, setStepId] = useState<StepId>(needsExercises ? 'week' : needsGoal && askGoal ? (goalSteps[0] || 'wants') : isEditing ? 'name' : 'agree');
  const stepIndex = Math.max(0, steps.indexOf(stepId));
  /* THE STEPS AS THEY ARE NOW, not as they were when the tap landed. An
     answer can change which screens follow (Build it for me adds "what
     kind"), and the move happens a beat after the tap. */
  const stepsRef = useRef(steps); stepsRef.current = steps;
  const stepIdRef = useRef(stepId); stepIdRef.current = stepId;
  /* Forward slides in from the right, Back from the left — the direction a
     navigation stack moves, so the screen goes where the finger expects. */
  const [direction, setDirection] = useState<'forward' | 'back'>('forward');
  const goTo = (id: StepId, way: 'forward' | 'back' = 'forward') => { setError(''); setDirection(way); setStepId(id); window.scrollTo(0, 0); };
  const go = (offset: number) => { const list = stepsRef.current; const at = Math.max(0, list.indexOf(stepIdRef.current)); goTo(list[Math.min(list.length - 1, Math.max(0, at + offset))], offset < 0 ? 'back' : 'forward'); };

  /* THE GOAL ON SCREEN. Each want has its own draft; a goal screen reads and
     writes the one it is for. Off the goal screens (starting numbers, the
     week) "the goal" is the lift goal, which is what those screens use. */
  const stepSlot = (/^(?:goal|target)-(.+)$/.exec(stepId)?.[1] || null) as GoalSlot | null;
  const slotInfo = (slot: GoalSlot) => {
    const draft = drafts[slot];
    const slotRace = races.find(item => item.name === draft.exercise);
    const kind: 'lift' | 'race' | 'weight' = slot === 'weight' ? 'weight' : slotRace ? 'race' : 'lift';
    const unit = kind === 'race' ? slotRace!.unit : kind === 'lift' && isWeightedBodyweight(draft.exercise) && draft.pullUpReps ? 'reps' : massUnit;
    return { draft, race: slotRace, kind, unit };
  };
  const liftSlot = slots.find(slot => slotInfo(slot).kind === 'lift' && Boolean(drafts[slot].exercise)) || null;
  const viewSlot: GoalSlot = stepSlot || liftSlot || slots[0] || 'any';
  const { draft: viewDraft, race, kind: goalKind, unit: goalUnit } = slotInfo(viewSlot);
  const patchGoal = (changes: Partial<GoalDraft>) => setDrafts(current => ({ ...current, [viewSlot]: { ...current[viewSlot], ...changes } }));
  const { exercise: goalExercise, target: goalTarget, current: goalCurrent, date: goalDate, pickDate, pullUpReps, division, goal: pendingGoal } = viewDraft;
  const setGoalExercise = (exercise: string) => patchGoal({ exercise });
  const setGoalTarget = (target: string) => patchGoal({ target });
  const setGoalCurrent = (current: string) => patchGoal({ current });
  const setGoalDate = (date: string) => patchGoal({ date });
  const setPickDate = (value: boolean) => patchGoal({ pickDate: value });
  const setPullUpReps = (value: boolean) => patchGoal({ pullUpReps: value });
  const setDivision = (value: string) => patchGoal({ division: value });
  const setPendingGoal = (goal: CreatedGoal | null) => patchGoal({ goal });
  /* Every goal set in setup, in the order it was asked. */
  const pendingGoals = slots.map(slot => drafts[slot].goal).filter((goal): goal is CreatedGoal => Boolean(goal));
  const racePicked = slots.some(slot => slotInfo(slot).kind === 'race');
  const goalMetric = goalKind === 'race' ? 'Finish time' : goalKind === 'weight' ? 'Body weight' : 'Real 1RM';
  /* A tap answers and moves on — with a beat in between, so the athlete sees
     the check land on what they pressed before it slides away. */
  const [advancing, setAdvancing] = useState(false);
  const tapThen = (apply: () => void) => {
    if (advancing) return;
    tap(); apply(); setAdvancing(true);
    window.setTimeout(() => { setAdvancing(false); go(1); }, 240);
  };
  const fail = (message: string) => { warning(); setError(message); };

  const pendingGoalLift = liftSlot ? [drafts[liftSlot].exercise] : [];
  const goalLiftKeys = new Set([...goals.map(goal => goal.exercise ? String(goal.exercise) : ''), ...pendingGoalLift].filter(Boolean).map(canonicalLiftKey));

  /* The mapping is filled the first time the week is shown — after the goal
     is chosen, so the goal lift takes its day. Keyed by the split shape and
     the goal, so a changed focus, day count or lift reseeds. */
  const [dayExercises, setDayExercises] = useState<Record<number, string[]>>({});
  const [seededFor, setSeededFor] = useState('');
  const seedKey = `${plannedDays.map(day => `${day.name}:${day.type}`).join('|')}#${pendingGoalLift.join()}`;
  if (stepId === 'week' && seededFor !== seedKey) {
    setSeededFor(seedKey);
    setDayExercises(offPlan ? {} : defaultLifts(plannedDays, strengthLibrary, [...goals.filter(goal => goal.type === 'Strength' && goal.exercise).map(goal => String(goal.exercise)), ...pendingGoalLift]));
  }
  const [openDay, setOpenDay] = useState(-1);
  const [allLiftsFor, setAllLiftsFor] = useState(-1);
  const toggleDayExercise = (index: number, name: string) => {
    setError('');
    setDayExercises(current => {
      const list = current[index] || [];
      return { ...current, [index]: list.includes(name) ? list.filter(item => item !== name) : [...list, name] };
    });
  };
  const optionsForDay = (index: number) => {
    const muscles = plannedDays[index]?.muscles || [];
    const chosen = dayExercises[index] || [];
    const options = strengthLibrary.filter(exercise => chosen.includes(exercise.name) || goalLiftKeys.has(canonicalLiftKey(exercise.name)) || !muscles.length || exercise.muscles.some(muscle => muscles.includes(muscle)));
    return coreFirst(options.map(item => item.name)).map(name => options.find(item => item.name === name)!).filter(Boolean);
  };
  const strengthDayIndexes = offPlan ? [] : plannedDays.map((day, index) => ({ day, index })).filter(item => item.day.type === 'Strength' || item.day.type === 'Mixed');
  const unmappedDays = strengthDayIndexes.filter(item => !(dayExercises[item.index] || []).length);

  /* The same goal the builder writes, field for field, so Goals, the plan and
     the coach read it exactly as they read one made there. */
  const buildGoal = (target: string, current: string): CreatedGoal => {
    const label = CORE_LIFT_LABELS[goalExercise] || goalExercise;
    const common = { target: `${target} ${goalUnit}`, date: goalDate, metric: goalMetric, current, unit: goalUnit, trackingSource: 'Workout history', checkInFrequency: 'Automatic', reminderEnabled: false };
    if (goalKind === 'race') return { ...common, type: 'Endurance', title: `${goalExercise} · ${target} ${goalUnit}`, connection: 'Cardio only', exercise: goalExercise, eventTemplate: goalExercise === 'HYROX' ? 'hyrox-standard' : undefined, eventDivision: goalExercise === 'HYROX' ? division : undefined };
    if (goalKind === 'weight') return { ...common, type: 'Body Composition', title: `${target} ${goalUnit} body-weight goal`, connection: 'No fixed day', exercise: '' };
    return { ...common, type: 'Strength', title: `${target} ${goalUnit} ${label}`, connection: 'No fixed day', exercise: goalExercise };
  };

  /* DAY ONE GETS NUMBERS. Without any, every load on Today read "Find your
     weight" and every goal "No data yet" until a week of logging. Most lifters
     can say "about 185 for 5"; that is enough to write the first week, and the
     first logged set of each lift replaces it (lib/startingNumbers.ts). Every
     field is optional. */
  const numberLifts = useMemo(() => {
    const seen = new Set<string>();
    return [...pendingGoalLift, 'Bench Press', 'Back Squat', 'Deadlift']
      .filter(lift => !isWeightedBodyweight(lift))
      .filter(lift => { const key = canonicalLiftKey(lift); if (seen.has(key)) return false; seen.add(key); return true; });
  }, [pendingGoalLift.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  /* NOTHING IS FILLED IN FOR THEM. Reps used to show a 5 that read as an
     answer, and saved as one. The examples are pale placeholders, matched to
     the athlete where setup knows enough; a row is used only when both its
     numbers are typed, and a lift can be taken off the screen with its ✕. */
  const [startNums, setStartNums] = useState<Record<string, { weight: string; reps: string }>>({});
  const [removedLifts, setRemovedLifts] = useState<string[]>([]);
  const numberFor = (lift: string) => startNums[lift] || (goalKind === 'lift' && lift === goalExercise && goalCurrent ? { weight: goalCurrent, reps: '1' } : { weight: '', reps: '' });
  const setNumber = (lift: string, field: 'weight' | 'reps', value: string) => { setError(''); setStartNums(current => ({ ...current, [lift]: { ...numberFor(lift), [field]: value.replace(field === 'reps' ? /\D/g : /[^\d.]/g, '') } })); };
  const removeLift = (lift: string) => { tap(); setError(''); setRemovedLifts(current => [...current, lift]); setStartNums(current => ({ ...current, [lift]: { weight: '', reps: '' } })); };
  const shownLifts = numberLifts.filter(lift => !removedLifts.includes(lift));
  const EXAMPLES: Record<string, Record<string, number>> = {
    Female: { 'Bench Press': 95, 'Back Squat': 135, Deadlift: 155 },
    Male: { 'Bench Press': 185, 'Back Squat': 225, Deadlift: 275 },
    Unspecified: { 'Bench Press': 135, 'Back Squat': 185, Deadlift: 225 },
  };
  const exampleFor = (lift: string) => {
    const pounds = EXAMPLES[data.sex || 'Unspecified'][lift] || EXAMPLES[data.sex || 'Unspecified']['Back Squat'];
    return String(data.units === 'Metric' ? Math.round(pounds / 2.2046 / 2.5) * 2.5 : pounds);
  };
  const startingList = shownLifts.map(lift => ({ lift, weight: Number(numberFor(lift).weight), reps: Number(numberFor(lift).reps.trim() || '5') }))
    .filter(item => item.weight > 0 && item.weight <= 1500 && item.reps >= 1 && item.reps <= 20);
  /* WHAT A TOP SET IS WORTH, AS THEY TYPE IT. One heavy set is enough to
     estimate a max, and the max is what every later weight is written from;
     showing the estimate and what it means at other reps is the explanation. */
  const plate = data.units === 'Metric' ? 2.5 : 5;
  /* REPS DEFAULT TO THE 5 THE FIELD SHOWS. Testers typed a weight, left reps
     on its grey "5", and were stopped with an error -- 21 of 55 tripped on
     these fields. A weight with no reps now reads as a set of five. */
  const repsOrDefault = (reps: string) => reps.trim() || '5';
  const maxFor = (lift: string) => { const value = numberFor(lift); return value.weight.trim() ? calculateEstimatedOneRepMax(Number(value.weight), Number(repsOrDefault(value.reps))) || 0 : 0; };
  const atReps = (max: number, reps: number) => Math.round(weightForReps(max, reps) / plate) * plate;
  const goalLiftMax = goalKind === 'lift' && goalUnit !== 'reps' ? maxFor(goalExercise) : 0;
  const halfFilled = shownLifts.filter(lift => { const value = numberFor(lift); return !value.weight.trim() && Boolean(value.reps.trim()); });
  const submitNumbers = () => {
    if (halfFilled.length) return fail(`Add a weight for ${CORE_LIFT_LABELS[halfFilled[0]] || halfFilled[0]}, or tap ✕ to skip it.`);
    shownLifts.forEach(lift => { const value = numberFor(lift); if (value.weight.trim() && !value.reps.trim()) setNumber(lift, 'reps', '5'); });
    tap(); go(1);
  };
  /* A HYROX athlete who said Female or Male gets that Open division
     suggested; they can still pick Pro. */
  useEffect(() => {
    if (goalExercise === 'HYROX' && !division && (data.sex === 'Female' || data.sex === 'Male')) setDivision(data.sex === 'Female' ? "Women's Open" : "Men's Open");
  }, [goalExercise, data.sex, division]);
  /* A runner with a watch full of history should not start from zero either:
     the connection lives in Profile, so the end of setup takes them straight to it. */
  const [importStrava, setImportStrava] = useState(false);

  /* The split is reshaped when the answer changes what the week is — on
     Continue, not on every tap, so trying a card and untapping it does not
     throw away a split someone built. */
  const submitWants = () => {
    if (!wants.length) return fail('Pick at least one.');
    const focus = focusOf(wants);
    if (focus !== data.primaryFocus || !isEditing) { set('primaryFocus', focus); if (focus !== data.primaryFocus) set('splitDays', []); }
    tap(); go(1);
  };
  /* A coached athlete can leave a goal for later: the coach needs none to
     build a workout, and a beginner may not know a number yet. */
  const skipGoal = () => {
    if (!stepSlot) return;
    tap(); patchGoal({ goal: null, target: '', current: '' });
    const list = stepsRef.current;
    goTo(list[Math.min(list.length - 1, list.indexOf(`target-${stepSlot}`) + 1)]);
  };
  const skipLink = guided ? <button type="button" className="text-button ob-skip" onClick={skipGoal}>Not sure yet? Skip, you can set one later</button> : null;

  const submitName = () => {
    if (!data.displayName.trim()) return fail('Enter your name.');
    if (tooYoung) return fail('Forge is for adults 18 and over.');
    if (!ageReady) return fail('Enter your birthday.');
    go(1);
  };
  const submitTarget = () => {
    if (goalKind !== 'weight' && !goalExercise) return fail('Pick a goal first.');
    if (goalExercise === 'HYROX' && !division) return fail('Pick your HYROX division.');
    if (!goalTarget.trim()) return fail('Enter your target to continue.');
    const target = normalizeGoalValue(goalTarget, goalUnit, goalMetric);
    if (!target.ok) return fail(target.message);
    let current = '';
    if (goalCurrent.trim()) {
      const checked = normalizeGoalValue(goalCurrent, goalUnit, goalMetric);
      if (!checked.ok) return fail(`Right now: ${checked.message}`);
      current = checked.value;
    }
    if (goalKind === 'weight') {
      const weight = Number(target.value);
      if (weight < 40 || weight > 1500) return fail(`Enter a weight between 40 and 1500 ${massUnit}.`);
      if (current) set('currentWeight', current);
    }
    setGoalTarget(target.value); setGoalCurrent(current);
    setPendingGoal(buildGoal(target.value, current));
    go(1);
  };

  const finish = async () => {
    const coachMode = guided;
    /* Agreements live on the first screen; anyone who reached the end
       without them (a deep link into the week) is sent back to tick them. */
    if (!isEditing && (!agreedTerms || !healthConsent || !data.acceptedSafety)) { setDirection('back'); setStepId('agree'); return fail('Tick the three boxes to start.'); }
    /* THE GATE. Nothing below this line runs without a goal — not the profile
       write that sets onboarding_completed, and not saveSetup. */
    if (!coachMode && !goals.length && !pendingGoals.length) return fail('Set a goal first. Forge builds the plan around it.');
    /* A new coached athlete never sees the week screen, so she takes Forge's
       picks as they are, with her goal lift on its day. Home and Pilates days
       carry no lifts: the coach builds those. */
    const lifts = offPlan ? {} : coachMode && !Object.keys(dayExercises).length ? defaultLifts(plannedDays, strengthLibrary, pendingGoalLift) : dayExercises;
    if (!coachMode && unmappedDays.length) return fail(`Pick at least one lift for ${unmappedDays.map(item => item.day.name).join(', ')}.`);
    const weight = Number(data.currentWeight);
    const weightGiven = Boolean(String(data.currentWeight || '').trim()) && Number.isFinite(weight) && weight > 0;
    setSaving(true); setError('');
    const requested = (data.username || data.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '')).slice(0, 18);
    const splitDays = plannedDays.map((day, index) => ({ ...day, exercises: lifts[index] || [] }));
    try {
      /* THE SPLIT IS WRITTEN FIRST; the irreversible onboarding flag goes last,
         so a failure here is only ever a retry. */
      const existing = readSavedPlan();
      const splitName = existing?.name || (data.splitSource === 'Custom' ? 'My training split' : 'Forge starter split');
      await saveTrainingSplit(splitName, splitDays.map((day, index) => ({
        position: index + 1, name: day.name, muscleGroups: day.muscles || [], goalLifts: day.exercises || [],
        cardioTypes: day.type === 'Hyrox' ? ['HYROX'] : day.type === 'Cardio' || day.type === 'Mixed' ? ['Forge'] : [],
      })));
      try {
        /* A day keeps its weekday, cardio and recovery by name, so a day
           moved or dropped in setup does not take another day's settings. */
        const days = splitDays.map((day, index) => {
          const previous = (existing?.days?.find(item => item.name === day.name) || (existing?.days?.length === splitDays.length ? existing.days[index] : undefined)) as Record<string, unknown> | undefined;
          const dayType = day.type.toLowerCase();
          return {
            name: day.name, weekday: (previous?.weekday as string) || ['MON','TUE','WED','THU','FRI','SAT','SUN'][index % 7],
            dayType, muscles: day.muscles || [], exercises: day.exercises || [],
            cardioPolicy: dayType === 'rest' ? 'none' : (previous?.cardioPolicy as string) || 'forge',
            cardio: (previous?.cardio as unknown[]) || [], recoveryStyle: (previous?.recoveryStyle as string) || 'Full rest',
            strengthDuration: String(data.strengthSessionMinutes || 60), maxDuration: String(data.strengthSessionMinutes || 60),
          };
        });
        localStorage.setItem('forge-training-plan-v1', JSON.stringify({ ...(existing || {}), name: splitName, rhythm: data.scheduleStyle === 'Weekly schedule' ? 'weekly' : 'rolling', days }));
      } catch { /* the account copy is the one that matters */ }
      const username = await saveProfile({
        username: requested.length >= 3 ? requested : `athlete${(user?.id || '').replace(/[^a-z0-9]/g, '').slice(0, 6) || 'fit'}`,
        displayName: data.displayName, birthDate: data.birthDate || null, heightCm: null,
        startingWeight: null, currentWeight: weightGiven ? weight : null,
        unitSystem: data.units === 'Metric' ? 'metric' : 'imperial', experienceLevel: 'intermediate',
        primaryGoal: wants.includes('strength') && !wants.includes('run') ? 'strength' : wants.includes('run') && !wants.includes('strength') ? 'endurance' : wants.includes('weight') && wants.length === 1 ? 'weight_change' : data.primaryFocus === 'Strength' && !wants.length ? 'strength' : data.primaryFocus === 'Endurance' && !wants.length ? 'endurance' : data.primaryFocus === 'Body composition' && !wants.length ? 'weight_change' : 'general_fitness',
        equipment: [], preferredTrainingDays: Array.from({ length: data.trainingDays }, (_, index) => index),
      });
      /* A runner's days default to the cardio days in the split. Never more
         days than they train. */
      const runningDays = Math.min(data.trainingDays, data.runningDays || plannedCardioDays || 0);
      const completed = { ...data, primaryFocus: focusOf(wants.length ? wants : wantsFromFocus(data.primaryFocus)), ...(isEditing ? {} : { trainingMode: coachMode ? 'coach' as const : 'goals' as const }), username, runningDays, splitDays, splitSource: data.splitSource || 'Recommended', acceptedSafety: true, completedAt: new Date().toISOString(),
        ...(startingList.length ? { startingNumbers: startingList } : {}),
        ...(isEditing ? {} : { acceptedTermsAt: new Date().toISOString(), healthConsentAt: new Date().toISOString(), consentVersion: LEGAL.version }) };
      /* The goal lands after every await, so a failed save above can be
         retried without writing it twice. */
      pendingGoals.forEach(goal => saveGoal(goal, null));
      /* The coach's own setup, from the same answers, so Guided does not ask again. */
      if (coachMode && !isEditing && style) { try { localStorage.setItem(GUIDED_KEYS.prefs, JSON.stringify(guidedPrefsFor(style, gear, wants))); } catch { /* per device */ } }
      saveSetup(completed);
      updateProfile({ runningDays, injuryConstraint: data.injuryConstraint });
      /* "WHAT SHOULD FORGE AVOID?" GOES INTO THE BODY LOG, where the daily
         engine reads it — it used to reach only the circuit builder's prompt. */
      if (data.injuryConstraint && data.limitationNotes.trim() && !isEditing) void saveNote(createNote('injury', data.limitationNotes.trim(), extractArea(data.limitationNotes)));
      const from = (location.state as { from?: string } | null)?.from;
      success();
      /* Setup is done: the 7-day Pro trial can start (BillingProvider asks the server). */
      if (!isEditing) window.dispatchEvent(new Event('forge:onboarded'));
      /* Today, with the coach in charge: her day from the plan, or the coach's pick. */
      if (coachMode && !isEditing) { try { localStorage.setItem('forge-today-mode', 'coach'); } catch { /* fine */ } navigate('/', { replace: true }); return; }
      navigate(importStrava && !isEditing ? '/profile?view=connections' : from && from !== '/onboarding' ? from : isEditing ? '/profile' : '/', { replace: true });
    } catch (reason) {
      fail(reason instanceof Error ? reason.message : 'Your profile could not be saved. Please try again.'); setSaving(false);
    }
  };

  /* EVERY TOGGLE ANSWERS UNDER THE THUMB, not only the ones that move on. */
  const toggle = (apply: () => void) => () => { tap(); setError(''); apply(); };
  const unitToggle = <div className="ob-units" role="radiogroup" aria-label="Units">{(['Imperial', 'Metric'] as const).map(item =>
    <button type="button" role="radio" aria-checked={data.units === item} className={data.units === item ? 'active' : ''} onClick={toggle(() => set('units', item))} key={item}>{item === 'Imperial' ? (goalKind === 'race' || stepId === 'running' ? 'Miles' : 'lb') : (goalKind === 'race' || stepId === 'running' ? 'Km' : 'kg')}</button>)}</div>;
  const chip = (key: string, label: string, active: boolean, onClick: () => void) =>
    <button type="button" key={key} className={active ? 'active' : ''} aria-pressed={active} onClick={onClick}>{active && <span className="ob-chip-check">{check}</span>}{label}</button>;

  /* ADULTS ONLY (launch audit, Dec 11). The privacy policy says Forge is for
     18 and over; sign-up now asks for a birthday and stops anyone younger.
     Someone already set up and editing is not asked again. */
  const age = (() => { if (!data.birthDate) return null; const born = new Date(`${data.birthDate}T12:00:00`); if (Number.isNaN(born.getTime())) return null; const now = new Date(); let years = now.getFullYear() - born.getFullYear(); if (now.getMonth() < born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() < born.getDate())) years -= 1; return years; })();
  const ageNeeded = !isEditing;
  const tooYoung = ageNeeded && age !== null && age < 18;
  const ageReady = !ageNeeded || (age !== null && age >= 18 && age <= 110);
  const nameReady = Boolean(data.displayName.trim()) && ageReady;
  const targetReady = Boolean(goalTarget.trim()) && (goalExercise !== 'HYROX' || Boolean(division));
  const safetyNeeded = !isEditing && (!data.acceptedSafety || !agreedTerms || !healthConsent);
  const missingAgreements = isEditing ? 0 : [agreedTerms, healthConsent, data.acceptedSafety].filter(value => !value).length;
  const showMissingAgreement = () => {
    tap();
    const box = document.querySelector<HTMLElement>('.ob-screen .setup-check.required:not(.done)');
    if (!box) return;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    box.classList.remove('nudge'); void box.offsetWidth; box.classList.add('nudge');
  };
  const STEP_FORM = 'ob-step-form';
  const agreements = <>
          {!isEditing && <label className={agreedTerms ? 'setup-check required done' : 'setup-check required'}><input type="checkbox" checked={agreedTerms} onChange={event => { tap(); setError(''); setAgreedTerms(event.target.checked); }} /><span><strong>I’m 18 or older and I agree to the Terms of Use and Privacy Policy.</strong><small><a className="text-button" href="#/legal/terms" target="_blank" rel="noreferrer">Read the Terms</a> · <a className="text-button" href="#/legal/privacy" target="_blank" rel="noreferrer">Read the Privacy Policy</a></small></span></label>}
          {!isEditing && <label className={healthConsent ? 'setup-check required done' : 'setup-check required'}><input type="checkbox" checked={healthConsent} onChange={event => { tap(); setError(''); setHealthConsent(event.target.checked); }} /><span><strong>I consent to Forge using the health information I record — body weight, check-ins and injury notes — to build and adjust my training.</strong><small>Never sold, never used for ads. Withdraw any time by deleting it. <a className="text-button" href="#/legal/health" target="_blank" rel="noreferrer">Consumer Health Data Notice</a></small></span></label>}
          {!isEditing && <label className={data.acceptedSafety ? 'setup-check safety required done' : 'setup-check safety required'}><input type="checkbox" checked={data.acceptedSafety} onChange={event => { tap(); set('acceptedSafety', event.target.checked); }} /><span><strong>I understand Forge is training guidance, not medical advice, and I’ll stop and report any pain.</strong><small><button type="button" className="text-button" onClick={() => setSafetyOpen(value => !value)}>{safetyOpen ? 'Hide details' : 'Read details'}</button></small></span></label>}
          {safetyOpen && <div className="disclaimer-copy">
            <p><strong>Forge is a training log and coaching tool, not a medical service.</strong> Its recommendations are generated from the workouts you record; they are general fitness guidance and never medical advice, diagnosis, or treatment.</p>
            <p>Strength and endurance training carry real risk. Check with a physician before starting or changing a program — especially with a heart condition, injury, chronic illness, or during pregnancy. Stop any exercise that causes pain, dizziness, or unusual shortness of breath.</p>
            <p>You are responsible for choosing loads, paces, and movements that are safe for you. Tell Forge about pain, injury, or unusual fatigue in Ask Forge so training can work around it — and see a professional when something does not resolve.</p>
          </div>}
  </>;

  /* Each screen is a body and, where something has to be confirmed rather
     than tapped, an action pinned to the bottom — where the thumb already is,
     and above the keyboard while one is open. */
  const stepKind = stepId.split('-')[0] as 'agree' | 'name' | 'wants' | 'mode' | 'style' | 'gear' | 'days' | 'goal' | 'target' | 'running' | 'numbers' | 'week' | 'ready';
  /* The injury note sits on the last screen, whichever one that is. */
  const injuryNote = <>
          {/* OPTIONAL, AND SAYS SO. Testers read "tick the boxes" and ticked this
              one too -- it looked exactly like the three required agreements. */}
          <p className="ob-check-group">Optional</p>
          <label className="setup-check optional"><input type="checkbox" checked={data.injuryConstraint} onChange={event => { tap(); set('injuryConstraint', event.target.checked); }} /><span><strong>I have an injury or limitation</strong><small>Forge will train around it.</small></span></label>
          {data.injuryConstraint && <label className="ob-optional">What should Forge avoid?<textarea className="ob-input small" rows={3} value={data.limitationNotes} onChange={event => set('limitationNotes', event.target.value)} placeholder="e.g. no running on my left knee, no overhead pressing" /></label>}
  </>;
  /* A goal the way a person would say it; the stored title is the builder's
     ("5K Run · 24:30 mm:ss") so Goals reads it the same. */
  const goalLine = (slot: GoalSlot) => { const info = slotInfo(slot); const goal = info.draft.goal; return !goal ? '' : info.kind === 'race' ? `${info.race!.label} in ${info.draft.target}` : info.kind === 'weight' ? `Reach ${info.draft.target} ${info.unit}` : goal.title; };
  const goalDay = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const screen: { body: ReactElement; action?: ReactElement } = (() => {
    switch (stepKind) {
      /* THE AGREEMENTS COME FIRST, ON THEIR OWN SCREEN. They used to sit
         under the week on the last screen, below the fold, with Enter Forge
         greyed out above them — it looked broken. Here they are the whole
         screen, so there is nothing else to look at. */
      case 'agree': return {
        body: <>
          <h1>Before we start</h1>
          <p className="ob-lead">Three quick things. Forge needs all three to build your training.</p>
          {agreements}
        </>,
        action: <>
          {safetyNeeded && !error && <p className="ob-action-hint">{missingAgreements === 1 ? 'Tick 1 more box to continue' : `Tick ${missingAgreements} more boxes to continue`}</p>}
          <button className={safetyNeeded ? 'button ob-next waiting' : 'button ob-next'} onClick={() => { if (safetyNeeded) { showMissingAgreement(); return; } tap(); go(1); }}>Continue</button>
        </>,
      };
      case 'name': return {
        body: <>
          <h1>What should we call you?</h1>
          <form id={STEP_FORM} className="ob-form" onSubmit={event => { event.preventDefault(); submitName(); }}>
            <input className="ob-input" autoFocus autoComplete="given-name" autoCapitalize="words" enterKeyHint="next" value={data.displayName} onChange={event => set('displayName', event.target.value)} placeholder="First name" aria-label="Your name" />
            {ageNeeded && <label className="ob-birthday"><span>Birthday</span><input className="ob-input" type="date" autoComplete="bday" max={new Date().toISOString().slice(0, 10)} value={data.birthDate} onChange={event => set('birthDate', event.target.value)} aria-label="Birthday" /></label>}
          </form>
          {tooYoung && <p className="ob-age-stop" role="alert">Forge is for adults 18 and over, so we can’t set up an account for you yet.</p>}
          {/* Optional. It tailors example numbers, the HYROX division and how the coach talks about women's health. */}
          <h2 className="ob-group">You are</h2>
          <div className="ob-chips" role="radiogroup" aria-label="Sex">
            {([['Female', 'Female'], ['Male', 'Male'], ['Unspecified', 'Prefer not to say']] as const).map(([value, label]) => chip(value, label, data.sex === value, toggle(() => set('sex', value))))}
          </div>
        </>,
        action: <button className="button ob-next" type="submit" form={STEP_FORM} disabled={!nameReady} onClick={() => nameReady && tap()}>Continue</button>,
      };
      case 'wants': return {
        body: <>
          <h1>What do you want?</h1>
          <p className="ob-lead">Pick all that apply.</p>
          <div className="ob-cards" role="group" aria-label="What you want">{wantCards.map(card => {
            const active = wants.includes(card.id);
            return <button type="button" role="checkbox" aria-checked={active} key={card.id} className={active ? 'ob-card active' : 'ob-card'}
              onClick={toggle(() => set('wants', toggleWant(wants, card.id)))}>
              <span className="ob-card-icon">{card.icon}</span>
              <span className="ob-card-text"><strong>{card.label}</strong><small>{card.copy}</small></span>
              <span className="ob-radio ob-tickbox">{active && check}</span>
            </button>;
          })}</div>
        </>,
        action: <button className="button ob-next" disabled={!wants.length} onClick={submitWants}>Continue</button>,
      };
      case 'mode': return {
        body: <>
          <h1>Who builds your workouts?</h1>
          <p className="ob-lead">You can switch any time from the Today screen.</p>
          <div className="ob-cards" role="radiogroup" aria-label="Who builds your workouts">{modeCards.map(card => {
            const active = data.trainingMode === card.id;
            return <div className="ob-mode" key={card.id}>
              <button type="button" role="radio" aria-checked={active} className={active ? 'ob-card active' : 'ob-card'}
                onClick={toggle(() => { if (data.trainingMode !== card.id) { set('trainingMode', card.id); set('splitDays', []); } })}>
                <span className="ob-card-icon">{card.icon}</span>
                <span className="ob-card-text"><strong>{card.label}</strong><small>{card.copy}</small></span>
                <span className="ob-radio">{active && check}</span>
              </button>
              {/* What the answer means, the moment it is picked. */}
              {active && <ol className="ob-how" aria-label={`How ${card.label} works`}>{card.how.map(line => <li key={line}>{line}</li>)}</ol>}
            </div>;
          })}</div>
        </>,
        action: <button className="button ob-next" disabled={!data.trainingMode} onClick={() => { tap(); go(1); }}>Continue</button>,
      };
      case 'style': return { body: <>
        <h1>What kind of training?</h1>
        <p className="ob-lead">Your coach builds every workout around this.</p>
        <div className="ob-cards" role="radiogroup" aria-label="Kind of training">{styleCards.map(card => {
          const active = style === card.id;
          return <button type="button" role="radio" aria-checked={active} key={card.id} className={active ? 'ob-card compact active' : 'ob-card compact'}
            onClick={() => tapThen(() => { if (style !== card.id) { set('guidedStyle', card.id); set('splitDays', []); } })}>
            <span className="ob-card-text"><strong>{card.label}</strong><small>{card.copy}</small></span>
            <span className="ob-radio">{active && check}</span>
          </button>;
        })}</div>
      </> };
      case 'gear': return {
        body: <>
          <h1>What do you have at home?</h1>
          <p className="ob-lead">Pick any. Nothing at all is fine too.</p>
          <div className="ob-chips">{homeGear.map(item => chip(item, item, gear.includes(item), toggle(() => setGear(current => current.includes(item) ? current.filter(entry => entry !== item) : [...current, item]))))}</div>
        </>,
        action: <button className="button ob-next" onClick={() => { tap(); go(1); }}>{gear.length ? 'Continue' : 'No equipment'}</button>,
      };
      case 'days': return { body: <>
        <h1>How many days a week can you train?</h1>
        <p className="ob-lead">Most people start with 3 or 4. You can change it any time.</p>
        <div className="ob-days" role="radiogroup" aria-label="Days a week">{[2, 3, 4, 5, 6].map(count =>
          <button type="button" role="radio" key={count} className={data.trainingDays === count ? 'active' : ''} aria-checked={data.trainingDays === count}
            onClick={() => tapThen(() => { if (data.trainingDays !== count) { set('trainingDays', count); set('splitDays', []); } })}>{count}</button>)}</div>
      </> };
      case 'goal': {
        const showLifts = stepSlot === 'strength' || stepSlot === 'any';
        const showRaces = stepSlot === 'run' || stepSlot === 'any';
        const pick = (name: string) => tapThen(() => { if (goalExercise !== name) patchGoal({ exercise: name, target: '', current: '', goal: null, division: '' }); });
        return { body: <>
          <h1>{showLifts && showRaces ? 'Pick one goal to start with' : showLifts ? 'Which lift do you want to improve?' : 'Which race are you training for?'}</h1>
          <p className="ob-lead">Forge builds every week around it. You can add more goals later.</p>
          {showLifts && <>{showRaces && <h2 className="ob-group">A lift</h2>}<div className="ob-chips">{liftChoices.map(name => chip(name, CORE_LIFT_LABELS[name] || name, goalExercise === name, () => pick(name)))}</div></>}
          {showRaces && <>{showLifts && <h2 className="ob-group">A race</h2>}<div className="ob-chips">{races.map(item => chip(item.name, item.label, goalExercise === item.name, () => pick(item.name)))}</div></>}
          {skipLink}
        </> };
      }
      case 'target': {
        const label = CORE_LIFT_LABELS[goalExercise] || goalExercise;
        const question = goalKind === 'race' ? `What ${race!.label} time are you aiming for?` : goalKind === 'weight' ? 'What weight are you aiming for?' : goalUnit === 'reps' ? `How many ${label.toLowerCase()} do you want to do?` : `What do you want to ${label === 'Pull Ups' ? 'add on pull ups' : `${label.toLowerCase()} for one rep`}?`;
        /* "e.g." on purpose: a bare 315 in grey reads as already filled in, and
           the first person through tapped Continue on an empty field. */
        const placeholder = `e.g. ${goalKind === 'race' ? race!.placeholder : goalUnit === 'reps' ? '12' : goalKind === 'weight' ? (massUnit === 'kg' ? '75' : '170') : (massUnit === 'kg' ? ({ 'Bench Press': '100', 'Deadlift': '180' } as Record<string, string>)[goalExercise] || '140' : ({ 'Bench Press': '225', 'Deadlift': '405' } as Record<string, string>)[goalExercise] || '315')}`;
        const customDate = pickDate || !goalWeeks.some(weeks => goalDate === weeksFromNow(weeks));
        const targetPath = goalTarget.trim() ? goalPath({ kind: goalKind, unit: goalUnit, target: goalTarget, current: goalCurrent, date: goalDate, miles: race ? raceMiles(goalExercise) : undefined }) : null;
        return {
          body: <>
            <h1>{question}</h1>
            {goalKind === 'lift' && isWeightedBodyweight(goalExercise) && <div className="ob-units ob-measure">
              <button type="button" className={pullUpReps ? 'active' : ''} onClick={toggle(() => { setPullUpReps(true); setGoalTarget(''); setGoalCurrent(''); })}>Reps</button>
              <button type="button" className={!pullUpReps ? 'active' : ''} onClick={toggle(() => { setPullUpReps(false); setGoalTarget(''); setGoalCurrent(''); })}>Added weight</button>
            </div>}
            <form id={STEP_FORM} className="ob-form" onSubmit={event => { event.preventDefault(); submitTarget(); }}>
              <div className="ob-target">
                <input className="ob-input" autoFocus inputMode={goalKind === 'race' ? 'numeric' : 'decimal'} enterKeyHint="done" value={goalTarget} onChange={event => { setError(''); setGoalTarget(goalKind === 'race' ? formatClock(event.target.value) : event.target.value); }} placeholder={placeholder} aria-label="Target" />
                {goalKind === 'race' ? <span className="ob-suffix">{goalUnit === 'mm:ss' ? 'min:sec' : 'h:mm:ss'}</span> : goalUnit === 'reps' ? <span className="ob-suffix">reps</span> : unitToggle}
              </div>
              {goalExercise === 'HYROX' && <><h2 className="ob-group">Division</h2><div className="ob-chips">{hyroxDivisions.map(item => chip(item, item, division === item, toggle(() => setDivision(item))))}</div></>}
              <label className="ob-optional"><span>{goalKind === 'weight' ? 'Your weight today' : goalKind === 'race' ? 'Your best time now' : 'Your best right now'} <em>optional</em></span>
                <input className="ob-input small" inputMode={goalKind === 'race' ? 'numeric' : 'decimal'} value={goalCurrent} onChange={event => { setError(''); setGoalCurrent(goalKind === 'race' ? formatClock(event.target.value) : event.target.value); }} placeholder={goalKind === 'race' ? 'Leave blank if you don’t know' : 'Leave blank if unsure'} />
              </label>
              <h2 className="ob-group">By when?</h2>
              <div className="ob-chips">
                {goalWeeks.map(weeks => chip(String(weeks), `${weeks} weeks`, !customDate && goalDate === weeksFromNow(weeks), toggle(() => { setPickDate(false); setGoalDate(weeksFromNow(weeks)); })))}
                {chip('date', 'Pick a date', customDate, toggle(() => setPickDate(true)))}
              </div>
              {pickDate && <input className="ob-input small" type="date" min={weeksFromNow(2)} value={goalDate} onChange={event => event.target.value && setGoalDate(event.target.value)} aria-label="Goal date" />}
            </form>
            {targetPath
              ? <OnboardingGoalPath path={targetPath} date={goalDate} onUseWeeks={weeks => { tap(); setPickDate(!goalWeeks.includes(weeks)); setGoalDate(weeksFromNow(weeks)); }} />
              : goalTarget.trim() && !goalCurrent.trim() && <p className="ob-path-hint">Add {goalKind === 'weight' ? 'your weight today' : goalKind === 'race' ? 'your best time now' : 'your best right now'} and Forge shows what each week has to find.</p>}
            <p className="ob-why">Forge builds every week backwards from this goal — the weights, the runs and when to push.</p>
            {skipLink}
          </>,
          action: <button className="button ob-next" type="submit" form={STEP_FORM} disabled={!targetReady} onClick={() => targetReady && tap()}>Continue</button>,
        };
      }
      case 'running': return { body: <>
        <h1>How much do you run in a week right now?</h1>
        <p className="ob-lead">A rough guess is fine. Forge starts from here and builds up safely.</p>
        {unitToggle}
        <div className="ob-cards" role="radiogroup" aria-label="Weekly running">{mileageChoices[data.units].map(([label, miles]) => {
          const active = data.weeklyMileage === miles;
          return <button type="button" role="radio" aria-checked={active} key={label} className={active ? 'ob-card compact active' : 'ob-card compact'} onClick={() => tapThen(() => set('weeklyMileage', miles))}>
            <span className="ob-card-text"><strong>{label}</strong></span><span className="ob-radio">{active && check}</span>
          </button>;
        })}</div>
      </> };
      case 'numbers': return {
        body: <>
          {liftingPlanned ? <>
          <h1>What can you lift right now?</h1>
          <p className="ob-lead">One top set per lift: a heavy set you could repeat today. Just the weight is fine — reps count as 5 unless you change them. Tap ✕ on any you don’t know.</p>
          </> : <>
          <h1>Do you run with a watch?</h1>
          <p className="ob-lead">Your runs come in on their own, and paces start from real training instead of a guess.</p>
          </>}
          <div className="ob-numbers">{(liftingPlanned ? shownLifts : []).map(lift => {
            const value = numberFor(lift);
            const name = CORE_LIFT_LABELS[lift] || lift;
            const max = maxFor(lift);
            const toGoal = goalKind === 'lift' && canonicalLiftKey(lift) === canonicalLiftKey(goalExercise) && Number(goalTarget) > max ? Math.round(Number(goalTarget) - max) : 0;
            return <div className="ob-number" key={lift}><div className={`ob-number-row${halfFilled.includes(lift) ? ' half' : ''}`}>
              <strong>{name}</strong>
              <input className="ob-input small" inputMode="decimal" value={value.weight} onChange={event => setNumber(lift, 'weight', event.target.value)} placeholder={exampleFor(lift)} aria-label={`${name} weight in ${massUnit}`} />
              <small>{massUnit} ×</small>
              <input className="ob-input small" inputMode="numeric" value={value.reps} onChange={event => setNumber(lift, 'reps', event.target.value)} placeholder="5" aria-label={`${name} reps`} />
              <small>reps</small>
              <button type="button" className="ob-number-remove" aria-label={`Skip ${name}`} onClick={() => removeLift(lift)}><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
            </div>
            {max > 0 && <p className="ob-number-max"><strong>Max ≈ {Math.round(max / plate) * plate} {massUnit}</strong> · {atReps(max, 3)} × 3 or {atReps(max, 8)} × 8{toGoal ? ` · ${toGoal} ${massUnit} to your goal` : ''}</p>}
            </div>;
          })}</div>
          {liftingPlanned && removedLifts.length > 0 && <div className="ob-chips ob-number-restore">{removedLifts.map(lift => chip(lift, `+ ${CORE_LIFT_LABELS[lift] || lift}`, false, toggle(() => setRemovedLifts(current => current.filter(item => item !== lift)))))}</div>}
          {(runningPlanned || racePicked) && <label className="setup-check"><input type="checkbox" checked={importStrava} onChange={event => { tap(); setImportStrava(event.target.checked); }} /><span><strong>I have a smartwatch I’ll connect</strong><small>After setup, Forge takes you straight to Connections so your runs come in and paces start from real training.</small></span></label>}
        </>,
        action: <button className="button ob-next" onClick={submitNumbers}>{!liftingPlanned || startingList.length || halfFilled.length ? 'Continue' : 'Skip for now'}</button>,
      };
      case 'week': {
        /* The goal again, now from the best they gave or the top set they typed. */
        const weekPath = pendingGoal ? goalPath({ kind: goalKind, unit: goalUnit, target: goalTarget, current: goalCurrent || (goalLiftMax ? String(goalLiftMax) : ''), date: pendingGoal.date, miles: race ? raceMiles(goalExercise) : undefined }) : null;
        return {
        body: <>
          <h1>{editingFreely ? 'Your week' : 'Your week is ready'}</h1>
          <p className="ob-lead">{offPlan ? 'Your coach builds each workout. Rest days are spread through the week.' : !liftingPlanned ? 'Forge planned a run for each training day. It sets the pace and distance, and builds up from what you run now.' : 'Forge picked lifts for each day. You log one hard set of each, and Forge sets the weight next time. Tap a day to swap lifts, or just start.'}</p>
          {/* The stored title is the builder's ("5K Run · 24:30 mm:ss") so Goals
              reads it the same; this card says it the way a person would. */}
          {slots.filter(slot => drafts[slot].goal).map((slot, index, shown) => <div className="ob-goal" key={slot}><span>{shown.length > 1 ? `Goal ${index + 1}` : 'Your goal'}</span><strong>{goalLine(slot)}</strong><small>by {goalDay(drafts[slot].goal!.date)}</small>
            {slot === viewSlot && weekPath && <OnboardingGoalPath path={weekPath} date={drafts[slot].goal!.date} compact />}</div>)}
          <div className="ob-week">{plannedDays.map((day, index) => {
            const lifting = !offPlan && (day.type === 'Strength' || day.type === 'Mixed');
            const chosen = dayExercises[index] || [];
            const open = openDay === index;
            return <section className={open ? 'setup-day open' : 'setup-day'} key={`${day.name}-${index}`}>
              <button type="button" className="setup-day-head" onClick={() => { if (!lifting) return; tap(); setOpenDay(open ? -1 : index); }} aria-expanded={lifting ? open : undefined} disabled={!lifting}>
                <span className="ob-day-number">{index + 1}</span>
                <span className="ob-day-text"><strong>{day.name}{chosen.some(name => goalLiftKeys.has(canonicalLiftKey(name))) && <em className="ob-day-goal">Goal lift</em>}</strong><small>{lifting ? (chosen.length ? chosen.join(' · ') : 'Pick lifts') : offPlan && day.type === 'Strength' ? 'Your coach builds it' : day.type === 'Rest' ? 'Rest day' : day.type === 'Hyrox' ? 'HYROX — Forge plans it' : 'Running — Forge plans it'}</small></span>
                {lifting && <span className={chosen.length ? 'setup-day-count set' : 'setup-day-count'}>{open ? 'Done' : 'Edit'}</span>}
              </button>
              {/* IN THE DAY, THEN WHAT TO ADD. One grid of chips had no way to
                  tell picked from not; now the day's lifts are a list with a
                  tick (tap to take off) and the rest are ＋ chips — the same
                  shape as the split editor, so it is learned once. */}
              {open && (() => {
                const options = optionsForDay(index);
                const muscles = day.muscles || [];
                const fits = options.filter(exercise => !chosen.includes(exercise.name) && (!muscles.length || exercise.muscles.some(muscle => muscles.includes(muscle))));
                const rest = options.filter(exercise => !chosen.includes(exercise.name) && !fits.includes(exercise));
                const showAll = allLiftsFor === index;
                const extra = showAll ? [...fits, ...rest] : fits.slice(0, 6);
                return <div className="ob-day-edit">
                  {chosen.length > 0 && <div className="ob-day-lifts">{chosen.map(name => <button type="button" key={name} className="ob-day-lift" aria-label={`Remove ${name}`} onClick={() => { tap(); toggleDayExercise(index, name); }}>
                    <span className="ob-day-tick" aria-hidden="true">{check}</span><span>{name}</span>{goalLiftKeys.has(canonicalLiftKey(name)) && <em className="ob-day-goal">Goal lift</em>}<span className="ob-day-x" aria-hidden="true">×</span>
                  </button>)}</div>}
                  {!chosen.length && <p className="ob-day-empty">Pick at least one lift for this day.</p>}
                  {extra.length > 0 && <><p className="ob-day-add-label">Add a lift</p><div className="ob-day-add">{extra.map(exercise => <button type="button" key={exercise.id} onClick={() => { tap(); toggleDayExercise(index, exercise.name); }}>＋ {exercise.name}</button>)}</div></>}
                  {(fits.length > 6 || rest.length > 0) && <button type="button" className="text-button ob-day-more" onClick={() => { tap(); setAllLiftsFor(showAll ? -1 : index); }}>{showAll ? 'Show fewer' : 'Show all lifts'}</button>}
                </div>;
              })()}
            </section>;
          })}</div>
          {injuryNote}
        </>,
        action: <>
          <button className="button ob-next" disabled={saving} onClick={() => { void finish(); }}>{saving ? <><span className="ob-spinner" aria-hidden="true" />Building your plan…</> : editingFreely ? 'Save' : 'Enter Forge'}</button>
        </>,
        };
      }
      /* A COACHED ATHLETE'S LAST SCREEN: what she asked for, said back in a
         few lines, and one button. There are no lifts to check — the coach
         builds the workouts. */
      case 'ready': {
        const trainingDays = plannedDays.filter(day => day.type !== 'Rest').length;
        const runDays = plannedDays.filter(day => day.type === 'Cardio').length;
        const kind = style === 'Pilates' ? 'Pilates' : style === 'Home' ? 'home workouts' : runDays ? 'gym and running' : 'gym workouts';
        const set = slots.filter(slot => drafts[slot].goal);
        return {
          body: <>
            <h1>You’re set{data.displayName.trim() ? `, ${data.displayName.trim().split(' ')[0]}` : ''}</h1>
            <p className="ob-lead">Your coach builds every workout around this.</p>
            <ul className="ob-summary">
              <li><span>Your week</span><strong>{trainingDays} {trainingDays === 1 ? 'day' : 'days'} · {kind}</strong></li>
              {set.map(slot => <li key={slot}><span>Goal</span><strong>{goalLine(slot)}</strong><small>by {goalDay(drafts[slot].goal!.date)}</small></li>)}
              {!set.length && <li><span>Goal</span><strong>{wants.includes('strength') ? 'Get stronger, set by set' : 'Get fit and stay consistent'}</strong><small>Add a target any time in Goals</small></li>}
            </ul>
            <p className="ob-why">Each day, open Forge and press start. Your coach shows every move, counts your sets and sets your next weights.</p>
            {injuryNote}
          </>,
          action: <button className="button ob-next" disabled={saving} onClick={() => { void finish(); }}>{saving ? <><span className="ob-spinner" aria-hidden="true" />Building your plan…</> : 'Start with my coach'}</button>,
        };
      }
    }
  })();

  return <main className="onboarding-shell ob-shell">
    <header className="ob-top">
      {stepIndex > 0 && !(needsExercises && stepId === 'week')
        ? <button type="button" className="ob-back" aria-label="Back" onClick={() => { tap(); go(-1); }} disabled={saving}><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
        : <span className="ob-back-spacer" />}
      <div className="ob-progress" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={stepIndex + 1} aria-label={`Step ${stepIndex + 1} of ${steps.length}`}><i style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }} /></div>
      {editingFreely ? <button type="button" className="ob-cancel" onClick={() => navigate('/profile')}>Cancel</button> : <span className="ob-step-count">{stepIndex + 1}/{steps.length}</span>}
    </header>
    <section className={`ob-screen ob-slide-${direction}`} key={stepId}>
      {screen.body}
    </section>
    {(screen.action || error) && <footer className="ob-action">
      {error && <div className="setup-error" role="alert">{error}</div>}
      {screen.action}
    </footer>}
  </main>;
}
