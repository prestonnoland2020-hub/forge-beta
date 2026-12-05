import { noteDone, noteSkipped } from '../lib/accessorySkips';
import { FIRST_TIMER_HINT, wantsFirstTimerHint } from '../lib/guided/firstTimer';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { rememberGuidedFeel } from '../features/training/coachMemoryService';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Model from 'react-body-highlighter';
import { useWorkoutHistory } from '../features/training/WorkoutHistoryProvider';
import { useProfileSetup } from '../features/profile/ProfileSetupProvider';
import { useBilling } from '../features/billing/BillingProvider';
import { MOVES, photoUrl, type Move, type Pattern, type Style } from '../lib/guided/catalog';
import { amountText, BODY_KEY, bodyweightNext, buildWorkout, changeNote, laterSetTail, rememberBody, type BodyMemory, type SetFacts, topSetPerMove, canDo, CUSTOM_KEY, customWorkout, estimateMinutes, FOCUSES, easyStreak, nextWeight, resumePoint, owned, suggestFocus, swapFor, type Feel, type Focus, type GuidedPrefs, type Level, type Place, type Step, type Workout } from '../lib/guided/builder';
import { canListen, canSpeak, cheer, Coach, forgetVoice, loadVoiceMemory, matchCommand, parseSetReport, saidWayEasy, talkingToCoach, teachPhrase, VOICE_LABEL, type Command, type CoachVoice } from '../lib/guided/voice';
import { canonicalLiftKey } from '../lib/liftAliases';
import { Icon } from '../components/Icon';
import { requestForgeCoach } from '../features/training/coachService';
import { guidedCoachContext, writeLive } from '../lib/guided/session';
import { blobToBase64, cloudEarsSupported } from '../lib/guided/cloudEars';
import { nativeVoice, type ScriptBeat } from '../lib/guided/nativeVoice';
import { tickerEnd, tickerLive, tickerStart, tickerUpdate, type TickerState } from '../lib/liveActivity';
import { weightsFromTopSets, nextTimeWeights, type NextTime } from '../lib/guided/fromHistory';
import { planNextTimes } from '../lib/guided/planNext';
import { setEffort } from '../lib/setEffort';
import { FROM_PLAN_KEY, planWorkout, type PlanLift } from '../lib/guided/fromPlan';
import { moveNote } from '../lib/guided/notes';
import { bestBodyweightSets } from '../lib/guided/bodyweightSets';
import { supabase } from '../lib/supabase';
import { useGoals } from '../features/goals/GoalsProvider';
import { isDemoMode } from '../lib/env';

/* HOW THE COACH HEARS. Signed in, it hears the Wispr Flow way: short clips
   to forge-voice, a strong cloud speech model told what to expect. In the
   preview build, or when that service is down, the phone's recognizer. */
const cloudVoice = () => !isDemoMode && cloudEarsSupported();
const voiceInput = () => Boolean(nativeVoice) || canListen() || cloudVoice();
/* The natural coach voice, one line at a time. */
async function speakLine(text: string, voice: CoachVoice): Promise<Blob> {
  const { data, error } = await supabase.functions.invoke('forge-speak', { body: { text, voice } });
  if (error || !(data instanceof Blob) || data.size < 200) throw error || new Error('No audio');
  return data;
}
const VOICE_KEY = 'forge-guided-voice-name';
/* Build my own: the Guided list grouped the way people think about it. */
const PICK_GROUPS: Array<[string, Pattern[]]> = [['Legs & glutes', ['squat', 'hinge', 'lunge', 'glute', 'calf']], ['Upper body', ['push', 'pull', 'shoulder', 'arms']], ['Core', ['core']], ['Cardio', ['cardio']], ['Warm-up', ['warmup']], ['Stretch', ['stretch']]];
const FEEL_LINE = "How'd that feel? Too easy, just right, or too hard?";
async function transcribe(blob: Blob, hints: { words: string[]; phrases: string[]; context: string }): Promise<string> {
  const audio = await blobToBase64(blob);
  const { data, error } = await supabase.functions.invoke('forge-voice', { body: { audio, mime: 'audio/wav', ...hints } });
  if (error) throw error;
  return String((data as { text?: string } | null)?.text || '');
}

/* FORGE GUIDED. The coach builds the workout and walks her through it, one
   card at a time, out loud. The only input during a workout is "how did that
   feel" — tapped or said — and everything is saved to the log, so the day she
   moves to goal-based Forge it already knows her numbers.

   Free athletes get three guided workouts; then it is Forge Pro. */

const PREFS_KEY = 'forge-guided-prefs-v1';
const WEIGHTS_KEY = 'forge-guided-weights-v1';
const LAST_KEY = 'forge-guided-last-v1';
const COUNT_KEY = 'forge-guided-count-v1';
const FREE_WORKOUTS = 3;
const MIC_KEY = 'forge-guided-mic-v1';
type MicStatus = 'unknown' | 'granted' | 'denied';

/* Asks the phone for the microphone with a real request, so the system
   prompt appears on our button press, then lets go of it straight away —
   the coach's recognizer opens its own when it listens. */
async function requestMic(): Promise<MicStatus> {
  /* The app: iPhone's microphone and speech recognition prompts. */
  if (nativeVoice) { try { return (await nativeVoice.requestPermission()).status === 'granted' ? 'granted' : 'denied'; } catch { return 'denied'; } }
  try {
    if (!navigator.mediaDevices?.getUserMedia) return voiceInput() ? 'granted' : 'denied';
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(track => track.stop());
    return 'granted';
  } catch { return 'denied'; }
}

const read = <T,>(key: string, fallback: T): T => { try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; } };
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* per device */ } };
const RESUME_KEY = 'forge-guided-resume-v1';
type SavedSession = { workout: Workout; stepIndex: number; setIndex: number; weights: Record<number, number | null>; logged: LoggedSet[]; startedAt: number; custom: boolean; savedAt: number };
const clearResume = () => { try { localStorage.removeItem(RESUME_KEY); } catch { /* fine */ } };
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, '0')}`;

/* ONE DRAWING PER STYLE, each a thing you would recognise on a gym wall: a
   loaded barbell, the Pilates teaser, a flexed arm, a pull-up, an interval
   timer, a lotus. The first set were stick figures that read as one another. */
const STYLES: Array<[Style, string]> = [
  ['Strength', 'M3 12h18M6.5 8v8M9.5 6v12M14.5 6v12M17.5 8v8'],
  ['Pilates', 'M5.5 6.8a1.7 1.7 0 1 0 .01 0M7 11.5l4.5 6.5 8.5-8M8.2 13.4l7-2.2M6 21h12'],
  ['Build muscle', 'M12.409 13.017A5 5 0 0 1 22 15c0 3.866-4 7-9 7-4.077 0-8.153-.82-10.371-2.462-.426-.316-.631-.832-.62-1.362C2.118 12.723 2.627 2 10 2a3 3 0 0 1 3 3 2 2 0 0 1-2 2c-1.105 0-1.64-.444-2-1M15 14a5 5 0 0 0-7.584 2M9.964 6.825C8.019 7.977 9.5 13 8 15'],
  ['Bodyweight', 'M4 4h16M8 4v3.5M16 4v3.5M12 7.5a1.7 1.7 0 1 0 .01 0M8 7.5c0 3 1.5 4.5 4 4.5s4-1.5 4-4.5M12 12v4.5M12 16.5l-2.5 4.5M12 16.5l2.5 4.5'],
  ['HIIT / CrossFit-style', 'M10 2h4M12 5a8.5 8.5 0 1 0 .01 0M12.8 9l-2.6 4.2h3.6L11.2 17.5'],
  ['Stretch & mobility', 'M12 4.5c2.6 3.2 2.6 8.3 0 12.5c-2.6-4.2-2.6-9.3 0-12.5zM12 17c-4 0-7.4-2.6-8.5-7c3.2 0 5.6 1.2 7 3M12 17c4 0 7.4-2.6 8.5-7c-3.2 0-5.6 1.2-7 3M7 20.5h10'],
];
const VIBES = ['Slow & controlled', 'High energy', 'Low impact', 'Core focus', 'Glutes & legs', 'Upper body', 'Short & sweet'];
const PLACES: Array<[Place, string]> = [['Gym', 'Machines, barbells, dumbbells'], ['Home', 'A few things at home'], ['Anywhere', 'No equipment at all']];
const GEAR = ['Dumbbells', 'Kettlebell', 'Mat', 'Bench'];
const LEVELS: Array<[Level, string]> = [['New to this', 'I have never really lifted. Show me everything.'], ['A little', 'I know a few moves but not a plan.'], ['Comfortable', 'I know my way around. Just tell me what to do.']];

type LoggedSet = { moveId: string; name: string; muscles: string[]; reps: number; weight: number | null; feel: Feel | null; timed: boolean };
type Phase = 'setup' | 'today' | 'custom' | 'preview' | 'card' | 'feel' | 'rest' | 'done' | 'locked';

function Svg({ d, size = 22, stroke = 2 }: { d: string; size?: number; stroke?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}
const MIC = 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3';

function BodyMap({ move }: { move: Move }) {
  const data = [
    { name: 'secondary', muscles: move.map.secondary as never[], frequency: 1 },
    { name: 'primary', muscles: move.map.primary as never[], frequency: 2 },
  ].filter(item => item.muscles.length);
  const back = ['gluteal', 'hamstring', 'upper-back', 'lower-back', 'trapezius', 'back-deltoids', 'triceps', 'calves'];
  const front = ['chest', 'abs', 'obliques', 'quadriceps', 'biceps', 'front-deltoids', 'adductor', 'abductors', 'forearm'];
  const all = [...move.map.primary, ...move.map.secondary];
  const showFront = all.some(muscle => front.includes(muscle)) || !all.some(muscle => back.includes(muscle));
  const showBack = all.some(muscle => back.includes(muscle));
  const style = { width: showFront && showBack ? '46%' : '58%' };
  return <div className="gd-body" aria-hidden="true">
    {showFront && <Model type="anterior" data={data} bodyColor="#D9DCE1" highlightedColors={['#F2B1A4', '#D63A2F']} style={style} />}
    {showBack && <Model type="posterior" data={data} bodyColor="#D9DCE1" highlightedColors={['#F2B1A4', '#D63A2F']} style={style} />}
  </div>;
}

function Photos({ move, still }: { move: Move; still?: boolean }) {
  /* A lift from her plan that Guided has no photos for: the muscles instead. */
  if (!move.photo) return <div className="gd-photos gd-photos-map" role="img" aria-label={`${move.name}: muscles worked`}><BodyMap move={move} /></div>;
  return <div className={still ? 'gd-photos still' : 'gd-photos'} role="img" aria-label={`${move.name}: start and finish positions`}>
    <img src={photoUrl(move, 0)} alt="" draggable={false} />
    <img src={photoUrl(move, 1)} alt="" draggable={false} />
  </div>;
}

export function GuidedPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  /* "Coach me through it" from Today: the plan's lifts, handed over once. */
  const [fromPlan] = useState<{ title: string; lifts: PlanLift[]; link: Record<string, unknown> } | null>(() => {
    if (params.get('plan') !== '1') return null;
    try { const saved = JSON.parse(sessionStorage.getItem(FROM_PLAN_KEY) || 'null'); return saved && Array.isArray(saved.lifts) && saved.lifts.length ? saved : null; } catch { return null; }
  });
  const { addRecord, records } = useWorkoutHistory();
  const { goals } = useGoals();
  const { setup } = useProfileSetup();
  const { isPro } = useBilling();
  const metric = setup?.units === 'Metric';
  const unit = metric ? 'kg' : 'lb';
  const unitWord = metric ? 'kilos' : 'pounds';

  const [prefs, setPrefs] = useState<GuidedPrefs | null>(() => read<GuidedPrefs | null>(PREFS_KEY, null));
  const [draft, setDraft] = useState<GuidedPrefs>(() => prefs || { styles: [], vibe: [], place: 'Home', gear: ['Dumbbells', 'Mat'], level: 'New to this' });
  const [setupStep, setSetupStep] = useState(0);
  /* Changing one line from the home screen saves straight back. */
  const [editOne, setEditOne] = useState(false);
  const last = read<{ focus?: Focus; moves?: string[] }>(LAST_KEY, {});
  const [minutes, setMinutes] = useState(30);
  /* TODAY'S KIND OF WORKOUT. Setup says what she likes; this says what she
     wants today, defaulting to her first pick. It only changes today. */
  const [todayStyle, setTodayStyle] = useState<Style>(() => prefs?.styles[0] || 'Strength');
  /* Today's Coach me card picks the focus from the athlete's data and passes
     it here, so the workout built is the one the card explained. */
  const [focus, setFocus] = useState<Focus>(() => { const asked = params.get('focus') as Focus | null; return asked && FOCUSES.includes(asked) ? asked : prefs ? suggestFocus(last.focus, prefs) : 'Full body'; });
  const [workout, setWorkout] = useState<Workout | null>(() => fromPlan ? planWorkout(fromPlan.title, fromPlan.lifts, setup?.units === 'Metric') : null);
  const [phase, setPhase] = useState<Phase>(fromPlan ? 'preview' : prefs ? 'today' : 'setup');
  const [stepIndex, setStepIndex] = useState(0);
  const [setIndex, setSetIndex] = useState(0);
  const [weights, setWeights] = useState<Record<number, number | null>>({});
  const [logged, setLogged] = useState<LoggedSet[]>([]);
  const [learn, setLearn] = useState(false);
  const [timer, setTimer] = useState(0);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  /* RESUME. A workout in progress is kept on the phone, so leaving (or the
     phone killing the page) never loses it: Guided offers to pick up at the
     same move and set. Kept for 24 hours. */
  const [resume, setResume] = useState<SavedSession | null>(() => { const saved = read<SavedSession | null>(RESUME_KEY, null); return saved && Date.now() - saved.savedAt < 24 * 3600 * 1000 && saved.workout ? saved : null; });
  const [endAsk, setEndAsk] = useState(false);
  const [handsFree, setHandsFree] = useState(voiceInput());
  const [voiceOn, setVoiceOn] = useState(canSpeak() || cloudVoice());
  /* A woman's voice for women, a man's for men; anyone can switch. */
  const [coachVoice, setCoachVoice] = useState<CoachVoice>(() => read<CoachVoice | null>(VOICE_KEY, null) || (setup?.sex === 'Male' ? 'ash' : 'coral'));
  const [voiceState, setVoiceState] = useState({ speaking: false, listening: false });
  const [heard, setHeard] = useState('');
  const [savedNote, setSavedNote] = useState('');
  const [nextTimes, setNextTimes] = useState<NextTime[]>([]);
  /* THE MICROPHONE IS ASKED FOR, NOT GRABBED. The first hands-free workout
     opens on a screen that says what the coach listens for and why, and only
     its button triggers the phone's own prompt. */
  const [mic, setMic] = useState<MicStatus>(() => read<MicStatus>(MIC_KEY, 'unknown'));
  const [micAsk, setMicAsk] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  useEffect(() => {
    if (nativeVoice) { nativeVoice.permission().then(({ status }) => { setMic(status); write(MIC_KEY, status); }).catch(() => {}); return; }
    const perms = (navigator as Navigator & { permissions?: { query: (d: { name: string }) => Promise<{ state: string }> } }).permissions;
    perms?.query({ name: 'microphone' }).then(result => { if (result.state === 'granted') { setMic('granted'); write(MIC_KEY, 'granted'); } else if (result.state === 'denied') setMic('denied'); }).catch(() => { /* Safari may not answer */ });
  }, []);
  const [askOpen, setAskOpen] = useState(false);
  const [askText, setAskText] = useState('');
  const [askBusy, setAskBusy] = useState(false);
  const [askAnswer, setAskAnswer] = useState<{ q: string; a: string } | null>(null);
  /* LEARNING HER VOICE. Something heard that matched nothing offers the
     commands that make sense right now; the one she taps is remembered for
     that phrase. Two misses in a row and the coach says what it listens for. */
  const [unknown, setUnknown] = useState<string | null>(null);
  const misses = useRef(0);
  /* The question belongs to the moment it was asked: once the workout moves
     on (a tap counts too), it goes away. */
  useEffect(() => { setUnknown(null); misses.current = 0; }, [phase, stepIndex, setIndex]);
  const [learnedCount, setLearnedCount] = useState(() => Object.keys(loadVoiceMemory()).length);
  /* The voice check: three words, once. */
  const [check, setCheck] = useState<{ index: number; results: Array<'ok' | 'learned' | 'skipped'> } | null>(null);
  const coach = useRef<Coach | null>(null);
  const lastLine = useRef<{ text: string; listen?: Command[] }>({ text: '' });

  if (!coach.current && typeof window !== 'undefined') coach.current = new Coach();
  useEffect(() => {
    const c = coach.current!;
    c.onState = setVoiceState;
    c.onHeard = text => setHeard(text);
    c.onUnknown = text => {
      /* TALKING IS ASKING. "That one felt way too easy, what do I do" between
         sets is a question for the coach, not a command to guess at. Four
         words or more about the workout go to the coach whole; chatter, music
         and mishearings never do (no AI call, no reply). */
      if (talkingToCoach(text)) { setUnknown(null); misses.current = 0; void askRef.current(text); return; }
      setUnknown(text); misses.current += 1;
      if (misses.current === 2) { const hint = lastLine.current.listen?.includes('easy') ? 'Say too easy, just right, or too hard. Or tap one.' : lastLine.current.listen?.includes('more') ? 'Say ready when you want to go, or more rest.' : 'Say done when you finish the set. Or tap the button.'; c.say(hint, lastLine.current.listen); }
    };
    const html = document.documentElement; const before = html.style.overflow; html.style.overflow = 'hidden';
    return () => { c.stop(); html.style.overflow = before; };
  }, []);
  useEffect(() => { if (coach.current) coach.current.muted = !voiceOn; }, [voiceOn]);
  /* Voice diagnostics: up to 60 events a workout, so a silent fallback to the
     robot voice shows up in voice_events with its reason. */
  useEffect(() => { const c = coach.current; if (!c) return; let sent = 0; c.onReport = (event, detail) => { if (isDemoMode || sent >= 60) return; sent += 1; void supabase.from('voice_events').insert({ event, detail: `${detail || ''} | cloudVoice=${cloudVoice()} ua=${navigator.userAgent.slice(0, 120)}`.slice(0, 400) }).then(() => {}, () => {}); }; }, []);
  useEffect(() => { const c = coach.current; if (!c) return; c.voice = coachVoice; if (cloudVoice()) c.useNaturalVoice(speakLine); [FEEL_LINE, 'Okay, go!', 'Ten seconds.', 'Three, two, one.', 'Done. Nice.', 'Switch sides.', 'Sure, thirty more seconds.'].forEach(line => c.prefetch(line)); }, [coachVoice]);
  const pickVoice = (voice: CoachVoice) => {
    setCoachVoice(voice); write(VOICE_KEY, voice);
    const c = coach.current; if (!c) return;
    c.voice = voice; c.unlockAudio();
    c.say(voice === 'ash' ? "Hey, I'm your coach. Let's get to work." : "Hi, I'm your coach. Let's get to work.");
  };
  useEffect(() => { coach.current?.setHandsFree(handsFree && (phase === 'card' || phase === 'feel' || phase === 'rest' || phase === 'preview' || Boolean(check))); }, [handsFree, phase, check]);

  /* Opens the cloud ears from a tap (iOS needs one), once per workout. */
  const openEars = () => {
    const c = coach.current; if (!c || !handsFree || c.mode !== 'phone') return;
    /* The app: native, always-on listening. No tap needed, ever. */
    if (nativeVoice) { void c.useNative(); return; }
    if (!cloudVoice()) return;
    void c.useCloud(blob => transcribe(blob, c.hints()));
  };
  const hintSaid = useRef(false);
  const say = (text: string, listen?: Command[]) => { if (text.includes(FIRST_TIMER_HINT)) hintSaid.current = true; lastLine.current = { text, listen }; coach.current?.say(text, listen); };

  const step: Step | undefined = workout?.steps[stepIndex];
  const weight = step ? (weights[stepIndex] !== undefined ? weights[stepIndex] : step.weight) : null;
  const have = useMemo(() => owned(prefs || draft), [prefs, draft]);
  /* BUILD MY OWN: her picks, in order, remembered for next time. */
  const [picks, setPicks] = useState<string[]>(() => read<string[]>(CUSTOM_KEY, []).filter(id => MOVES.some(move => move.id === id)));
  const [pickGroup, setPickGroup] = useState(PICK_GROUPS[0][0]);
  const [custom, setCustom] = useState(false);
  const freeLeft = Math.max(0, FREE_WORKOUTS - read<number>(COUNT_KEY, 0));

  /* "Start with my coach" on Today lands straight on the built workout. */
  const autoBuilt = useRef(false);
  useEffect(() => {
    if (autoBuilt.current || fromPlan || !prefs || params.get('go') !== '1') return;
    autoBuilt.current = true;
    const m = Number(params.get('min')); if ([20, 30, 45, 60].includes(m)) setMinutes(m);
    build(focus, [20, 30, 45, 60].includes(m) ? m : minutes);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- Lines the coach says ---- */
  /* Written to be heard, the way a trainer next to you talks: the full cue
     on the first set, short after that, and the voice commands explained
     only on the first card. */
  const cardLine = (s: Step, setNo: number, w: number | null, prev: SetFacts | null | undefined = prevSet.current[workout ? workout.steps.indexOf(s) : -1]) => {
    const first = workout ? workout.steps.indexOf(s) === 0 && setNo === 0 : setNo === 0;
    const amount = s.move.timed ? `${s.reps} seconds${s.move.perSide && s.part === 'main' ? ' on each side' : ''}` : `${s.reps} ${s.move.perSide ? 'on each side' : 'reps'}`;
    const load = w !== null ? ` at ${w} ${unitWord}` : s.weightNote && setNo === 0 ? `. ${s.weightNote}` : '';
    const ask = s.move.timed ? (first ? " Say go when you're ready, and I'll time it." : " Say go when you're set.") : first ? " When you're finished, just say done." : '';
    if (s.part === 'warmup') return w !== null ? `Warm-up. ${s.move.name}, ${amount}${load}. ${s.move.cue}${ask}` : `Let's warm up first. ${s.move.name}, ${amount}. ${s.move.cue}${ask}`;
    if (s.part === 'cooldown') return `Last one. Let's cool down with ${s.move.name}, ${amount}. ${s.move.cue}${ask}`;
    if (setNo === 0) {
      const hint = wantsFirstTimerHint(w, setNo, hintSaid.current) ? ` ${FIRST_TIMER_HINT}` : '';
      return `Alright, ${s.move.name}. ${s.sets > 1 ? `${s.sets} sets, ` : ''}${amount}${load}. ${s.move.cue}${ask}${hint}`;
    }
    return `${setNo + 1 === s.sets ? 'Last set' : `Set ${setNo + 1}`} of ${s.move.name}. ${amount}${load}. ${laterSetTail(setNo + 1 === s.sets, changeNote(prev, { name: s.move.name, reps: s.reps, weight: w }, unitWord, s.move.timed))}${ask}`;
  };
  const CARD_CMDS: Command[] = ['ask', 'done', 'ready', 'start', 'how', 'easier', 'harder', 'heavier', 'lighter', 'repeat', 'skip', 'pause', 'resume', 'end'];
  const speakCard = (index: number, setNo: number, w: number | null, plan = workout) => {
    const s = plan?.steps[index]; if (!s) return;
    say(cardLine(s, setNo, w), CARD_CMDS);
  };

  /* ---- The Forge coach, asked from inside the workout ---- */
  /* THE WORKOUT IN PROGRESS, where the Ask Forge coach can read it. */
  useEffect(() => {
    if (!workout || !step || !['card', 'feel', 'rest'].includes(phase)) return;
    if (coach.current) coach.current.context = step.move.name;
    const fmtW = (w: number | null) => w === null ? null : `${w} ${unit}`;
    writeLive({ focus: workout.focus, minutes: workout.minutes, phase, move: step.move.name, set: setIndex + 1, sets: step.sets, amount: amountText(step), weight: fmtW(weight), cue: step.move.cue,
      moves: workout.steps.map((item, i) => ({ name: item.move.name, sets: item.sets, amount: amountText(item), weight: fmtW(weights[i] !== undefined ? weights[i] : item.weight) })),
      feelSoFar: logged.filter(item => item.feel).map(item => ({ move: item.name, weight: fmtW(item.weight), feel: item.feel as string })), updatedAt: new Date().toISOString() });
  }, [phase, stepIndex, setIndex, weight, workout, logged.length]); // eslint-disable-line react-hooks/exhaustive-deps

  /* A quick answer when the coach cannot be reached (offline, preview). Pain
     always gets the safe answer first, whatever the server says after. */
  const localAnswer = (question: string) => {
    const q = question.toLowerCase();
    if (/\b(hurt|hurts|pain|painful|sharp|injur)/.test(q)) return 'Stop this move now. Pain is not part of it. Say skip and we will move on, and tell me in Ask Forge later where it hurt.';
    if (step && /\bhow\b|form|do (this|it)|technique/.test(q)) return `${step.move.steps.join(' ')} You should feel it in ${step.move.feel.replace(/\.$/, '').toLowerCase()}.`;
    if (/\bwhy\b.*\b(weight|pound|kilo|heavy|light)|\b(weight|pounds)\b.*\bwhy\b/.test(q)) return 'Weights start light on purpose. Tell me how each set felt and I move the next one up or down.';
    if (step && /\bwhat(\'s| is) next\b|\bnext\b/.test(q)) { const next = workout?.steps[stepIndex + 1]; return next ? `After this, ${next.move.name}, ${amountText(next)}.` : 'This is the last move. You are almost done.'; }
    return "I can't reach the full coach right now, but you're doing great. Keep going, and ask me again after the workout.";
  };
  const askRef = useRef<(question: string) => Promise<void>>(async () => {});
  const askCoach = async (question: string) => {
    const q = question.trim(); if (!q) return;
    setAskOpen(true); setAskBusy(true); setAskAnswer({ q, a: '' }); setAskText('');
    const safety = /\b(hurt|hurts|pain|painful|sharp|injur)/i.test(q);
    /* Listen straight away: the safe answer says "say skip", so skip must be heard. */
    const resume: Command[] = phase === 'feel' ? ['ask', 'easy', 'right', 'hard', 'repeat', 'end'] : phase === 'rest' ? ['ask', 'ready', 'more', 'heavier', 'lighter', 'skip', 'repeat', 'pause', 'resume', 'end'] : CARD_CMDS;
    if (safety) say(localAnswer(q), resume);
    const recentGuided = records.filter(record => /^Guided/.test(record.title)).slice(0, 5).map(record => ({ date: record.date, title: record.title, notes: record.notes }));
    const response = await requestForgeCoach({ question: q, scope: 'today', context: {
      surface: 'forge-guided-voice',
      replyStyle: 'The athlete is mid-workout with headphones in and will HEAR this. Answer in one or two short spoken sentences, plain words, no lists. Do not rebuild or change the workout; if they want a change, tell them to say easier, harder, heavier, lighter or skip. If they are resting and say the last set felt too easy, tell them to say heavier for the next set.',
      guided: guidedCoachContext(), recentGuidedWorkouts: recentGuided,
    } }, localAnswer(q));
    const answer = response.source === 'ai' || response.source === 'limit' ? response.answer : localAnswer(q);
    setAskBusy(false); setAskAnswer({ q, a: answer });
    if (!safety) say(answer, resume); else lastLine.current = { text: answer, listen: resume };
  };
  askRef.current = askCoach;
  const askSheet = askOpen ? <div className="gd-sheet-back" onClick={event => { if (event.target === event.currentTarget) setAskOpen(false); }}>
    <section className="gd-sheet" role="dialog" aria-modal="true" aria-labelledby="gd-ask-title">
      <h2 id="gd-ask-title">Ask your coach</h2>
      {askAnswer && <div className="gd-ask-turn"><p className="gd-ask-q">{askAnswer.q}</p><p className="gd-ask-a">{askBusy ? 'Thinking…' : askAnswer.a}</p></div>}
      {!askAnswer && <p className="gd-lead">{handsFree && voiceInput() ? (coach.current?.tapToTalk ? 'Tap the mic and ask. Or type below.' : 'Just talk. Or type below.') : 'Type a question. Why this weight, how to do the move, what is next.'}</p>}
      <form className="gd-ask-form" onSubmit={event => { event.preventDefault(); void askCoach(askText); }}>
        <input className="gd-ask-input" value={askText} onChange={event => setAskText(event.target.value)} placeholder="e.g. Why is it 15 pounds?" aria-label="Your question" />
        <button type="submit" className="gd-ask-send" disabled={!askText.trim() || askBusy} aria-label="Ask"><Svg d="M5 12h14M13 6l6 6-6 6" size={20} stroke={2.4} /></button>
      </form>
      <button type="button" className="gd-secondary" onClick={() => { setAskOpen(false); if (coach.current) coach.current.freeText = false; }}>Back to workout</button>
    </section>
  </div> : null;

  const LABELS: Partial<Record<Command, string>> = { done: 'Done', ready: 'Ready', easy: 'Too easy', right: 'Just right', hard: 'Too hard', more: 'More rest', how: 'How do I do this?', skip: 'Skip', repeat: 'Repeat' };
  const meanOptions: Command[] = phase === 'feel' ? ['easy', 'right', 'hard'] : phase === 'rest' ? ['ready', 'more'] : step?.move.timed && !running ? ['ready', 'how', 'skip'] : ['done', 'how', 'skip'];
  const didYouMean = unknown && handsFree ? <div className="gd-mean">
    <p>Heard “{unknown}”. Did you mean:</p>
    <div>{meanOptions.map(command => <button type="button" key={command} onClick={() => { teachPhrase(unknown, command); coach.current?.reloadMemory(); setLearnedCount(Object.keys(loadVoiceMemory()).length); const said = unknown; setUnknown(null); commandRef.current(command, said); }}>{LABELS[command]}</button>)}</div>
    <small>Your choice is remembered for next time.</small>
  </div> : null;

  const CHECK_WORDS: Array<[Command, string]> = [['done', 'Done'], ['ready', 'Ready'], ['easy', 'Too easy']];
  const runCheck = (index: number, results: Array<'ok' | 'learned' | 'skipped'> = []) => {
    const c = coach.current; if (!c) return;
    if (index >= CHECK_WORDS.length) {
      setCheck({ index, results }); setLearnedCount(Object.keys(loadVoiceMemory()).length);
      c.say('Got it. Your coach knows your voice now.');
      return;
    }
    setCheck({ index, results });
    const [command, label] = CHECK_WORDS[index];
    let answered = false;
    const timeout = window.setTimeout(() => { if (answered) return; answered = true; c.capture = null; runCheck(index + 1, [...results, 'skipped']); }, 9000);
    c.capture = heardList => {
      if (answered) return; answered = true; window.clearTimeout(timeout);
      const hit = heardList.some(text => matchCommand(text, [command], c.memory));
      if (!hit) { teachPhrase(heardList[0], command); c.reloadMemory(); }
      window.setTimeout(() => runCheck(index + 1, [...results, hit ? 'ok' : 'learned']), 400);
    };
    c.say(index === 0 ? `Quick voice check. Say: ${label}.` : `Now say: ${label}.`, [command]);
  };
  const checkView = check ? <div className="gd-check-list">
    {CHECK_WORDS.map(([, label], i) => <div key={label} className={i === check.index ? 'now' : i < check.index ? 'past' : ''}>
      <span>“{label}”</span>
      <b>{i < check.index ? (check.results[i] === 'ok' ? 'Heard it' : check.results[i] === 'learned' ? 'Learned' : 'Skipped') : i === check.index ? 'Say it now' : ''}</b>
    </div>)}
  </div> : null;

  const micSheet = micAsk ? <div className="gd-sheet-back" onClick={event => { if (event.target === event.currentTarget) setMicAsk(false); }}>
      <section className="gd-sheet" role="dialog" aria-modal="true" aria-labelledby="gd-mic-title">
        <span className="gd-mic-ic"><Svg d={MIC} size={30} stroke={2.2} /></span>
        <h2 id="gd-mic-title">{check ? (check.index >= CHECK_WORDS.length ? 'Your coach knows your voice' : 'Quick voice check') : mic === 'denied' ? 'Your microphone is off' : 'Let your coach hear you'}</h2>
        {check ? <>
          <p className="gd-lead">{check.index >= CHECK_WORDS.length ? 'It keeps learning as you go. If it ever mishears you, tap what you meant and it remembers.' : 'Say each word the way you would mid-workout. Forge learns how your phone hears you.'}</p>
          {checkView}
          {check.index >= CHECK_WORDS.length
            ? <button type="button" className="gd-cta" onClick={() => { setCheck(null); setMicAsk(false); if (workout && phase === 'preview') start(); }}>{phase === 'preview' ? 'Start workout' : 'Done'}</button>
            : <button type="button" className="gd-secondary" onClick={() => { if (coach.current) coach.current.capture = null; setCheck(null); setMicAsk(false); if (phase === 'preview') start(); }}>Skip the check</button>}
        </> : mic === 'denied'
          ? <p className="gd-lead">{nativeVoice ? 'Forge is not allowed to use the microphone. To turn it on, open Settings, then Forge, and turn on Microphone and Speech Recognition. You can still do the workout by tapping.' : 'Your phone is blocking the microphone for Forge. To turn it on, go to Settings, then Safari, then Microphone, and choose Allow. You can still do the workout by tapping.'}</p>
          : <>
              <p className="gd-lead">Say “done”, “too easy” or “ready” instead of tapping. Your phone will ask to use the microphone next.</p>
              <ul className="gd-mic-list">
                <li><Svg d="M5 12.5 10 17l9-10" size={16} stroke={2.6} />Only listens during a workout</li>
                <li><Svg d="M5 12.5 10 17l9-10" size={16} stroke={2.6} />Only acts on a few workout words</li>
                <li><Svg d="M5 12.5 10 17l9-10" size={16} stroke={2.6} />Clips are turned into words, never saved</li>
              </ul>
            </>}
        {!check && mic !== 'denied' && <button type="button" className="gd-cta" disabled={micBusy} onClick={async () => {
          setMicBusy(true);
          const status = await requestMic();
          setMicBusy(false); setMic(status); write(MIC_KEY, status);
          /* On iPhone everything after the permission prompt is outside the
             tap, where iOS will not start sound or the mic, so the workout
             starts from her next tap on Start (tap to talk, voice.ts). */
          if (status === 'granted') { if (coach.current?.tapToTalk) { setMicAsk(false); return; } openEars(); runCheck(0); }
        }}>{micBusy ? 'Waiting for your phone…' : 'Allow microphone'}</button>}
        {!check && <button type="button" className="gd-secondary" onClick={() => { setHandsFree(false); setMicAsk(false); start(); }}>{mic === 'denied' ? 'Start, I’ll tap' : 'Not now, I’ll tap'}</button>}
      </section>
    </div> : null;

  /* ---- Flow ---- */
  const build = (chosenFocus = focus, chosenMinutes = minutes) => {
    if (!prefs) return;
    if (!isPro && freeLeft <= 0) { setPhase('locked'); return; }
    const today = { ...prefs, styles: [todayStyle, ...prefs.styles.filter(item => item !== todayStyle)] };
    const plan = buildWorkout(today, chosenMinutes, chosenFocus, { seed: Date.now() % 100000, recent: last.moves || [], remembered: { ...read<Record<string, number>>(WEIGHTS_KEY, {}), ...weightsFromTopSets(records, metric) }, metric, body: read<BodyMemory>(BODY_KEY, {}) });
    setWorkout(plan); setPhase('preview');
    /* The first thing the coach will say, fetched while she reads the list. */
    coach.current?.prefetch(introLine(plan));
  };
  const buildCustom = () => {
    if (!prefs || !picks.length) return;
    if (!isPro && freeLeft <= 0) { setPhase('locked'); return; }
    write(CUSTOM_KEY, picks);
    const plan = customWorkout(prefs, picks, todayStyle as Style, { remembered: { ...read<Record<string, number>>(WEIGHTS_KEY, {}), ...weightsFromTopSets(records, metric) }, metric, body: read<BodyMemory>(BODY_KEY, {}) });
    setCustom(true); setWorkout(plan); setPhase('preview');
    coach.current?.prefetch(introLine(plan));
  };
  const introLine = (plan: Workout) => `Alright, let's do this. ${plan.steps.length} moves, about ${fromPlan ? plan.minutes : estimateMinutes(plan)} minutes, and I'll be with you the whole way. ${cardLine(plan.steps[0], 0, plan.steps[0].weight)}`;
  const start = () => {
    if (!workout) return;
    coach.current?.unlockAudio();
    openEars();
    hintSaid.current = false;
    setStepIndex(0); setSetIndex(0); setWeights({}); setLogged([]); setStartedAt(Date.now()); setPhase('card'); setTimer(workout.steps[0].reps); setRunning(false);
    say(introLine(workout), CARD_CMDS);
  };
  const goTo = (index: number) => {
    if (!workout) return;
    if (index >= workout.steps.length) { finish(); return; }
    const next = workout.steps[index];
    setStepIndex(index); setSetIndex(0); setPhase('card'); setLearn(false); setTimer(next.reps); setRunning(false);
    speakCard(index, 0, weights[index] !== undefined ? weights[index] : next.weight);
  };
  const setDone = () => {
    if (!step) return;
    if (step.accessory) noteDone(step.accessory);
    setRunning(false);
    if (step.part !== 'main') { record(null); goTo(stepIndex + 1); return; }
    setPhase('feel');
    say(FEEL_LINE, ['ask', 'easy', 'right', 'hard', 'repeat', 'end']);
  };
  /* A set the athlete said out loud ("I did 225 for 5") is logged as said. */
  const reported = useRef<{ reps?: number; weight?: number } | null>(null);
  /* What the last set of each move was, so the next card can say what changed. */
  const prevSet = useRef<Record<number, SetFacts>>({});
  /* Accessories skipped in this workout: each counts once toward "skipped twice, swapped". */
  const skippedThisWorkout = useRef(new Set<string>());
  const originMove = useRef<Record<number, string>>({});
  const record = (feel: Feel | null) => {
    if (!step) return;
    prevSet.current[stepIndex] = { name: step.move.name, reps: step.reps, weight };
    const said = reported.current; reported.current = null;
    setLogged(list => [...list, { moveId: step.move.id, name: step.move.name, muscles: step.move.muscles, reps: said?.reps ?? step.reps, weight: said?.weight ?? weight, feel, timed: Boolean(step.move.timed) }]);
  };
  /* Heaviest weight ever lifted on this move (history plus today), so a two-step jump stays within ~10% of it. */
  const bestLifted = (name: string, moveId: string) => {
    const key = canonicalLiftKey(name);
    let best = 0;
    for (const rec of records) for (const set of rec.topSets || []) if (set.completed !== false && canonicalLiftKey(set.lift) === key) best = Math.max(best, Number(set.weight) || 0);
    for (const item of logged) if (item.moveId === moveId && item.weight) best = Math.max(best, item.weight);
    return best || null;
  };
  const answer = (feel: Feel, wayEasy = false) => {
    if (!step || !workout) return;
    const jumpTwo = feel === 'easy' && (wayEasy || easyStreak(logged, step.move.id));
    record(feel);
    const nextW = nextWeight(weight, feel, step.move.load, metric, jumpTwo ? { steps: 2, best: bestLifted(step.move.name, step.move.id) } : {});
    const lastSet = setIndex + 1 >= step.sets;
    /* No weight to change: the move or the reps change instead. */
    const body = weight === null ? bodyweightNext(step, feel, lastSet, have) : null;
    const swapped: Move | undefined = body?.move;
    if (nextW !== null) { setWeights(map => ({ ...map, [stepIndex]: nextW })); const remembered = read<Record<string, number>>(WEIGHTS_KEY, {}); remembered[step.move.id] = nextW; write(WEIGHTS_KEY, remembered); }
    if (body) { const origin = originMove.current[stepIndex] || step.move.id; originMove.current[stepIndex] = origin; write(BODY_KEY, rememberBody(read<BodyMemory>(BODY_KEY, {}), origin, step, body)); }
    if (body) setWorkout(plan => plan ? { ...plan, steps: plan.steps.map((item, i) => i === stepIndex ? { ...item, ...(body.move ? { move: body.move } : {}), ...(body.reps ? { reps: body.reps } : {}) } : item) } : plan);
    const moreReps = body?.reps !== undefined ? `${body.reps}${step.move.timed ? ' seconds' : ' reps'}` : '';
    const lastStep = stepIndex + 1 >= workout.steps.length;
    if (lastSet && lastStep) { finish(); return; }
    const restFor = step.rest;
    const upNext = lastSet ? workout.steps[stepIndex + 1] : step;
    const jumped = jumpTwo && nextW !== null && weight !== null && nextW - weight > (metric ? (step.move.load === 'barbell' || step.move.load === 'machine' ? 5 : 2) : (step.move.load === 'barbell' || step.move.load === 'machine' ? 10 : 5));
    const why = jumped && !lastSet ? ` That was easy. Going up ${nextW! - weight!} ${unitWord}, to ${nextW}.` : feel === 'easy' && nextW !== null && !lastSet ? ` That looked easy, so let's bump it to ${nextW} ${unitWord}.` : feel === 'hard' && nextW !== null && weight !== null && nextW < weight && !lastSet ? ` Let's drop it to ${nextW} ${unitWord}. No shame in that.` : feel === 'hard' && swapped ? ` Next set, we'll switch to ${swapped.name}. It's a little easier.` : feel === 'easy' && swapped && !lastSet ? ` That looked easy, so next set is ${swapped.name}.` : moreReps && !lastSet ? (feel === 'easy' ? ` That looked easy. Let's go ${moreReps} next set.` : ` Let's make it ${moreReps} next set.`) : '';
    setPhase('rest'); setTimer(restFor); setRunning(true); setPaused(false);
    /* What comes after the rest, fetched during it. */
    { const nextIndex = lastSet ? stepIndex + 1 : stepIndex; const nextSet = lastSet ? 0 : setIndex + 1; const s2 = workout.steps[nextIndex]; if (s2) coach.current?.prefetch(cardLine(s2, nextSet, nextIndex === stepIndex ? (nextW ?? weight) : s2.weight)); }
    say(`${cheer(logged.length)}${why} Take ${restFor >= 60 ? `${Math.floor(restFor / 60)} minute${restFor >= 120 ? 's' : ''}${restFor % 60 ? ` ${restFor % 60} seconds` : ''}` : `${restFor} seconds`}${restFor >= 60 ? ' to recover' : ''}. ${lastSet ? `Next up is ${upNext.move.name}.` : 'Same move next.'} ${logged.length <= 1 ? "Just say ready when you want to go." : "Tell me when you're ready."}`, ['ask', 'ready', 'more', 'heavier', 'lighter', 'skip', 'repeat', 'pause', 'resume', 'end']);
  };
  const afterRest = () => {
    if (!step || !workout) return;
    setRunning(false);
    if (setIndex + 1 < step.sets) {
      const nextSet = setIndex + 1;
      setSetIndex(nextSet); setPhase('card'); setTimer(step.reps); setLearn(false);
      speakCard(stepIndex, nextSet, weights[stepIndex] !== undefined ? weights[stepIndex] : step.weight);
    } else goTo(stepIndex + 1);
  };
  const swap = (way: 'easier' | 'harder') => {
    if (!step || !workout) return;
    const move = swapFor(step, way, have);
    if (!move) { say(way === 'easier' ? 'This is already the easiest version. Take it slower, or do fewer reps.' : 'This is the hardest version for now. Slow it down to make it harder.', CARD_CMDS); return; }
    const updated = { ...workout, steps: workout.steps.map((item, i) => i === stepIndex ? { ...item, move, weight: move.load === 'none' ? null : item.weight } : item) };
    setWorkout(updated); setWeights(map => ({ ...map, [stepIndex]: move.load === 'none' ? null : (map[stepIndex] ?? step.weight) }));
    speakCard(stepIndex, setIndex, move.load === 'none' ? null : weight, updated);
  };
  const bump = (dir: 1 | -1) => {
    if (!step || weight === null) { say('This one has no weight. Say easier or harder to change it.', CARD_CMDS); return; }
    const w = nextWeight(weight, dir > 0 ? 'easy' : 'hard', step.move.load, metric);
    setWeights(map => ({ ...map, [stepIndex]: w }));
    say(`Okay, ${w} ${unitWord} it is.`, CARD_CMDS);
  };
  /* During rest "heavier" means the NEXT set: same move, or the next move
     after its last set. The mic stays on the rest words (ready, more). */
  const REST_CMDS: Command[] = ['ask', 'ready', 'more', 'heavier', 'lighter', 'skip', 'repeat', 'pause', 'resume', 'end'];
  const bumpNext = (dir: 1 | -1) => {
    if (!step || !workout) return;
    const index = setIndex + 1 < step.sets ? stepIndex : stepIndex + 1;
    const target = workout.steps[index]; if (!target) return;
    const from = weights[index] !== undefined ? weights[index] : target.weight;
    if (from === null || from === undefined || target.move.load === 'none') { say('The next one has no weight. Say easier or harder when it starts.', REST_CMDS); return; }
    const w = nextWeight(from, dir > 0 ? 'easy' : 'hard', target.move.load, metric);
    if (w === null) return;
    setWeights(map => ({ ...map, [index]: w }));
    say(`Okay, ${w} ${unitWord} for ${index === stepIndex ? 'the next set' : target.move.name}.`, REST_CMDS);
  };
  const explain = () => {
    if (!step) return;
    setLearn(true);
    say(`Here's how you do it. First, ${step.move.steps[0]} Then, ${step.move.steps[1]} And finally, ${step.move.steps[2]} You should feel it in ${step.move.feel.replace(/\.$/, '').toLowerCase()}. One thing to watch: ${step.move.mistake} Say done when you've finished the set.`, CARD_CMDS);
  };
  const finish = () => {
    writeLive(null); clearResume(); setEndAsk(false);
    coach.current?.hush();
    setRunning(false); setPhase('done');
  };

  /* Save once, when the done screen appears. */
  const saved = useRef(false);
  useEffect(() => {
    if (phase !== 'done' || saved.current || !workout) return;
    saved.current = true;
    const minutesTaken = Math.max(1, Math.round((Date.now() - startedAt) / 60000));
    const main = logged.filter(item => item.feel !== null && !/:(warmup|backoff)$/.test(item.moveId));
    const best = topSetPerMove(main);
    const bodyweightSets = bestBodyweightSets(main);
    const muscles = [...new Set(logged.flatMap(item => item.muscles))];
    const notes = `${fromPlan ? 'Coached' : 'Forge Guided'} · ${fromPlan ? workout.title : workout.focus}. ` + [...new Set(main.map(item => item.name))].map(name => moveNote(name, main.filter(item => item.name === name), unit)).join(' · ');
    if (logged.length) {
      /* A coached run of today's plan is logged as today's plan: its day name,
         its recommendation and split position, and each top set tied to the
         planned one — so the split advances and progression reads it. */
      const link = fromPlan?.link || {};
      const planSetIds = (link.topSetIds || {}) as Record<string, string>;
      const result = addRecord({ date: todayIso(), title: fromPlan ? workout.title : custom ? 'Guided · My workout' : `Guided · ${workout.focus}`, muscles, hasCardio: false, notes, durationMinutes: minutesTaken, ...(bodyweightSets.length ? { bodyweightSets } : {}),
        ...(fromPlan ? { recommendationId: link.recommendationId as string | undefined, splitId: link.splitId as string | undefined, splitDayId: link.splitDayId as string | undefined, splitPosition: link.splitPosition as number | undefined, selectedRecommendationTopSetIds: Object.values(planSetIds) } : {}),
        topSets: [...best.values()].map(item => ({ muscle: item.muscles[0] || 'Full body', lift: item.name, weight: item.weight as number, reps: item.reps, completed: true, ...(planSetIds[item.name] ? { recommendationTopSetId: planSetIds[item.name] } : {}) })) });
      /* HOW EACH TOP SET FELT, carried over: the coach's easy and right are
         the log's Easy and Good. Its "hard" is not carried: in a guided set it
         can mean form or general tiredness as much as a grinder, and the
         coach already lightened the next set for it. */
      for (const item of best.values()) if (item.feel === 'easy' || item.feel === 'right') setEffort(todayIso(), item.name, item.feel === 'right' ? 'good' : 'easy');
      setSavedNote(result.ok ? 'Saved to your log.' : 'Already in your log.');
      /* Read after the effort is saved: the number the next workout will use. */
      /* A plan day names the plan's own next weight (the top-set wave the next
         plan day loads from); a free-form Coach me session keeps Guided's. */
      setNextTimes(fromPlan ? planNextTimes([...best.values()], result.ok ? [...records, result.record] : records, goals, todayIso()) : nextTimeWeights([...best.values()], todayIso(), metric));
      /* The coach remembers how each lift's LAST set felt (row coach-memory-2026-11). */
      const lastFeel = new Map<string, LoggedSet>();
      for (const item of main) if (!item.timed) lastFeel.set(item.name, item);
      void rememberGuidedFeel([...lastFeel.values()].map(item => ({ lift: item.name, weight: item.weight, reps: item.reps, feel: item.feel })), unit);
      write(COUNT_KEY, read<number>(COUNT_KEY, 0) + 1);
      if (!fromPlan && !custom) write(LAST_KEY, { focus: workout.focus, moves: workout.steps.map(item => item.move.id) });
      if (fromPlan) { try { sessionStorage.removeItem(FROM_PLAN_KEY); } catch { /* fine */ } }
    }
    const sets = main.length;
    coach.current?.farewell(logged.length ? `And that's the workout! ${sets} sets in ${minutesTaken} minutes. Seriously, great job today. It's all saved for you.` : "No problem. Come back whenever you're ready.");
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- Timers: rest counts down; a timed move counts down once started ---- */
  useEffect(() => {
    if (!running || paused) return;
    const id = window.setInterval(() => setTimer(t => t - 1), 1000);
    return () => window.clearInterval(id);
  }, [running, paused]);
  useEffect(() => {
    if (!running || paused) return;
    if (phase === 'rest') {
      if (timer === 10) coach.current?.aside('Ten seconds.');
      if (timer <= 0) afterRest();
    }
    if (phase === 'card' && step?.move.timed) {
      if (timer === 3) coach.current?.aside('Three, two, one.');
      if (timer <= 0) { coach.current?.aside('Done. Nice.'); setDone(); }
      else if (step.move.perSide && step.part === 'main' && timer === Math.floor(step.reps / 2)) coach.current?.aside('Switch sides.');
    }
  }, [timer]); // eslint-disable-line react-hooks/exhaustive-deps

  /* "Go" keeps listening, so "done", "pause" or "end" work mid-plank. */
  const startTimed = () => { if (!step?.move.timed) return; setTimer(step.reps); setRunning(true); setPaused(false); say('Okay, go!', CARD_CMDS); };

  /* ---- Voice commands, read against the latest state ---- */
  const commandRef = useRef<(command: Command, heard: string) => void>(() => {});
  commandRef.current = (command: Command, heardText: string) => {
    misses.current = 0; setUnknown(null);
    if (command === 'ask') { const question = heardText.replace(/^\s*(hey |ok |okay )?coach[,:]?\s*/i, '').replace(/^\s*ask (the )?coach\s*/i, '').replace(/^\s*question[,:]?\s*/i, '').trim(); if (question.split(/\s+/).length >= 2) void askCoach(question); else { setAskOpen(true); coach.current!.freeText = true; say('Yes? Ask me anything.', ['end']); } return; }
    if (command === 'end') { finish(); return; }
    if (command === 'repeat') { say(lastLine.current.text, lastLine.current.listen); return; }
    if (command === 'pause') { setPaused(true); say("Paused. Say resume when you're ready.", ['resume', 'ready', 'end']); return; }
    if (command === 'resume') { setPaused(false); say('Back to it.', lastLine.current.listen); return; }
    if (phase === 'card') {
      if (command === 'done') { if (step?.move.timed && running) { setDone(); return; } setDone(); return; }
      if (command === 'ready' || command === 'start') { if (step?.move.timed && !running) startTimed(); else if (!step?.move.timed) setDone(); return; }
      if (command === 'how') { explain(); return; }
      if (command === 'easier' || command === 'harder') { swap(command); return; }
      if (command === 'heavier') { bump(1); return; }
      if (command === 'lighter') { bump(-1); return; }
      if (command === 'skip') { if (step?.accessory) noteSkipped(step.accessory, skippedThisWorkout.current); goTo(stepIndex + 1); return; }
    }
    if (phase === 'feel') {
      if (command === 'easy') answer('easy', saidWayEasy(heardText));
      if (command === 'right') answer('right');
      if (command === 'hard') answer('hard');
      return;
    }
    if (phase === 'rest') {
      if (command === 'ready' || command === 'skip') { afterRest(); return; }
      /* "Too easy, go heavier" between sets changes the next set's weight. */
      if (command === 'heavier') { bumpNext(1); return; }
      if (command === 'lighter') { bumpNext(-1); return; }
      if (command === 'more') { setTimer(t => t + 30); say('Sure, thirty more seconds.', REST_CMDS); return; }
    }
  };
  /* "I just did 400 pounds for six reps" on a card: that is the set. Logged
     as said, then the usual feel question. A warm-up card with a report at or
     above the working weight was the top set, so it is logged as that. */
  const reportRef = useRef<(text: string) => boolean>(() => false);
  reportRef.current = (text: string) => {
    if (phase !== 'card' || !step || !workout || step.move.timed) return false;
    const said = parseSetReport(text);
    if (!said) return false;
    let w = said.weight;
    if (w !== null && said.unit && (said.unit === 'kg') !== metric) w = metric ? Math.round(w * 0.4536 / 2.5) * 2.5 : Math.round(w * 2.2046 / 5) * 5;
    if (step.move.load === 'none' || weight === null) w = null;
    if (w === null && said.reps === null) return false;
    misses.current = 0; setUnknown(null); setRunning(false);
    let at = stepIndex;
    if (step.part !== 'main' && step.move.id.endsWith(':warmup') && w !== null) {
      const id = step.move.id.replace(/:warmup$/, '');
      const top = workout.steps.findIndex((item, i) => i > stepIndex && item.part === 'main' && item.move.id === id);
      const topWeight = top >= 0 ? (weights[top] !== undefined ? weights[top] : workout.steps[top].weight) : null;
      if (top >= 0 && topWeight !== null && w >= topWeight) at = top;
    }
    const target = workout.steps[at];
    reported.current = { ...(said.reps !== null ? { reps: said.reps } : {}), ...(w !== null ? { weight: w } : {}) };
    if (w !== null) setWeights(map => ({ ...map, [at]: w! }));
    const got = `Got it${w !== null ? `, ${w} ${unitWord}` : ''}${said.reps !== null ? ` for ${said.reps}` : ''}.`;
    if (target.part !== 'main') { record(null); goTo(at + 1); return true; }
    if (at !== stepIndex) { setStepIndex(at); setSetIndex(0); }
    setPhase('feel');
    say(`${got} ${FEEL_LINE}`, ['ask', 'easy', 'right', 'hard', 'repeat', 'end']);
    return true;
  };
  useEffect(() => { coach.current?.on((command, heardText) => commandRef.current(command, heardText)); if (coach.current) coach.current.onSetReport = text => reportRef.current(text); }, []);

  const active = (phase === 'card' || phase === 'feel' || phase === 'rest') && Boolean(workout);
  const leave = () => { writeLive(null); coach.current?.stop(); navigate('/'); };
  /* The X during a workout asks first: save what was done, keep it to
     resume later, or carry on. */
  const close = () => { if (active) { setEndAsk(true); return; } leave(); };
  useEffect(() => {
    if (!active || !workout) return;
    const at = resumePoint(stepIndex, setIndex, workout.steps[stepIndex]?.sets ?? 1, phase);
    if (!workout.steps[at.stepIndex]) { clearResume(); return; }
    write(RESUME_KEY, { workout, stepIndex: at.stepIndex, setIndex: at.setIndex, weights, logged, startedAt, custom, savedAt: Date.now() } satisfies SavedSession);
  }, [active, workout, stepIndex, setIndex, weights, logged, startedAt, custom, phase]);
  /* LIVE WORKOUT TICKER: the lock screen / Dynamic Island card on iPhone.
     Started when the workout starts, updated on every move, set and rest,
     ended when it is saved or put away. Rest counts down to a fixed end time
     (moved only when +30 is added), so it keeps counting in the background. */
  const restEnd = useRef(0);
  const prevTimer = useRef(0);
  const prevPhase = useRef<Phase>(phase);
  const tickerState = (): TickerState | null => {
    if (!workout) return null;
    const total = workout.steps.length;
    const done = Math.min(total, stepIndex);
    if (phase === 'done') return { title: 'Workout done', detail: `${logged.length} sets`, phase: 'done', done: total, total, short: 'Done' };
    const current = workout.steps[stepIndex];
    if (!current) return null;
    if (phase === 'rest') {
      const lastSet = setIndex + 1 >= current.sets;
      const next = lastSet ? workout.steps[stepIndex + 1] : current;
      return { title: 'Rest', detail: next ? `Next: ${next.move.name}${next === current ? ` · set ${setIndex + 2} of ${current.sets}` : ''}` : 'Last one done', phase: 'rest', restEndsAt: restEnd.current, done: lastSet ? done + 1 : done, total, short: 'Rest' };
    }
    const w = weights[stepIndex] ?? current.weight;
    const detail = phase === 'feel' ? 'How did that feel?' : `${current.sets > 1 ? `Set ${setIndex + 1} of ${current.sets} · ` : ''}${amountText(current)}${w !== null && w !== undefined ? ` · ${w} ${metric ? 'kg' : 'lb'}` : ''}`;
    return { title: current.move.name, detail, phase: paused ? 'paused' : 'work', done, total, short: paused ? 'Paused' : phase === 'feel' ? 'Feel?' : current.part !== 'main' ? (current.part === 'warmup' ? 'Warm' : 'Cool') : current.sets > 1 ? `${setIndex + 1}/${current.sets}` : 'Go' };
  };
  useEffect(() => {
    /* The rest end moves only when rest starts or +30 is added; the per-second
       tick is iOS's job, and an unchanged card is not re-sent. */
    if (phase === 'rest' && (prevPhase.current !== 'rest' || timer > prevTimer.current + 1)) restEnd.current = Date.now() + timer * 1000;
    prevTimer.current = timer; prevPhase.current = phase;
    const state = tickerState();
    if (active && state) {
      if (!tickerLive()) tickerStart(workout?.title || 'Workout', startedAt || Date.now(), state);
      else tickerUpdate(state);
    } else if (!active && tickerLive()) {
      const done = phase === 'done' && state ? state : { title: 'Workout', detail: '', phase: 'done' as const, done: 0, total: 0 };
      tickerEnd(phase === 'done', done);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, phase, stepIndex, setIndex, paused, logged.length, weights, workout, timer]);
  useEffect(() => () => { if (tickerLive()) tickerEnd(false, { title: 'Workout', detail: '', phase: 'done', done: 0, total: 0 }); }, []);
  /* THE BACKGROUND COACH (iPhone app). While she is in another app, iPhone
     pauses this page, so the native side runs the next part of the workout
     from a script kept up to date here: each move's line, "How'd that feel?",
     the rest, the next set — with the coach's recorded voice. When she comes
     back, the page takes what happened (sets done, how they felt) and picks up
     where the native coach is. */
  const scriptRef = useRef<ScriptBeat[]>([]);
  const sentAudio = useRef(new Set<string>());
  const timeWords = (secs: number) => secs >= 60 ? `${Math.floor(secs / 60)} minute${secs >= 120 ? 's' : ''}${secs % 60 ? ` ${secs % 60} seconds` : ''}` : `${secs} seconds`;
  const buildScript = (): ScriptBeat[] => {
    if (!workout || !step) return [];
    const beats: ScriptBeat[] = [];
    const total = workout.steps.length;
    let count = logged.length;
    for (let s = stepIndex; s < total && beats.length < 16; s += 1) {
      const item = workout.steps[s];
      const w = weights[s] !== undefined ? weights[s] : item.weight;
      for (let n = s === stepIndex ? setIndex : 0; n < item.sets && beats.length < 16; n += 1) {
        const here = s === stepIndex && n === setIndex;
        const amount = `${item.sets > 1 ? `Set ${n + 1} of ${item.sets} · ` : ''}${amountText(item)}${w !== null && w !== undefined ? ` · ${w} ${metric ? 'kg' : 'lb'}` : ''}`;
        const ticker = { title: item.move.name, detail: amount, done: s, total, short: item.part !== 'main' ? (item.part === 'warmup' ? 'Warm' : 'Cool') : item.sets > 1 ? `${n + 1}/${item.sets}` : 'Go' };
        if (!(here && (phase === 'feel' || phase === 'rest'))) beats.push({ id: `card:${s}:${n}:${w ?? ''}`, kind: 'card', line: cardLine(item, n, w ?? null, null), seconds: item.move.timed ? item.reps : 0, timed: Boolean(item.move.timed), perSide: Boolean(item.move.perSide && item.part === 'main'), step: s, set: n, ticker });
        if (item.part !== 'main') continue;
        if (!(here && phase === 'rest')) beats.push({ id: `feel:${s}:${n}`, kind: 'feel', line: FEEL_LINE, seconds: 0, timed: false, perSide: false, step: s, set: n, ticker: { ...ticker, detail: 'How did that feel?', short: 'Feel?' } });
        const lastSet = n + 1 >= item.sets;
        if (lastSet && s + 1 >= total) break;
        const upNext = lastSet ? workout.steps[s + 1] : item;
        const line = `${cheer(count)} Take ${timeWords(item.rest)}${item.rest >= 60 ? ' to recover' : ''}. ${lastSet ? `Next up is ${upNext.move.name}.` : 'Same move next.'} Tell me when you're ready.`;
        count += 1;
        beats.push({ id: `rest:${s}:${n}:${count}`, kind: 'rest', line, seconds: item.rest, timed: false, perSide: false, step: s, set: n, ticker: { title: 'Rest', detail: `Next: ${upNext.move.name}`, done: lastSet ? s + 1 : s, total, short: 'Rest' } });
      }
    }
    if (beats.length < 16 && workout.steps.length) {
      const lastStep = workout.steps[total - 1];
      const reachesEnd = beats.some(beat => beat.step === total - 1 && beat.set === lastStep.sets - 1);
      if (reachesEnd) beats.push({ id: 'end', kind: 'end', line: "That's the whole workout. Amazing work. Open Forge and I'll save it for you.", seconds: 0, timed: false, perSide: false, step: total - 1, set: lastStep.sets - 1, ticker: { title: 'Workout done', detail: 'Open Forge to save it', done: total, total, short: 'Done' } });
    }
    return beats;
  };
  useEffect(() => {
    const c = coach.current;
    if (!nativeVoice || !c?.native || !active) return;
    const beats = buildScript();
    scriptRef.current = beats;
    const timedEndsAt = phase === 'card' && running && step?.move.timed ? Date.now() + timer * 1000 : 0;
    void nativeVoice.setScript({ beats, entered: true, restEndsAt: phase === 'rest' ? restEnd.current : 0, timedEndsAt });
    for (const beat of beats) {
      const key = `${beat.id}|${beat.line}`;
      if (sentAudio.current.has(key)) continue;
      sentAudio.current.add(key);
      void c.audioFor(beat.line).then(audio => { if (audio) void nativeVoice?.setAudio({ id: beat.id, audio }); else sentAudio.current.delete(key); });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, phase, stepIndex, setIndex, weights, workout, logged.length, running, voiceState.listening]);
  /* The short lines the background coach says between beats. */
  useEffect(() => {
    const c = coach.current;
    if (!nativeVoice || !c?.native) return;
    for (const line of ['Okay, go!', 'Ten seconds.', 'Done. Nice.', 'Switch sides.', 'Sure, thirty more seconds.']) void c.audioFor(line).then(audio => { if (audio) void nativeVoice?.setAudio({ id: `fx:${line}`, audio }); });
  }, [voiceState.listening]); // eslint-disable-line react-hooks/exhaustive-deps
  /* Back in Forge: take what the background coach did and carry on from there. */
  useEffect(() => {
    if (!nativeVoice) return;
    const catchUp = async () => {
      if (document.visibilityState !== 'visible' || !workout) return;
      const result = await nativeVoice!.takeBackground().catch(() => null);
      if (!result?.ran) { coach.current?.nativeResumed(); return; }
      const beats = scriptRef.current;
      const nextWeights = { ...weights };
      const added: LoggedSet[] = [];
      for (const entry of result.log) {
        if (entry.type !== 'set' || entry.step === undefined) continue;
        const item = workout.steps[entry.step]; if (!item) continue;
        const used = nextWeights[entry.step] !== undefined ? nextWeights[entry.step] : item.weight;
        const feel = entry.feel ?? null;
        added.push({ moveId: item.move.id, name: item.move.name, muscles: item.move.muscles, reps: item.reps, weight: used ?? null, feel, timed: Boolean(item.move.timed) });
        if (feel && item.part === 'main' && entry.set !== undefined && entry.set + 1 < item.sets) {
          const w = nextWeight(used ?? null, feel, item.move.load, metric);
          if (w !== null) { nextWeights[entry.step] = w; const remembered = read<Record<string, number>>(WEIGHTS_KEY, {}); remembered[item.move.id] = w; write(WEIGHTS_KEY, remembered); }
        }
      }
      if (added.length) setLogged(list => [...list, ...added]);
      setWeights(nextWeights);
      const beat = beats[result.index];
      if (!beat || beat.kind === 'end') { coach.current?.nativeResumed(); finish(); return; }
      const item = workout.steps[beat.step];
      setStepIndex(beat.step); setSetIndex(beat.set); setPaused(false);
      if (beat.kind === 'rest') {
        const left = result.restEndsAt ? Math.max(1, Math.round((result.restEndsAt - Date.now()) / 1000)) : beat.seconds;
        restEnd.current = result.restEndsAt || Date.now() + beat.seconds * 1000;
        setPhase('rest'); setTimer(left); setRunning(true);
      } else if (beat.kind === 'feel') { setPhase('feel'); setRunning(false); }
      else {
        const timedLeft = result.timedEndsAt ? Math.max(1, Math.round((result.timedEndsAt - Date.now()) / 1000)) : 0;
        setPhase('card'); setTimer(timedLeft || item.reps); setRunning(Boolean(timedLeft));
      }
      const listen: Command[] = beat.kind === 'feel' ? ['ask', 'easy', 'right', 'hard', 'repeat', 'end'] : beat.kind === 'rest' ? ['ask', 'ready', 'more', 'heavier', 'lighter', 'skip', 'repeat', 'pause', 'resume', 'end'] : CARD_CMDS;
      lastLine.current = { text: beat.line, listen };
      coach.current?.nativeResumed(listen);
    };
    const onVisible = () => { void catchUp(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workout, weights, stepIndex, setIndex, phase]);
  const resumeNow = () => {
    if (!resume) return;
    const saved = resume; setResume(null);
    const s = saved.workout.steps[saved.stepIndex]; if (!s) { clearResume(); return; }
    coach.current?.unlockAudio(); openEars();
    setWorkout(saved.workout); setCustom(saved.custom); setStepIndex(saved.stepIndex); setSetIndex(saved.setIndex); setWeights(saved.weights); setLogged(saved.logged); setStartedAt(saved.startedAt || Date.now());
    setTimer(s.reps); setRunning(false); setPhase('card');
    hintSaid.current = true; /* already heard earlier in this workout */
    const w = saved.weights[saved.stepIndex] ?? s.weight;
    say(`Welcome back. ${cardLine(s, saved.setIndex, w)}`, CARD_CMDS);
  };
  const endSheet = endAsk ? <div className="gd-sheet-back" onClick={event => { if (event.target === event.currentTarget) setEndAsk(false); }}>
      <section className="gd-sheet" role="dialog" aria-modal="true" aria-labelledby="gd-end-title">
        <h2 id="gd-end-title">End this workout?</h2>
        <p className="gd-lead">{logged.length ? `You've done ${logged.length} set${logged.length === 1 ? '' : 's'}. Save them, or keep the workout to finish later.` : 'Nothing is logged yet. You can come back and pick up right here.'}</p>
        {logged.length > 0 && <button type="button" className="gd-cta" onClick={finish}>Save and end</button>}
        <button type="button" className={logged.length ? 'gd-secondary' : 'gd-cta'} onClick={() => { setEndAsk(false); leave(); }}>Pause, finish later</button>
        <button type="button" className="gd-secondary" onClick={() => setEndAsk(false)}>Keep going</button>
      </section>
    </div> : null;

  /* ---------- Screens ---------- */
  const frame = (content: ReactNode, tone = '') => createPortal(<div className={`guided ${tone}`} role="dialog" aria-modal="true" aria-label="Forge Guided">{content}</div>, document.body);
  const top = (onBack?: () => void, right?: ReactNode) => <div className="gd-top">
    {onBack ? <button type="button" className="gd-round" aria-label="Back" onClick={onBack}><Svg d="M15 5l-7 7 7 7" size={20} stroke={2.4} /></button> : <button type="button" className="gd-round" aria-label="Close" onClick={close}><Svg d="M6 6l12 12M18 6L6 18" size={18} stroke={2.4} /></button>}
    <span className="gd-top-fill" />
    {right}
  </div>;
  const voiceToggles = <>
  <div className="gd-voice-row">
    {(['coral', 'ash'] as CoachVoice[]).map(voice => <button type="button" key={voice} className={coachVoice === voice ? 'gd-chip on' : 'gd-chip'} aria-pressed={coachVoice === voice} onClick={() => pickVoice(voice)}>{VOICE_LABEL[voice]}</button>)}
  </div>
  <div className="gd-voice-row">
    <button type="button" className={voiceOn ? 'gd-pill on' : 'gd-pill'} aria-pressed={voiceOn} onClick={() => setVoiceOn(v => !v)}><Svg d="M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" size={16} />Coach voice</button>
    {voiceInput() && <button type="button" className={handsFree ? 'gd-pill on' : 'gd-pill'} aria-pressed={handsFree} onClick={() => setHandsFree(v => !v)}><Svg d={MIC} size={16} />Hands-free</button>}
  </div>
  </>;

  /* A workout left part-way: offer to pick it back up, before anything else. */
  if (resume && !active && phase !== 'done') {
    const s = resume.workout.steps[resume.stepIndex];
    const doneSets = resume.logged.length;
    return frame(<div className="gd-screen">
      {top()}
      <span className="gd-badge">WORKOUT IN PROGRESS</span>
      <h1>Pick up where you left off?</h1>
      <p className="gd-lead">{resume.workout.title || resume.workout.focus}{s ? ` · ${s.move.name}, set ${resume.setIndex + 1} of ${s.sets}` : ''}. {doneSets} set{doneSets === 1 ? '' : 's'} done so far.</p>
      <button type="button" className="gd-cta" onClick={resumeNow}><Svg d="M7 4v16l13-8z" size={18} />Resume workout</button>
      <button type="button" className="gd-secondary" onClick={() => { clearResume(); setResume(null); }}>Start a new one</button>
    </div>);
  }
  if (phase === 'setup') {
    const toggle = (key: 'styles' | 'vibe' | 'gear', value: string) => setDraft(d => ({ ...d, [key]: (d[key] as string[]).includes(value) ? (d[key] as string[]).filter(x => x !== value) : [...(d[key] as string[]), value] }));
    const next = () => { if (setupStep < 2 && !editOne) setSetupStep(s => s + 1); else { setEditOne(false); write(PREFS_KEY, draft); setPrefs(draft); setTodayStyle(draft.styles[0] || 'Strength'); setFocus(suggestFocus(last.focus, draft)); setPhase('today'); } };
    const ready = setupStep !== 0 || draft.styles.length > 0;
    return frame(<div className="gd-screen">
      {top(editOne ? () => { setEditOne(false); setPhase('today'); } : setupStep ? () => setSetupStep(s => s - 1) : prefs ? () => setPhase('today') : undefined, editOne ? undefined : <span className="gd-count">{setupStep + 1}/3</span>)}
      {!editOne && <div className="gd-bar"><i style={{ width: `${((setupStep + 1) / 3) * 100}%` }} /></div>}
      {setupStep === 0 && <>
        <h1>What do you enjoy?</h1><p className="gd-lead">Pick as many as you like.</p>
        <div className="gd-tiles">{STYLES.map(([label, icon]) => { const on = draft.styles.includes(label); return <button type="button" key={label} className={on ? 'gd-tile on' : 'gd-tile'} aria-pressed={on} onClick={() => toggle('styles', label)}><span className="gd-ic"><Svg d={icon} size={22} stroke={1.9} /></span><strong>{label}</strong></button>; })}</div>
        <h2>Your style</h2>
        <div className="gd-chips">{VIBES.map(label => { const on = draft.vibe.includes(label); return <button type="button" key={label} className={on ? 'gd-chip on' : 'gd-chip'} aria-pressed={on} onClick={() => toggle('vibe', label)}>{label}</button>; })}</div>
      </>}
      {setupStep === 1 && <>
        <h1>Where do you train?</h1>
        <div className="gd-list">{PLACES.map(([label, copy]) => { const on = draft.place === label; return <button type="button" key={label} className={on ? 'gd-opt on' : 'gd-opt'} aria-pressed={on} onClick={() => setDraft(d => ({ ...d, place: label }))}><span><strong>{label}</strong><small>{copy}</small></span></button>; })}</div>
        {draft.place === 'Home' && <><h2>What do you have?</h2><div className="gd-chips">{GEAR.map(label => { const on = draft.gear.includes(label); return <button type="button" key={label} className={on ? 'gd-chip on' : 'gd-chip'} aria-pressed={on} onClick={() => toggle('gear', label)}>{label}</button>; })}</div></>}
      </>}
      {setupStep === 2 && <>
        <h1>How much have you trained?</h1><p className="gd-lead">No wrong answer. Forge starts easy and learns from how each set feels.</p>
        <div className="gd-list">{LEVELS.map(([label, copy]) => { const on = draft.level === label; return <button type="button" key={label} className={on ? 'gd-opt on' : 'gd-opt'} aria-pressed={on} onClick={() => setDraft(d => ({ ...d, level: label }))}><span><strong>{label}</strong><small>{copy}</small></span></button>; })}</div>
      </>}
      <button type="button" className="gd-cta" disabled={!ready} onClick={next}>{editOne ? 'Save' : setupStep < 2 ? 'Continue' : 'Done'}</button>
    </div>);
  }

  if (phase === 'locked') return frame(<div className="gd-screen">
    {top()}
    <span className="gd-badge">{FREE_WORKOUTS} FREE WORKOUTS DONE</span>
    <h1>Keep your coach.</h1>
    <p className="gd-lead">Forge Pro builds a new workout every day and talks you through every set.</p>
    <button type="button" className="gd-cta" onClick={() => { coach.current?.stop(); navigate('/profile?view=billing'); }}>Start my 7-day free trial</button>
  </div>);

  if (phase === 'today' && prefs) return frame(<div className="gd-screen">
    {top()}
    <h1>Ready when you are.</h1>
    <h2>What kind of workout?</h2>
    <div className="gd-chips">{STYLES.map(([label]) => <button type="button" key={label} className={todayStyle === label ? 'gd-chip on' : 'gd-chip'} aria-pressed={todayStyle === label} onClick={() => { setTodayStyle(label); if (label === 'Stretch & mobility') setFocus('Stretch it out'); else if (focus === 'Stretch it out') setFocus(suggestFocus(last.focus, prefs)); }}>{label}</button>)}</div>
    <h2>How much time do you have?</h2>
    <div className="gd-times">{[20, 30, 45, 60].map(m => <button type="button" key={m} className={minutes === m ? 'gd-time on' : 'gd-time'} aria-pressed={minutes === m} onClick={() => setMinutes(m)}>{m} min</button>)}</div>
    <div className="gd-card">
      <span className="gd-eyebrow">YOUR COACH PICKED</span>
      <strong className="gd-focus">{focus} · {minutes} min</strong>
      {last.focus && <p className="gd-muted">Last time was {last.focus.toLowerCase()}, so today is {focus.toLowerCase()}.</p>}
      <span className="gd-small">Rather do something else?</span>
      <div className="gd-chips">{FOCUSES.map(item => <button type="button" key={item} className={focus === item ? 'gd-chip on' : 'gd-chip'} aria-pressed={focus === item} onClick={() => setFocus(item)}>{item}</button>)}</div>
    </div>
    {/* HER SETUP, ALWAYS IN VIEW. It used to be asked once and then hidden
        behind a small link; now it is a card she can change any time. */}
    <div className="gd-setup">
      <div className="gd-setup-row"><span>Where</span><b>{prefs.place === 'Home' ? `Home${prefs.gear.length ? ` · ${prefs.gear.join(', ').toLowerCase()}` : ' · no equipment'}` : prefs.place === 'Gym' ? 'Gym' : 'Anywhere · no equipment'}</b><button type="button" className="gd-link" onClick={() => { setDraft(prefs); setEditOne(true); setSetupStep(1); setPhase('setup'); }}>Change</button></div>
      <div className="gd-setup-row"><span>Level</span><b>{prefs.level}</b><button type="button" className="gd-link" onClick={() => { setDraft(prefs); setEditOne(true); setSetupStep(2); setPhase('setup'); }}>Change</button></div>
      <div className="gd-setup-row"><span>Likes</span><b>{[...prefs.styles, ...prefs.vibe].join(', ') || 'Not set'}</b><button type="button" className="gd-link" onClick={() => { setDraft(prefs); setEditOne(true); setSetupStep(0); setPhase('setup'); }}>Change</button></div>
    </div>
    {voiceToggles}
    {handsFree && voiceInput() && <p className="gd-muted gd-voice-learn">
      <button type="button" className="gd-link" onClick={() => { setMicAsk(true); if (mic === 'granted') { openEars(); runCheck(0); } }}>Voice check</button>
      {learnedCount > 0 && <> · Knows {learnedCount} way{learnedCount === 1 ? '' : 's'} you say things · <button type="button" className="gd-link" onClick={() => { forgetVoice(); coach.current?.reloadMemory(); setLearnedCount(0); }}>Reset</button></>}
    </p>}
    {micSheet}
    {!isPro && <p className="gd-muted center">{freeLeft > 0 ? `${freeLeft} free guided workout${freeLeft === 1 ? '' : 's'} left` : 'Your free workouts are used up'}</p>}
    <button type="button" className="gd-cta" onClick={() => { setCustom(false); build(); }}>Build my workout</button>
    <button type="button" className="gd-secondary" onClick={() => setPhase('custom')}>Build my own</button>
  </div>);

  if (phase === 'custom' && prefs) {
    const groupPatterns = PICK_GROUPS.find(([name]) => name === pickGroup)?.[1] || [];
    const list = MOVES.filter(move => groupPatterns.includes(move.pattern) && canDo(move, have));
    const toggle = (id: string) => setPicks(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
    return frame(<div className="gd-screen">
      {top(() => setPhase('today'))}
      <h1>Build my own</h1>
      <p className="gd-lead">Tap moves in the order you want them. Your coach sets the reps and weight and talks you through it.</p>
      <div className="gd-chips gd-pick-groups">{PICK_GROUPS.map(([name, patterns]) => { const count = picks.filter(id => patterns.includes(MOVES.find(move => move.id === id)?.pattern as Pattern)).length; return <button type="button" key={name} className={pickGroup === name ? 'gd-chip on' : 'gd-chip'} aria-pressed={pickGroup === name} onClick={() => setPickGroup(name)}>{name}{count ? ` · ${count}` : ''}</button>; })}</div>
      <div className="gd-moves gd-pick-list">{list.length ? list.map(move => { const order = picks.indexOf(move.id); return <button type="button" key={move.id} className={order >= 0 ? 'gd-move gd-pick on' : 'gd-move gd-pick'} aria-pressed={order >= 0} onClick={() => toggle(move.id)}>
        <img src={photoUrl(move, 1)} alt="" />
        <span><strong>{move.name}</strong><small>{move.muscles.join(', ')}</small></span>
        <i className="gd-pick-mark" aria-hidden="true">{order >= 0 ? order + 1 : '+'}</i>
      </button>; }) : <p className="gd-muted">No moves here for your equipment. Change it under Where on the last screen.</p>}</div>
      {picks.length > 0 && <button type="button" className="gd-link gd-pick-clear" onClick={() => setPicks([])}>Clear all</button>}
      <button type="button" className="gd-cta gd-pick-go" disabled={!picks.length} onClick={buildCustom}>{picks.length ? `Next · ${picks.length} move${picks.length === 1 ? '' : 's'}` : 'Pick at least one move'}</button>
    </div>);
  }

  if (phase === 'preview' && workout) return frame(<div className="gd-screen">
    {top(fromPlan ? undefined : () => setPhase(custom ? 'custom' : 'today'))}
    <h1>{workout.title}</h1>
    <p className="gd-lead strong">About {fromPlan ? workout.minutes : estimateMinutes(workout)} min · {workout.steps.length} moves</p>
    <div className="gd-moves">{workout.steps.map((item, index) => <div className="gd-move" key={`${item.move.id}-${index}`}>
      {item.move.photo ? <img src={photoUrl(item.move, 1)} alt="" /> : <span className="gd-move-map"><BodyMap move={item.move} /></span>}
      <span><strong>{item.move.name}</strong><small>{item.part === 'warmup' ? 'Warm-up · ' : item.part === 'cooldown' ? 'Cool-down · ' : (item.sets === 1 ? (fromPlan ? 'Top set · ' : '1 set × ') : `${item.sets} sets × `)}{amountText(item)}{item.weight !== null ? ` · ${item.weight} ${unit}` : ''}</small></span>
    </div>)}</div>
    <p className="gd-muted">Weights are a starting guess. Tell the coach how each set felt and the next one adjusts.</p>
    {!fromPlan && (custom ? <button type="button" className="gd-secondary" onClick={() => setPhase('custom')}>Edit moves</button> : <button type="button" className="gd-secondary" onClick={() => build()}>Shuffle moves</button>)}
    <button type="button" className="gd-cta" onClick={() => { if (handsFree && voiceInput() && mic !== 'granted') setMicAsk(true); else start(); }}><Svg d="M7 4v16l13-8z" size={18} />Start</button>
    {micSheet}
  </div>);

  if (phase === 'done' && workout) {
    const main = logged.filter(item => item.feel !== null);
    return frame(<div className="gd-screen">
      <span className="gd-check"><Svg d="M5 12.5 10 17l9-10" size={38} stroke={2.8} /></span>
      <h1>{main.length ? 'You did it.' : 'Workout ended.'}</h1>
      <div className="gd-stats">
        <div><strong>{Math.max(1, Math.round((Date.now() - startedAt) / 60000))}</strong><span>minutes</span></div>
        <div><strong>{new Set(logged.map(item => item.moveId.replace(/:(warmup|backoff)$/, ''))).size}</strong><span>moves</span></div>
        <div><strong>{main.length}</strong><span>sets</span></div>
      </div>
      {nextTimes.length > 0 && <div className="gd-card"><span className="gd-eyebrow">NEXT TIME</span>{nextTimes.map(item => <p key={item.moveId} className="gd-note"><Svg d={item.weight > item.was ? 'M12 19V5M5 12l7-7 7 7' : 'M12 5v14M5 12l7 7 7-7'} size={16} />{item.name}: {item.weight} {unit} next time</p>)}</div>}
      {savedNote && <p className="gd-saved"><Svg d="M5 12.5 10 17l9-10" size={18} />{savedNote}</p>}
      <button type="button" className="gd-cta" onClick={close}>Finish</button>
    </div>);
  }

  if (!workout || !step) return frame(<div className="gd-screen">{top()}<p className="gd-lead">Loading…</p></div>);

  const progress = <div className="gd-dots" aria-label={`Move ${stepIndex + 1} of ${workout.steps.length}`}>{workout.steps.map((_, i) => <span key={i} className={i < stepIndex ? 'done' : i === stepIndex ? 'now' : ''} />)}</div>;
  /* On iPhone the mic badge is a button: tap it, say it (tap to talk, voice.ts). */
  const tapTalk = Boolean(coach.current?.tapToTalk);
  const listenBadge = handsFree && voiceInput()
    ? tapTalk
      ? <button type="button" className={voiceState.listening ? 'gd-listen gd-talk on' : 'gd-listen gd-talk'} aria-pressed={voiceState.listening} onClick={() => { coach.current?.unlockAudio(); if (coach.current?.mode === 'phone') openEars(); coach.current?.talkNow(); }}><Svg d={MIC} size={16} stroke={2.4} />{voiceState.listening ? 'Listening…' : 'Tap to talk'}</button>
      : <span className={voiceState.listening ? 'gd-listen on' : 'gd-listen'}><Svg d={MIC} size={14} stroke={2.4} />{voiceState.speaking ? 'Coach talking' : voiceState.listening ? 'Listening' : 'Mic'}</span>
    : null;

  if (phase === 'rest') {
    const total = Math.max(1, step.rest);
    const upNext = setIndex + 1 < step.sets ? step : workout.steps[stepIndex + 1];
    const upNextW = upNext === step ? weight : upNext ? (weights[stepIndex + 1] !== undefined ? weights[stepIndex + 1] : upNext.weight) : null;
    return frame(<div className="gd-screen gd-restscreen">
      {top(undefined, listenBadge)}
      <div className="gd-ring">
        <svg viewBox="0 0 260 260" aria-hidden="true"><circle cx="130" cy="130" r="110" className="track" /><circle cx="130" cy="130" r="110" className="fill" strokeDasharray="691" strokeDashoffset={691 * (1 - Math.max(0, timer) / total)} /></svg>
        <div><strong role="timer">{clock(Math.max(0, timer))}</strong><span>{paused ? 'Paused' : 'Rest. Breathe.'}</span></div>
      </div>
      {upNext && <div className="gd-next"><span>UP NEXT</span><strong>{upNext.move.name}{upNext === step ? ` · set ${setIndex + 2} of ${step.sets}` : ''}</strong><small>{amountText(upNext)}{upNextW !== null && upNextW !== undefined ? ` · ${upNextW} ${unit}` : ''}</small></div>}
      {didYouMean || (heard && handsFree && <p className="gd-heard">Heard: “{heard}”</p>)}
      <button type="button" className="gd-ask-pill" onClick={() => setAskOpen(true)}><Svg d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" size={16} />Ask coach</button>
      {askSheet}{endSheet}
      <div className="gd-row">
        <button type="button" className="gd-ghost" onClick={() => setTimer(t => t + 30)}>+30 sec</button>
        <button type="button" className="gd-cta light" onClick={afterRest}>I'm ready</button>
      </div>
    </div>, 'dark');
  }

  if (phase === 'feel') return frame(<div className="gd-screen">
    {top(undefined, listenBadge)}
    <span className="gd-eyebrow">{step.move.name} · set {setIndex + 1} done</span>
    <h1>How did that feel?</h1>
    <button type="button" className="gd-feel" onClick={() => answer('easy')}><span className="gd-ic"><Svg d="M12 19V5M5 12l7-7 7 7" /></span><span><strong>Too easy</strong><small>{weight !== null ? 'Next set goes up a little' : 'Keep going, you are strong'}</small></span></button>
    <button type="button" className="gd-feel main" onClick={() => answer('right')}><span className="gd-ic"><Svg d="M5 12.5 10 17l9-10" /></span><span><strong>Just right</strong><small>Hard by the last rep, good form</small></span></button>
    <button type="button" className="gd-feel" onClick={() => answer('hard')}><span className="gd-ic warn"><Svg d="M12 5v14M5 12l7 7 7-7" /></span><span><strong>Too hard</strong><small>{weight !== null ? 'Next set gets lighter' : 'Next set gets an easier version'}</small></span></button>
    {handsFree && <p className="gd-muted center">{tapTalk ? 'Or tap the mic and say it: “that was easy”.' : 'Or just say it: “that was easy”.'}</p>}
    {askSheet}{endSheet}
    {didYouMean || (heard && handsFree && <p className="gd-heard">Heard: “{heard}”</p>)}
  </div>);

  /* The flashcard */
  const timed = Boolean(step.move.timed);
  const easier = swapFor(step, 'easier', have);
  const harder = swapFor(step, 'harder', have);
  return frame(<div className="gd-screen gd-cardscreen">
    {top(undefined, <>{listenBadge}<button type="button" className="gd-link" onClick={() => setAskOpen(true)}>Ask coach</button><button type="button" className="gd-link" onClick={() => setEndAsk(true)}>End</button></>)}
    {askSheet}{endSheet}
    {progress}
    <div className="gd-media">
      <Photos move={step.move} still={learn} />
      {step.move.tempo && <span className="gd-tag left">{step.move.tempo}</span>}
    </div>
    <div className="gd-title"><h1>{step.move.name}</h1><span>{step.part === 'warmup' ? 'Warm-up' : step.part === 'cooldown' ? 'Cool-down' : `Set ${setIndex + 1} of ${step.sets}`}</span></div>
    <div className="gd-nums">
      <div><span>{timed ? (step.move.perSide && step.part === 'main' ? 'Time each side' : 'Time') : step.move.perSide ? 'Reps each side' : 'Reps'}</span><strong>{timed && running ? clock(Math.max(0, timer)) : timed ? `${step.reps} sec` : step.reps}</strong></div>
      <div><span>Weight</span><strong>{weight !== null ? `${weight} ${unit}` : step.weightNote ? 'Light' : 'None'}</strong>
        {weight !== null && <span className="gd-adjust"><button type="button" aria-label="Lighter" onClick={() => bump(-1)}>−</button><button type="button" aria-label="Heavier" onClick={() => bump(1)}>+</button></span>}</div>
    </div>
    {learn ? <div className="gd-learn">
      <ol>{step.move.steps.map(line => <li key={line}>{line}</li>)}</ol>
      <div className="gd-feelit"><BodyMap move={step.move} /><div><strong>Feel it here</strong><p>{step.move.feel}</p><strong className="warn">Watch out</strong><p>{step.move.mistake}</p></div></div>
      <button type="button" className="gd-link" onClick={() => setLearn(false)}>Hide</button>
    </div> : <>
      <p className="gd-cue">{step.move.cue}</p>
      <div className="gd-feelit compact"><BodyMap move={step.move} /><p><strong>Feel it:</strong> {step.move.feel}</p></div>
    </>}
    <div className="gd-row small">
      {!learn && <button type="button" className="gd-small-btn accent" onClick={explain}>How do I do this?</button>}
      <button type="button" className="gd-small-btn" disabled={!easier} onClick={() => swap('easier')}>Easier</button>
      <button type="button" className="gd-small-btn" disabled={!harder} onClick={() => swap('harder')}>Harder</button>
    </div>
    {didYouMean || (heard && handsFree && <p className="gd-heard">Heard: “{heard}”</p>)}
    {timed && !running
      ? <button type="button" className="gd-cta" onClick={startTimed}>Start {step.reps} sec</button>
      : <button type="button" className="gd-cta" onClick={setDone}>{timed ? 'Done early' : 'Done'}</button>}
  </div>);
}
