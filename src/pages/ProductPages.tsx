import '../today-picks.css';
import { setEffort as saveEffort, type Effort } from '../lib/setEffort';
import { markWorkoutOpen, markWorkoutDone, openWorkout } from '../lib/workoutOpen';
import { readSwaps, swappedName, lastSet } from '../lib/todaySwaps';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PageIntro, Metric } from '../components/AppShell';
import { openCoachBubble } from '../features/training/coachService';
import { athlete, friends, splitDays } from '../data/demo';
import { CardioBuilder } from '../components/CardioBuilder';
import { calculateEstimatedOneRepMax } from '../lib/strength';
import { useWorkoutHistory, type LoggedTopSet, type WorkoutRecord } from '../features/training/WorkoutHistoryProvider';
import { useProfileSetup } from '../features/profile/ProfileSetupProvider';
import { cardioMiles, formatCardioSummary, isLoggedCardio, summarizeCardioDraft, type CardioLogDraft } from '../lib/cardioSession';
import { isProgrammableStrength, useTrainingLibrary } from '../features/training/TrainingLibraryProvider';
import { TopSetCards, suggestAdded } from '../components/TopSetCards';
import { lastCompletedSet } from '../components/LastPerformance';
import { PrCelebration } from '../components/PrCelebration';
import { topSetRecord } from '../lib/personalRecords';
import { success as successHaptic } from '../lib/haptics';
import { TopSetSheet, type TopSetDraft } from '../components/TopSetSheet';
import { useDailyRecommendation } from '../features/training/DailyRecommendationProvider';
import { sameLift, primaryMusclesFor, canonicalLiftKey } from '../lib/liftAliases';
import { DialField } from '../components/NumberDial';
import { ForgeWritesIt, type WrittenSession } from '../components/ForgeWritesIt';
import { nudgeUpgrade } from '../components/UpgradeSheet';
import { Icon } from '../components/Icon';

function CompletedDayReview({record,unit,records,metric}:{record:WorkoutRecord;unit:string;records:WorkoutRecord[];metric:boolean}) {
  const completedTopSets=(record.topSets||[]).filter(set=>set.completed!==false);
  const topSets=completedTopSets.length?completedTopSets:(record.lift&&record.weight&&record.reps?[{muscle:record.muscles.find(muscle=>muscle!=='Cardio')||'Strength',lift:record.lift,weight:record.weight,reps:record.reps,calculatedMax:record.calculatedMax,completed:true}]:[]);
  const cardio=record.cardioSessions||[];
  if(!topSets.length&&!cardio.length)return null;
  const maxOf=(set:{weight:number;reps:number;calculatedMax?:number})=>set.calculatedMax??calculateEstimatedOneRepMax(set.weight,set.reps)??0;
  /* A set that beats every previous calc max for that lift is the whole point
     of the session — it should be the first thing the eye lands on, not a
     number you have to compare by hand against History. */
  const priorBest=(lift:string)=>records.reduce((best,item)=>item.id===record.id?best:(item.topSets||[]).reduce((inner,set)=>set.completed!==false&&sameLift(set.lift,lift)?Math.max(inner,maxOf(set)):inner,best),0);
  const distance=cardio.reduce((total,session)=>total+cardioMiles(session),0)*(metric?1.609344:1);
  const minutes=cardio.reduce((total,session)=>total+summarizeCardioDraft(session).minutes,0);
  const bestMax=topSets.reduce((best,set)=>Math.max(best,maxOf(set)),0);
  const stats=[
    topSets.length?{key:'sets',label:'Top sets',value:String(topSets.length),suffix:''}:null,
    bestMax?{key:'max',label:'Best est. max',value:String(bestMax),suffix:unit}:null,
    distance>=0.05?{key:'distance',label:'Distance',value:distance.toFixed(distance<10?2:1),suffix:metric?'km':'mi'}:null,
    minutes>=0.5?{key:'time',label:'Moving time',value:minutes>=60?`${Math.floor(minutes/60)}:${String(Math.round(minutes%60)).padStart(2,'0')}`:String(Math.round(minutes)),suffix:minutes>=60?'hr':'min'}:null,
  ].filter(Boolean) as Array<{key:string;label:string;value:string;suffix:string}>;
  return <div className="completed-day-review-grid day-recap">
    {stats.length>0&&<div className="day-recap-stats">{stats.map(stat=><div key={stat.key}><span>{stat.label}</span><strong>{stat.value}{stat.suffix?<i>{stat.suffix}</i>:null}</strong></div>)}</div>}
    {topSets.length>0&&<section className="completed-day-review-block">
      <header><span>Top sets</span><b>{topSets.length}</b></header>
      <div className="completed-day-review-list">{topSets.map((set,index)=>{
        const max=maxOf(set);
        const isPr=max>0&&max>priorBest(set.lift);
        return <article className={isPr?'is-pr':''} key={`${set.lift}-${index}`}>
          <div><strong>{set.lift}</strong><small>{set.muscle}</small></div>
          <div><b>{set.weight} {unit} <em>×</em> {set.reps}</b><small>{set.reps===1?`Real 1RM ${set.weight} ${unit}`:max?`Est. 1-rep max ${max} ${unit}`:'Estimate unavailable'}</small></div>
          {isPr&&<i className="pr-flag" title="Best estimated 1-rep max on record">PR</i>}
        </article>;
      })}</div>
    </section>}
    {cardio.length>0&&<section className="completed-day-review-block">
      <header><span>Cardio</span><b>{cardio.length}</b></header>
      <div className="completed-day-review-list">{cardio.map((session,index)=>{
        /* The row already names the activity on the left, and "steady" is an
           internal structure name, not something an athlete logged. Show the
           measurements only. */
        const detail=formatCardioSummary(session).replace(new RegExp(`^${session.activity.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\s*·\\s*`),'');
        const lineCount=Array.isArray(session.prescription.legacyIntervals)?(session.prescription.legacyIntervals as unknown[]).length:0;
        return <article key={session.id||`${session.activity}-${index}`}>
          <div><strong>{session.activity||'Cardio'}</strong>{lineCount>1&&<small>{lineCount} segments</small>}</div>
          <div className="completed-cardio-summary"><b>{detail||formatCardioSummary(session)}</b>{session.prescription.note?<small>{String(session.prescription.note)}</small>:null}</div>
        </article>;
      })}</div>
    </section>}
  </div>;
}

export function WorkoutPage() {
  /* The editor initializes its state from the record being edited, so it must
     remount whenever the edit target changes (SPA navigation from the
     completed-day card, History links) or when the record it needs arrives
     from the async history load. Keying the editor handles both. */
  const [searchParams]=useSearchParams();
  const {records,loading}=useWorkoutHistory();
  const editParam=searchParams.get('edit');
  const recordReady=editParam?records.some(record=>record.id===editParam):false;
  if(editParam&&loading&&!recordReady)return <div className="narrow stack-xl"><section className="card"><p className="muted">Loading workout…</p></section></div>;
  return <WorkoutEditor key={`${editParam||'new'}:${recordReady?'1':'0'}:${searchParams.get('date')||''}`}/>;
}

function WorkoutEditor() {
  const navigate=useNavigate();
  const {addRecord,updateRecord,deleteRecord,records}=useWorkoutHistory();
  const {exercises,addExercise}=useTrainingLibrary();
  const {setup}=useProfileSetup();
  const {recommendation,markCompleted,recommendationFor}=useDailyRecommendation();
  const weightUnit=setup?.units==='Metric'?'kg':'lb';
  const [searchParams]=useSearchParams();
  const editId=searchParams.get('edit');const editingRecord=editId?records.find(record=>record.id===editId):undefined;
  const today=new Date();const todayIso=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;const requestedDate=searchParams.get('date');const sessionIso=editingRecord?.date||(requestedDate&&/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)?requestedDate:todayIso);const sessionDate=new Date(`${sessionIso}T12:00:00`);const todayLong=sessionDate.toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric',year:'numeric'});const todayShort=sessionDate.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric'});
  /* Mid-session returns continue logging; the completed screen appears only
     after the athlete explicitly finished the day. */
  /* ADDING A TOP SET MUST NOT END THE WORKOUT. Saving one set writes the day
     to the server, and the server marks the recommendation completed — which
     used to flow straight back into this check mid-render and replace the open
     editor with the "Today is logged" screen while the athlete was still
     logging. The completed screen is an ARRIVAL screen: once the athlete has
     touched this session, it never takes over. */
  const interacted=useRef(false);
  const completedOnEntry=!editId&&!requestedDate&&!interacted.current&&recommendation?.status==='completed'?records.find(record=>record.date===todayIso):undefined;
  const muscleOptions = ['Chest','Back','Shoulders','Quads','Hamstrings','Glutes','Biceps','Triceps','Forearms','Abs','Cardio'];
  const savedPlan=(()=>{try{return JSON.parse(localStorage.getItem('forge-training-plan-v1')||'null') as {days?:Array<{name:string;dayType:string;muscles?:string[];exercises?:string[]}>}|null}catch{return null}})();const savedDays=savedPlan?.days||[];const recommendationIndex=Math.max(0,(recommendation?.splitDay.position||1)-1);/* ?source=split&day=N: the day she picked from the chips on Today. */const pickedDay=(()=>{if(searchParams.get('source')!=='split')return -1;const name=searchParams.get('dayName');const byName=name?savedDays.findIndex(day=>day.name===name):-1;if(byName>=0)return byName;const n=Number(searchParams.get('day'));return n>=1&&n<=savedDays.length?n-1:-1})();const [selectedPlanDay,setSelectedPlanDay]=useState(pickedDay>=0?pickedDay:recommendationIndex);const [dayOverride,setDayOverride]=useState(pickedDay>=0);const savedDay=savedDays[selectedPlanDay];const plannedDay=dayOverride&&savedDay?{name:savedDay.name,type:savedDay.dayType[0].toUpperCase()+savedDay.dayType.slice(1),muscles:savedDay.muscles||[],exercises:savedDay.exercises||[]}:recommendation?{name:recommendation.splitDay.name,type:recommendation.splitDay.type[0].toUpperCase()+recommendation.splitDay.type.slice(1),muscles:recommendation.splitDay.muscles,exercises:recommendation.splitDay.exercises}:savedDay?{name:savedDay.name,type:savedDay.dayType[0].toUpperCase()+savedDay.dayType.slice(1),muscles:savedDay.muscles||[],exercises:savedDay.exercises||[]}:setup?.splitDays.find(day=>day.type!=='Rest');
  /* Records saved by an older build carried only ['Cardio'] as muscles even on
     strength days. When editing such a record, recover the muscles from its
     title so the athlete's selections are never silently gone. */
  /* THREE WAYS TO START A DAY, AND NO MORE. Forge's recommendation, a day the
   athlete picks out of their own split, or a blank sheet where they choose the
   muscle groups. "Repeat a recent workout" was a fourth path that copied an
   old day's structure — it competed with the recommendation, produced days
   that matched neither the split nor the plan, and gave the athlete a choice
   they did not need to make. */
  const [workoutSource,setWorkoutSource]=useState<'plan'|'split'|'blank'>(searchParams.get('source')==='blank'?'blank':searchParams.get('source')==='split'?'split':'plan');
  /* Start-fresh days are defined by the muscles the athlete picks. */
  const [freeMuscles,setFreeMuscles]=useState<string[]>([]);
  const toggleFreeMuscle=(muscle:string)=>setFreeMuscles(current=>current.includes(muscle)?current.filter(item=>item!==muscle):[...current,muscle]);
  /* A SAVED CUSTOM DAY CAN SAY WHAT IT TRAINED. Days logged before the
     cardio-first fix lost the muscles that were ticked on them, and nothing
     kept a copy — not this device, not the server. Editing a day that is not
     assigned to a split day now shows the same chips, opened on what the day
     holds, so the athlete can put back what was lost in one tap each. */
  const editingCustom=Boolean(editingRecord&&!editingRecord.splitPosition);
  const editChipsFor=useRef('');
  useEffect(()=>{if(!editingRecord||!editingCustom||editChipsFor.current===editingRecord.id)return;editChipsFor.current=editingRecord.id;setFreeMuscles((editingRecord.muscles||[]).filter(muscle=>muscle!=='Cardio'))},[editingRecord,editingCustom]);
  const chipMuscles=()=>(editingRecord?editingCustom:workoutSource!=='plan'&&workoutSource!=='split'&&!written)?freeMuscles.filter(muscle=>muscle!=='Cardio'):[];
  /* Both split-backed modes share every rule about exercises, muscles and
     identity; they differ only in whether the recommendation chose the day. */
  const usingSplit=workoutSource==='plan'||workoutSource==='split';
  const [hasCardio,setHasCardio]=useState(Boolean(editingRecord?.hasCardio));
  /* A session Forge wrote for a day outside the split — see ForgeWritesIt. */
  const [written,setWritten]=useState<WrittenSession|null>(null);
  const [cardioSessions,setCardioSessions]=useState<CardioLogDraft[]>(editingRecord?.cardioSessions??[]);
  /* BUILD MY WORKOUT sends its accessories along as rows after the plan, reps
     filled and the weight box empty. No prescription on them: progression
     reads accessories from what was lifted. */
  const queryExtras=(()=>{try{const parsed=JSON.parse(searchParams.get('extra')||'[]');return Array.isArray(parsed)?parsed:[]}catch{return []}})() as Array<{muscle:string;lift:string;weight:number;reps:number}>;
  const queryTopSets=(()=>{try{const parsed=JSON.parse(searchParams.get('topSets')||'[]');return Array.isArray(parsed)?parsed:[]}catch{return []}})() as Array<{muscle:string;lift:string;weight:number|string;reps:number|string}>;
  /* CHOOSING A SPLIT DAY GETS THE REAL PRESCRIPTION, NOT A BLANK ONE.

     This built its own list: one exercise per muscle, `weight:0, reps:0`. So
     picking "Chest & Back" gave two empty rows out of the five lifts the day
     maps, no weight, no rep target, no calculated max — and, when the local
     copy of the split had no exercises on the day, nothing at all, which is
     what put up the "map an exercise" prompt for a day whose lifts were
     already saved.

     It now asks the recommendation engine for that day, which is the same
     call Today makes. The numbers therefore match what the day will prescribe
     when the cycle reaches it, instead of being a second opinion that happened
     to be empty. */
  /* SWITCHING TO A SPLIT DAY PRESCRIBES THAT DAY. Every one of these handlers
     used to call setTopSets([]) — so choosing "Chest & Back 2" out of the split
     emptied the section instead of filling it, and the athlete was left with a
     named day, its muscles printed underneath, and nothing to log against it.
     The prescription for a chosen day already existed (splitDayTopSets, built
     from the same engine call Today makes); nothing was wired to it. */
  /* THE CHOSEN DAY'S OWN PRESCRIPTION, cardio included. A HYROX day picked
     from the split used to show "hyrox" and an empty cardio card, because
     only the due day's recommendation reached the page. */
  const chosenRecommendation=useMemo(()=>workoutSource==='split'&&dayOverride&&savedDay?recommendationFor(selectedPlanDay+1,savedDay.name):recommendation,[workoutSource,dayOverride,savedDay,selectedPlanDay,recommendationFor,recommendation]);
  const prescribeSplitDay=(index:number):LoggedTopSet[]=>{
    const day=savedDays[index];
    const built=recommendationFor(index+1,day?.name);
    /* THE WEIGHT FIELD STARTS EMPTY. It used to open holding the prescribed
       load, and a pre-typed number is an answer the athlete did not give: the
       fastest path through the row was to confirm a weight nobody lifted, and
       the one time the wave asked for something wrong (265 x 6 off a 235 best)
       the app was the one putting it in the box. The ask is still on the row —
       labelled as the ask, in prescribedWeight / prescribedReps, which is what
       progression reads — and the dial waits for what actually happened. The
       rep target stays, because the slot IS the prescription: 8, 6, 4, 2, 1 is
       the shape of the block, not a guess at a result. */
    const prescribed:LoggedTopSet[]=(built?.topSets||[]).filter(set=>set.selected)
      .map(set=>({recommendationTopSetId:set.id,muscle:set.muscle,lift:set.exercise,weight:0,reps:set.reps,calculatedMax:undefined,completed:true,prescribedReps:set.reps||undefined,prescribedWeight:set.weight||undefined}));
    if(prescribed.length)return prescribed;
    /* No prescription for this day yet — a lift with no logged history has
       nothing to wave off. The day's own mapped movements still stand as rows
       to log, which is what makes a first session possible at all. */
    return (day?.exercises||[]).flatMap(name=>{
      const exercise=exercises.find(item=>item.name===name);
      if(!exercise?.enabled||!isProgrammableStrength(exercise))return[];
      const muscles=exercise.muscles.filter(muscle=>muscle!=='Cardio');
      return[{muscle:muscles.find(muscle=>(day?.muscles||[]).includes(muscle))||muscles[0]||'Primary',lift:exercise.name,weight:0,reps:0,completed:true}];
    });
  };
  /* AND WHAT IS ALREADY LOGGED TODAY SURVIVES THE SWITCH. Changing source is
     changing what is PLANNED; it is not undoing work already saved. */
  const keepingTodaysWork=(planned:LoggedTopSet[]):LoggedTopSet[]=>{
    const saved=(records.find(record=>record.date===sessionIso)?.topSets||[]).filter(set=>set.completed!==false);
    const done=new Set(saved.map(set=>canonicalLiftKey(set.lift)));
    return [...saved,...planned.filter(set=>!done.has(canonicalLiftKey(set.lift)))];
  };
  /* ONE BUILDER. This was a second copy of the same mapping, which is how the
     initial render and the day picker came to disagree about what a chosen day
     prescribes. */
  const splitDayTopSets:LoggedTopSet[]=prescribeSplitDay(selectedPlanDay);
  const recommendationTopSets:LoggedTopSet[]=(recommendation?.topSets||[]).filter(set=>set.selected).map(set=>({recommendationTopSetId:set.id,muscle:set.muscle,lift:set.exercise,weight:0,reps:set.reps,calculatedMax:undefined,completed:true,prescribedReps:set.reps||undefined,prescribedWeight:set.weight||undefined}));
  /* Editing shows ONLY what the record actually holds — a day logged without
     top sets must never be back-filled with today's recommendation or the
     split day's template sets. */
  const initialTopSets:LoggedTopSet[]=editingRecord?.topSets?.length?editingRecord.topSets:(queryTopSets.length?queryTopSets.map(set=>({muscle:set.muscle||'Primary',lift:set.lift,weight:Number(set.weight)||0,reps:Number(set.reps)||0,completed:true})):(editingRecord?.lift&&editingRecord.weight&&editingRecord.reps?[{muscle:editingRecord.muscles[0]||'Primary',lift:editingRecord.lift,weight:editingRecord.weight,reps:editingRecord.reps,calculatedMax:editingRecord.calculatedMax,completed:true}]:editingRecord||requestedDate?[]:(()=>{
    /* WHAT IS ALREADY LOGGED TODAY SHOWS AS LOGGED. Coming back to the log
       later in the day used to show only the prescription — three saved sets
       invisible, every row "tap to log" — which read as "it didn't save" and
       invited logging the same lift twice. Saved sets lead; the plan's rows
       follow for lifts not yet done. */
    const savedToday=(records.find(record=>record.date===sessionIso)?.topSets||[]).filter(set=>set.completed!==false);
    const doneLifts=new Set(savedToday.map(set=>canonicalLiftKey(set.lift)));
    /* A lift swapped on Today comes in as its stand-in: the new name, the
       weight it was last done at as the ask, and no tie to the original's
       prescription so the original's wave is not marked answered. */
    const swaps=readSwaps(sessionIso);
    const planned=(workoutSource==='plan'&&recommendationTopSets.length?recommendationTopSets:usingSplit?splitDayTopSets:[]).map(set=>{const to=swappedName(swaps,set.lift);if(!to)return set;const last=lastSet(records,to);return {...set,lift:to,weight:0,reps:last?.reps||8,prescribedWeight:last?.weight||undefined,prescribedReps:undefined,recommendationTopSetId:undefined};}).filter(set=>!doneLifts.has(canonicalLiftKey(set.lift)));
    const plannedKeys=new Set([...savedToday,...planned].map(set=>canonicalLiftKey(set.lift)));
    const extras:LoggedTopSet[]=queryExtras.filter(set=>set.lift&&!plannedKeys.has(canonicalLiftKey(set.lift))).map(set=>({muscle:set.muscle||'Primary',lift:set.lift,weight:0,reps:Number(set.reps)||0,completed:true}));
    return [...savedToday,...planned,...extras];
  })()));
  const [topSets,setTopSets]=useState<LoggedTopSet[]>(initialTopSets);
  /* One way to add a top set: the sheet. */
  const [addingTopSet,setAddingTopSet]=useState(false);
  const [prCelebration,setPrCelebration]=useState<{lift:string;weight:number;previous:number|null}|null>(null);
  const dismissPrCelebration=useCallback(()=>setPrCelebration(null),[]);
  const openTopSetSheet=()=>{interacted.current=true;setAddingTopSet(true)};
  const [saved,setSaved]=useState(false);
  const [quickLoggedKeys,setQuickLoggedKeys]=useState<string[]>([]);const [quickLogMessage,setQuickLogMessage]=useState('');const [feltLift,setFeltLift]=useState<{lift:string;chosen?:Effort}|null>(null);
  const [saveMessage,setSaveMessage]=useState('');
  /* NOBODY WANTS TO BE TOLD WHAT THEY WEIGH.

     The dial opened holding the profile weight. It was careful about SAVING
     it — an untouched dial writes nothing, so the body-weight trend was never
     padded with a number the athlete had not stepped on a scale for — but
     that was only half the problem. The other half is that the field answers
     the question before it is asked, with a figure that is weeks old and
     sitting there in the athlete's own log as though they had just weighed in.

     It opens empty. The profile weight is still on the screen, as a hint
     underneath — a reference you can read, not an answer put in your mouth. */
  const [bodyWeight,setBodyWeightState]=useState(editingRecord?.bodyWeight?String(editingRecord.bodyWeight):'');
  const bodyWeightTouched=useRef(Boolean(editingRecord?.bodyWeight));
  const setBodyWeight=(value:string)=>{bodyWeightTouched.current=true;setBodyWeightState(value)};
  const bodyWeightToSave=bodyWeightTouched.current&&Number(bodyWeight)>0?Number(bodyWeight):undefined;
  const [effort,setEffort]=useState(editingRecord?.effort||'');
  const [notes,setNotes]=useState(editingRecord?.notes||'');
  /* Today's plan is almost always the answer, so the other two ways to start a
     day sit behind one "Change" link instead of three buttons on every log. */
  const [showSources,setShowSources]=useState(false);
  const liftMuscles:Record<string,string[]>={'Squat':['Quads','Hamstrings','Glutes'],'Hack Squat':['Quads','Glutes'],'Bench Press':['Chest'],'Smith Machine Shoulder Press':['Shoulders'],'Pull Ups':['Back'],'Lat Pulldown':['Back']};
  const sourceMuscles=usingSplit?(plannedDay?.muscles??[]):freeMuscles;
  /* The muscles a lift logs against: its primary movers (alias-folded), else
     its library entry, else the local map. */
  /* THE RECORD KEEPS WHAT A CARDIO MOVEMENT USES. Rowing's library entry lists
     Back, Quads, Hamstrings and Glutes, and that is true — it is how Forge
     knows a hard row leaves the back tired, and recovery and fatigue are
     entitled to it. What it must never do is count as a BACK DAY, and that is a
     question about reading, not about writing: the frequency chart excludes
     anything a cardio movement put there. Nothing is dropped at the point of
     saving. */
  const liftPrimary=(name:string)=>primaryMusclesFor(name,exercises.find(exercise=>exercise.name===name)?.muscles??liftMuscles[name]??[]).filter(muscle=>muscle!=='Cardio');
  const plannedExerciseNames=new Set((((plannedDay as {exercises?:string[]}|undefined)?.exercises)||[]).map((name:string)=>String(name).trim().toLowerCase()));
  const restrictToPlannedExercises=usingSplit&&plannedExerciseNames.size>0;
  const strengthCatalogue=exercises.filter(exercise=>exercise.enabled&&isProgrammableStrength(exercise));
  const allowedStrengthExercises=strengthCatalogue.filter(exercise=>restrictToPlannedExercises
    ?plannedExerciseNames.has(exercise.name.trim().toLowerCase())
    :(!usingSplit||!plannedExerciseNames.size)&&(!usingSplit||!sourceMuscles.length||exercise.muscles.some(muscle=>sourceMuscles.includes(muscle)))||plannedExerciseNames.has(exercise.name.trim().toLowerCase()));
  /* The full library must always be reachable — day-mapped exercises lead,
     everything else stays available in a second group instead of vanishing. */
  const dayExerciseNames=new Set(allowedStrengthExercises.map(exercise=>exercise.name));
  const otherStrengthExercises=strengthCatalogue.filter(exercise=>!dayExerciseNames.has(exercise.name));
  /* CARDIO-ONLY IS A PROPERTY OF THE DAY BEING LOGGED, not of whatever Forge
     happened to recommend this morning. This read recommendation.splitDay, so
     on a day Forge called a long run the whole top-set section disappeared —
     and picking a lifting day out of the split did not bring it back. The log
     went 01 CARDIO, 03 SESSION DETAILS, with no way to record a single lift. */
  const loggedDayType=String(plannedDay?.type||'').toLowerCase();
  const cardioOnlyDay=usingSplit&&!editingRecord&&(loggedDayType==='cardio'||loggedDayType==='hyrox');
  const topSetKey=(set:LoggedTopSet)=>set.id||`${set.muscle}::${set.lift}::${set.weight}::${set.reps}`;
  const savedTopSetKeys=(records.find(record=>record.date===sessionIso)?.topSets||[]).filter(set=>set.completed!==false).map(topSetKey);
  /* WHAT IS SAVED IS WHAT THE RECORD SAYS IS SAVED. quickLoggedKeys only ever
     knew about sets saved in THIS visit, so reopening a finished day showed
     every completed set as a blank form waiting to be filled in — the work was
     done, the app was still asking for it. The saved day is the authority;
     this visit's keys are added because a set saved a moment ago may not have
     come back with the same id. */const completedTopSets=topSets.filter(set=>set.lift&&set.weight>0&&set.reps>0&&!quickLoggedKeys.includes(topSetKey(set))
    /* A PRESCRIPTION IS NOT A RESULT. On a fresh day the rows are the plan's
       sets — weight and reps pre-filled, "tap to log" — and Finish Day used to
       save every one of them as performed: an untouched day wrote a 300×8
       bench the athlete never touched, a PR they never lifted, and the wave
       built the next block on it. Outside edit mode a set reaches the record
       only by being logged through the sheet — and the ones already saved
       are on the day already, so Finish Day carries none. */
    &&Boolean(editingRecord)).map(set=>({...set,completed:true,calculatedMax:calculateEstimatedOneRepMax(set.weight,set.reps)??undefined}));
  const updateTopSet=(index:number,patch:Partial<LoggedTopSet>)=>setTopSets(current=>current.map((set,setIndex)=>setIndex===index?{...set,...patch}:set));
  /* A TOP SET NEEDS A DAY TO BELONG TO. Which split day a lift "belongs" to is
     not something Forge can infer — a squat on a chest day is either a leg day
     or a chest day with a squat on it, and only the athlete knows which. The
     three source buttons at the top of this screen already answer it, so that
     is the answer: Forge recommended, a day from the split, or a fresh day
     named by the muscles chosen for it. Until one of them names the day, a top
     set has nothing to attach to and saving is refused with the reason. */
  const dayLabel=usingSplit?(plannedDay?.name||''):written?.name||freeMuscles.filter(muscle=>muscle!=='Cardio').join(' + ');
  const noDayReason=dayLabel?'':(usingSplit?'Choose which day of your split this is, at the top.':'Pick the muscle groups you trained, at the top — they name this workout.');
  const loggedTopSetKeys=Array.from(new Set([...savedTopSetKeys,...quickLoggedKeys]));
  const addBlankTopSet=()=>setTopSets(current=>[...current,{id:`top-set-${Date.now()}`,muscle:'',lift:'',weight:0,reps:0,completed:true}]);const removeTopSet=(index:number)=>setTopSets(current=>current.filter((_,setIndex)=>setIndex!==index));
  const createExerciseForTopSet=(name:string,mappedMuscles:string[])=>{const created=addExercise({name,kind:'Strength',muscles:mappedMuscles,detail:'Added while logging · Weight + reps',enabled:true,custom:true});setTopSets(current=>{const blankIndex=current.findIndex(set=>!set.lift);if(blankIndex>=0)return current.map((set,index)=>index===blankIndex?{...set,lift:created.name,muscle:created.muscles.find(muscle=>sourceMuscles.includes(muscle))||created.muscles[0]||'Primary',weight:0,reps:0}:set);return[...current,{id:`top-set-${Date.now()}`,muscle:created.muscles.find(muscle=>sourceMuscles.includes(muscle))||created.muscles[0]||'Primary',lift:created.name,weight:0,reps:0,completed:true}]});setQuickLogMessage(`${created.name} was added to your exercise library.`)};
  /* THE SHEET IS THE ONE WAY IN. It hands back a finished answer — the lift
     (created in the library first when it is new), its muscle mapping, the
     load and the reps — so this adds the row and saves it in one step. The old
     path added an unsaved row the athlete then had to notice and save again. */
  const saveTopSetFromSheet=(draft:TopSetDraft)=>{
    if(draft.isNew)addExercise({name:draft.lift,kind:'Strength',muscles:draft.muscles,detail:'Added while logging · Weight + reps',enabled:true,custom:true});
    /* The set's own muscle prefers one the day is training, so the row reads in
       the day's terms; the exercise's own mapping is what it counts toward. */
    const muscle=draft.muscles.find(item=>sourceMuscles.includes(item))||draft.muscles[0]||'Primary';
    const added:LoggedTopSet={id:`top-set-${Date.now()}`,muscle,lift:draft.lift,weight:draft.weight,reps:draft.reps,completed:true};
    /* Optimistic: the set is on the log at once; the sheet slides away on
       its own and closes itself (TopSetSheet), so the two never race. */
    setTopSets(current=>[...current,added]);
    quickLogTopSet(added);
  };
  /* Editing an old day must keep THAT day's split metadata — stamping today's
     recommendation onto a past record corrupted both the record and the cycle.
     A day override always carries the split id so the server cycle continues
     from the chosen day. */
  const activeSplitId=recommendation?.splitDay.splitId;
  const recommendationMetadata=editingRecord
    ?(dayOverride?{splitId:editingRecord.splitId||activeSplitId,splitPosition:selectedPlanDay+1}:{recommendationId:editingRecord.recommendationId,splitId:editingRecord.splitId,splitDayId:editingRecord.splitDayId,splitPosition:editingRecord.splitPosition})
    /* A PAST DATE IS NOT TODAY'S RECOMMENDATION. Adding yesterday's session
       from the calendar used to stamp today's recommendation id onto it, so
       the server marked today complete and advanced the cycle for a day that
       was already behind you. A back-filled day carries the split day the
       athlete chose, and nothing else. */
    :requestedDate?(dayOverride?{splitId:activeSplitId,splitPosition:selectedPlanDay+1}:{})
    :usingSplit?(dayOverride?{splitId:activeSplitId,splitPosition:selectedPlanDay+1}:recommendation?{recommendationId:recommendation.id,splitId:recommendation.splitDay.splitId,splitDayId:recommendation.splitDay.id,splitPosition:recommendation.splitDay.position}:{}):{};
  /* Logging cardio writes it to the day immediately, exactly like saving a top
     set. It used to live only in component state until "Finish Day" — so a
     session that was typed in but never carried through the finish flow was
     lost with no error and nothing to show for it. */
  /* Today's saved day, if there is one. Cardio logged earlier has to come BACK
     into the builder — otherwise reopening the log shows an empty cardio
     section over a day that already has sessions, which reads as "it did not
     save" and invites logging the same run twice. */
  const todayRecord=records.find(record=>record.date===sessionIso);
  const cardioKey=(entries:CardioLogDraft[]=[])=>JSON.stringify(entries.map(entry=>`${entry.id}:${entry.summary}`));
  const cardioSignature=useRef(cardioKey(editingRecord?.cardioSessions??todayRecord?.cardioSessions));
  /* WATCH SESSIONS THAT ARRIVE WHILE THIS SCREEN IS OPEN. The builder holds
     the cardio list it was opened with, and both saves below write a day's
     cardio as exactly that list -- so a Garmin run imported while the
     athlete was lifting was erased the moment they tapped Finish (Nov 7: a
     2.01 mi run, imported at 11:49, gone at 2:12). Every save now carries
     forward the synced sessions the stored day has gained, except any the
     athlete deleted here on purpose. */
  const removedCardioIds=useRef(new Set<string>());
  const lastCardioIds=useRef(new Set((editingRecord?.cardioSessions??todayRecord?.cardioSessions??[]).map(entry=>String(entry.id))));
  const noteCardioRemovals=(entries:CardioLogDraft[])=>{const now=new Set(entries.map(entry=>String(entry.id)));lastCardioIds.current.forEach(id=>{if(!now.has(id))removedCardioIds.current.add(id)});lastCardioIds.current=now};
  const withSyncedCardio=(entries:CardioLogDraft[],stored?:WorkoutRecord)=>{const have=new Set(entries.map(entry=>String(entry.id)));const missing=(stored?.cardioSessions||[]).filter(session=>/^(garmin|strava|garmin-export)-/.test(String(session.id||''))&&!have.has(String(session.id))&&!removedCardioIds.current.has(String(session.id)));return missing.length?[...entries,...missing]:entries};
  const persistCardio=(allEntries:CardioLogDraft[])=>{
    /* A SESSION NEEDS ONE REAL NUMBER. An entry saved with no distance and no
       time is not a workout: it counts for nothing in mileage, nothing in pace
       history, and it reached Adam's training partner as "Run —". Time alone
       still counts — a 45-minute bike has no distance and is real training. */
    const target0=editingRecord?records.find(record=>record.id===editingRecord.id)||editingRecord:records.find(record=>record.date===sessionIso);
    const entries=allEntries.filter(isLoggedCardio);
    const withWatch=withSyncedCardio(entries,target0);
    const signature=cardioKey(withWatch);
    if(signature===cardioSignature.current)return;
    interacted.current=true;
    const target=target0;
    /* Adopting what is already stored is not a change worth writing back. */
    if(target&&signature===cardioKey(target.cardioSessions)){cardioSignature.current=signature;return}
    cardioSignature.current=signature;
    if(target){
      const {id,...saved}=target;
      const muscles=Array.from(new Set([...(saved.muscles||[]).filter(muscle=>muscle!=='Cardio'),...(withWatch.length?['Cardio']:[])]));
      updateRecord(id,{...saved,muscles,cardioSessions:withWatch,hasCardio:withWatch.length>0},{removedCardioIds:[...removedCardioIds.current]});
      return;
    }
    if(!withWatch.length)return;
    addRecord({date:sessionIso,title:usingSplit?(plannedDay?.name||'Planned Workout'):written?.name||'Custom Workout',
      muscles:['Cardio'],cardioSessions:withWatch,hasCardio:true,...recommendationMetadata});
  };
  /* WHAT WAS ASKED, SAVED BESIDE WHAT WAS DONE. Progression was inferred by
     counting sessions, so any set advanced the block — a double asked for and a
     set of six taken wrapped the wave back to the top and cost the athlete
     their place. Whether a set answered the plan cannot be worked out later, so
     the prescription rides along with the result. Free training carries none,
     which is what tells the progression it was not an answer to anything.

     A row seeded from the plan already carries its own. A set added through the
     sheet does not, so it inherits the day's prescription for that lift when
     there is one: opening the sheet and logging Bench on a day that asked for
     Bench is still an answer to the plan. */
  /* THE PLAN'S ASK FOLLOWS THE LIFT, NOT THE DAY. A lifter who cannot keep
     the split in order (Adam, Nov 12) logs Bench on whatever day he is in the
     gym; the block still has a rep target for Bench this week, on its own
     split day. Looked up across every split day, so the row can show it and
     the result still counts as an answer to the plan. */
  const planAsks=useMemo(()=>savedDays.flatMap((day,index)=>(recommendationFor(index+1,day?.name)?.topSets||[]).filter(item=>item.reps>0).map(item=>({lift:item.exercise,prescribedReps:item.reps,prescribedWeight:item.source==='history'&&item.weight?item.weight:undefined}))),[savedDays.map(day=>day?.name||'').join('|'),recommendationFor]); // eslint-disable-line react-hooks/exhaustive-deps
  const planAskFor=(lift:string):{prescribedReps?:number;prescribedWeight?:number}=>{const found=lift?planAsks.find(item=>sameLift(item.lift,lift)):undefined;return found?{prescribedReps:found.prescribedReps,prescribedWeight:found.prescribedWeight}:{}};
  /* ADD A LIFT: the plan's ask when the plan names it, else one built from
     the last time it was done (TopSetCards.suggestAdded). */
  const sheetAsk=(lift:string)=>{const planned=planAskFor(lift);if(planned.prescribedReps)return{weight:planned.prescribedWeight||0,reps:planned.prescribedReps,last:lastCompletedSet(records.filter(record=>record.date<sessionIso),lift)};const last=lastCompletedSet(records.filter(record=>record.date<sessionIso),lift);return{...suggestAdded(last,weightUnit),last}};
  const prescriptionFor=(set:LoggedTopSet)=>{
    if(set.prescribedReps)return{prescribedReps:set.prescribedReps,prescribedWeight:set.prescribedWeight};
    const planned=topSets.find(row=>row.prescribedReps&&sameLift(row.lift,set.lift));
    return planned?{prescribedReps:planned.prescribedReps,prescribedWeight:planned.prescribedWeight}:planAskFor(set.lift);
  };
  const quickLogTopSet=(set:LoggedTopSet)=>{if(!set.lift||!set.weight||!set.reps)return;if(!dayLabel){setQuickLogMessage(noDayReason);return}interacted.current=true;/* A RECORD IS SAID WHEN IT HAPPENS. Judged before the save lands, against
     everything already logged: a real 1RM PR gets the confetti, a new
     calculated max gets its line on the set (TopSetCards) and a buzz. */
    const record=topSetRecord(records,set,sessionIso,false);if(record){successHaptic();if(record.kind==='oneRepMax')setPrCelebration({lift:set.lift,weight:set.weight,previous:record.previous})}
    const completed={...set,...prescriptionFor(set),completed:true,calculatedMax:calculateEstimatedOneRepMax(set.weight,set.reps)??undefined};const primary=liftPrimary(set.lift);/* A DAY IS NAMED AFTER THE SPLIT DAY IT IS, NOT THE FIRST LIFT ON IT. Saving
     one set created "Top set · Back Squat", so a history of real training days
     read as a list of lifts — and the day carried the lift's muscles alone,
     not the day's. When the session belongs to a split day, that day names it
     and contributes its muscles; a set logged outside the split still falls
     back to the lift, because then there is no day to name it after. */
    const dayName=dayLabel;
    /* THE NAME IS THE ATHLETE'S; THE MUSCLES ARE THE LOG'S. Naming the day
       Chest & Back must not credit chest and back for a session that was one
       squat — insights and muscle frequency read this, and a phantom Chest
       here is a chest session that never happened. On a fresh day the muscles
       ARE what the athlete said they trained, so they stand.

       ON A BLANK DAY THAT INCLUDES THE CHIPS: the muscles ticked are what
       the athlete says they trained, and they count in Activities and in
       muscle frequency whether or not every one of them got a top set. */
    const dayMuscles=usingSplit?[]:freeMuscles.filter(muscle=>muscle!=='Cardio');
    const result=addRecord({date:sessionIso,title:dayName||`Top set · ${set.lift}`,muscles:Array.from(new Set([...dayMuscles,...(primary.length?primary:[set.muscle])])),topSets:[completed],lift:set.lift,weight:set.weight,reps:set.reps,calculatedMax:completed.calculatedMax,hasCardio:false,...recommendationMetadata,selectedRecommendationTopSetIds:set.recommendationTopSetId?[set.recommendationTopSetId]:[]});if(!result.ok){setQuickLogMessage('That exact top set is already saved.');return}
    /* Saving a set keeps the session OPEN — only "Finish Day" completes the
       recommendation. The athlete keeps logging sets and cardio freely. */
    /* The first set logged opens the workout until Finish; Today shows it in progress. */
    if(!editingRecord&&sessionIso===todayIso)markWorkoutOpen(sessionIso,window.location.hash.replace(/^#/,"")||"/workout");
    setQuickLoggedKeys(current=>[...current,topSetKey(set)]);setQuickLogMessage(`Saved ${set.lift} · ${set.weight} ${weightUnit} × ${set.reps}`);setFeltLift({lift:set.lift});
    /* UPGRADE MOMENTS (UpgradeSheet decides whether to show: once each, free
       athletes only, never two in a day). After the save, never instead of it. */
    const firstEver=!records.some(record=>(record.topSets||[]).length||record.lift);
    const askedWeight=Number(completed.prescribedWeight)||0;const askedReps=Number(completed.prescribedReps)||0;
    const missed=askedWeight>0&&askedReps>0&&(completed.weight<askedWeight||completed.reps<askedReps);
    if(missed)window.setTimeout(()=>nudgeUpgrade('missed-lift',`${set.lift}: ${set.weight} × ${set.reps} against ${askedWeight} × ${askedReps} asked. One miss never lowers your plan. Pro’s coach tells you why it happened and what to change next time.`),1200);
    else if(firstEver)window.setTimeout(()=>nudgeUpgrade('first-top-set'),1200)};
  /* DELETING A SAVED SET TAKES IT OUT OF THE DAY, not just off the screen.
     A set could be corrected but never removed, so a lift logged on the wrong
     day or mis-tapped from the sheet was permanent — and it kept counting
     toward calculated maxes, PRs and the wave. The day keeps its identity: only
     the set leaves, and a day left with nothing on it stays as the record of a
     day that was opened, exactly as one logged with only a body weight would. */
  const deleteLoggedTopSet=(index:number,set:LoggedTopSet)=>{
    const key=topSetKey(set);
    const sameDay=records.find(record=>record.date===sessionIso);
    if(sameDay){
      const remaining=(sameDay.topSets||[]).filter(saved=>{
        if(set.id&&saved.id)return saved.id!==set.id;
        if(set.recommendationTopSetId&&saved.recommendationTopSetId)return saved.recommendationTopSetId!==set.recommendationTopSetId;
        return topSetKey(saved)!==key;
      });
      const {id,...savedDay}=sameDay;
      const first=remaining[0];
      const chips=chipMuscles();
      const muscles=Array.from(new Set([...chips,...remaining.map(item=>item.muscle),...(sameDay.hasCardio?['Cardio']:[])]));
      /* The last set gone takes its muscles with it. Falling back to the old
         list left a day with nothing logged still listed as Chest + Back —
         a workout in Activities and a session in Insights that never
         happened. What stays is what the athlete said: the muscles ticked on
         a blank day, or the list of a day assigned to a split day. */
      const result=updateRecord(id,{...savedDay,muscles:muscles.length?muscles:savedDay.splitPosition?savedDay.muscles:[],topSets:remaining.length?remaining:undefined,lift:first?.lift,weight:first?.weight,reps:first?.reps,calculatedMax:first?.calculatedMax},{removedCardioIds:[...removedCardioIds.current]});
      if(!result.ok){setQuickLogMessage('That set could not be deleted. Refresh and try again.');return}
    }
    setTopSets(current=>current.filter((_,setIndex)=>setIndex!==index));
    setQuickLoggedKeys(current=>current.filter(item=>item!==key));
    setQuickLogMessage(`${set.lift} removed from this day.`);
  };
  const editLoggedTopSet=(index:number,original:LoggedTopSet,corrected:LoggedTopSet)=>{
    const sameDay=records.find(record=>record.date===sessionIso);if(!sameDay){setQuickLogMessage('The completed training day could not be found. Refresh and try again.');return false}
    const originalSignature=`${original.muscle}|${original.lift}|${original.weight}|${original.reps}`;let replaced=false;
    const nextSets=(sameDay.topSets||[]).map(savedSet=>{const matches=Boolean((original.recommendationTopSetId&&savedSet.recommendationTopSetId===original.recommendationTopSetId)||(original.id&&savedSet.id===original.id)||`${savedSet.muscle}|${savedSet.lift}|${savedSet.weight}|${savedSet.reps}`===originalSignature);if(!matches||replaced)return savedSet;replaced=true;return{...savedSet,...corrected,id:savedSet.id,recommendationTopSetId:savedSet.recommendationTopSetId||corrected.recommendationTopSetId,completed:true,calculatedMax:calculateEstimatedOneRepMax(corrected.weight,corrected.reps)??undefined}});
    if(!replaced){setQuickLogMessage('That completed top set could not be found. Refresh and try again.');return false}
    const firstSet=nextSets[0];const musclesForDay=Array.from(new Set([...nextSets.map(set=>set.muscle),...(sameDay.hasCardio?['Cardio']:[])]));const {id,...savedDay}=sameDay;
    const result=updateRecord(id,{...savedDay,muscles:musclesForDay,topSets:nextSets,lift:firstSet?.lift,weight:firstSet?.weight,reps:firstSet?.reps,calculatedMax:firstSet?.calculatedMax},{removedCardioIds:[...removedCardioIds.current]});if(!result.ok){setQuickLogMessage('The correction could not be saved. Refresh and try again.');return false}
    const localCorrected={...original,...corrected,completed:true,calculatedMax:calculateEstimatedOneRepMax(corrected.weight,corrected.reps)??undefined};setTopSets(current=>current.map((set,setIndex)=>setIndex===index?localCorrected:set));const oldKey=topSetKey(original);const newKey=topSetKey(localCorrected);setQuickLoggedKeys(current=>[...current.filter(key=>key!==oldKey),newKey]);setQuickLogMessage(`${corrected.lift} corrected to ${corrected.weight} ${weightUnit} ×${corrected.reps}.`);return true;
  };
  const choosePlanDay=(index:number)=>{setSelectedPlanDay(index);setTopSets(keepingTodaysWork(prescribeSplitDay(index)))};
  const saveWorkout=async()=>{
    setSaved(false);
    // A training day is worth saving without a top set: a body-weight check-in, a
    // note, an effort rating or an already quick-logged set are all real records.
    // This guard used to demand a set/lift/cardio while the message promised
    // otherwise, and it was stricter than the one that opens the review.
    /* A day with nothing on it is not a training day. `planDayActive` used to
       pass this guard on any split day with muscles, so Finish Day with zero
       sets wrote a strength session, lit the split day as done and advanced the
       cycle — for a workout that never happened. */
    /* A BLANK DAY WITH MUSCLES TICKED IS A WORKOUT. Not every session gets a top
       set typed in; "I trained chest and back" is the athlete's own statement,
       and it counts in Activities and in muscle frequency. */
    const blankMuscles=chipMuscles();
    if(!editingRecord&&!completedTopSets.length&&!savedTopSetKeys.length&&!hasCardio&&!quickLoggedKeys.length&&!bodyWeightToSave&&!notes.trim()&&!effort&&!blankMuscles.length){setSaveMessage('Log a top set or a cardio session first — Finish Day saves what you did.');return}
    /* Once the day exists its title stands. Logging cardio creates the day up
       front, which advances the split cursor — recomputing the title here
       would then stamp the NEXT split day's name onto the session that was
       just logged. */
    const existingDay=records.find(record=>record.date===sessionIso);
    /* EXCEPT WHEN THE ATHLETE HAS JUST SAID WHICH DAY IT IS. The stickiness
       above is there so the split cursor advancing cannot restamp a finished
       session — it is not a reason to keep a name the athlete has explicitly
       overruled. Preston assigned a Strava import to Legs 2 and it stayed
       titled "Afternoon Weight Training": "this should never be the case if
       I'm choosing my split day". Choosing the day names the day. */
    const assignedName=dayOverride?savedDays[selectedPlanDay]?.name:'';
    const title=assignedName||editingRecord?.title||existingDay?.title||(usingSplit?(plannedDay?.name||'Planned Workout'):written?.name||'Custom Workout');
    /* The sheet is the only way a set is entered, and it saves as completed —
       so the day's sets ARE the completed ones. There is no half-typed manual
       lift left on the screen to rescue at save time any more. */
    /* EDITING REPLACES THE DAY WHOLESALE, so a set saved through the sheet
       during this visit — on the live record but excluded from the editor's
       rows on purpose — has to ride along, or Finish Day deletes it. */
    const quickLoggedLive=editingRecord?(editingRecord.topSets||[]).filter(set=>quickLoggedKeys.includes(topSetKey(set))):[];
    const savedTopSets=[...completedTopSets,...quickLoggedLive];const firstSet=savedTopSets[0];
    /* MUSCLES WORKED HAVE ONE SOURCE OF TRUTH. Training the split: the split
       day's muscle list, exactly. Custom work: the primary movers of the
       exercises actually logged — pull ups log Back, bench logs Chest. No
       hand-picked chips, no lift-of-the-moment additions. */
    const exerciseDriven=Array.from(new Set(savedTopSets.flatMap(set=>{const primary=liftPrimary(set.lift);return primary.length?primary:[set.muscle]}))).filter(muscle=>muscle!=='Cardio');
    const assignedDayMuscles=(editingRecord
      ?(dayOverride?savedDays[selectedPlanDay]?.muscles:editingRecord.splitPosition?savedDays[editingRecord.splitPosition-1]?.muscles:undefined)
      :((usingSplit||dayOverride)?plannedDay?.muscles:undefined))?.filter(muscle=>muscle!=='Cardio');
    /* Editing a custom day takes the chips as they now stand — unticking one
       removes it — plus whatever the logged lifts train. */
    const contentMuscles=assignedDayMuscles?.length?assignedDayMuscles:editingCustom?Array.from(new Set([...blankMuscles,...exerciseDriven])):(blankMuscles.length||exerciseDriven.length)?Array.from(new Set([...blankMuscles,...exerciseDriven])):(editingRecord?.muscles||[]).filter(muscle=>muscle!=='Cardio');
    const storedDay=editingRecord?records.find(record=>record.id===editingRecord.id)||editingRecord:records.find(record=>record.date===sessionIso);
    const finishCardio=withSyncedCardio(hasCardio?cardioSessions:[],storedDay);
    const draft={date:sessionIso,title,muscles:Array.from(new Set([...contentMuscles,...(hasCardio?['Cardio']:[])])),topSets:savedTopSets.length?savedTopSets:undefined,lift:firstSet?.lift,weight:firstSet?.weight,reps:firstSet?.reps,calculatedMax:firstSet?.calculatedMax,hasCardio:hasCardio||finishCardio.length>0,cardioSessions:finishCardio.length?finishCardio:undefined,effort:effort||undefined,notes:notes.trim()||undefined,bodyWeight:bodyWeightToSave,...recommendationMetadata,selectedRecommendationTopSetIds:savedTopSets.map(set=>set.recommendationTopSetId).filter((id):id is string=>Boolean(id)),
      /* The session's length came from the watch, not this form; editing the
         day re-saves it whole, and leaving it out erased the Garmin minutes. */
      ...(editingRecord?.durationMinutes?{durationMinutes:editingRecord.durationMinutes}:{})};
    /* A second session added to an already-saved day keeps THAT DAY's identity.
       Without this, the split cursor has advanced by the time the athlete comes
       back, and the add stamps the NEXT day's muscles and slot onto a finished
       workout — Colton's chest-and-back badge on a legs day, seen from the
       other side. */
    if(existingDay&&!editingRecord&&!dayOverride){
      /* The ticked muscles ride along too. Logging cardio saves the day early
         with only "Cardio" on it, so a custom day of a run plus chest and back
         ticked — no top set — reached Finish as an existing day and lost the
         chest and back: no strength dot in Activities, nothing in frequency. */
      draft.muscles=Array.from(new Set([...existingDay.muscles.filter(muscle=>muscle!=='Cardio'),...blankMuscles,...exerciseDriven,...(hasCardio||existingDay.hasCardio?['Cardio']:[])]));
      draft.recommendationId=existingDay.recommendationId;draft.splitId=existingDay.splitId;draft.splitDayId=existingDay.splitDayId;draft.splitPosition=existingDay.splitPosition;
    }
    /* THE LOGGED DAY'S SPLIT IDENTITY FOLLOWS ITS CONTENT, not the queue.
       Completing a recommendation used to assume you did the recommended day:
       Colton trained legs on a Chest & Back day and the save stamped position
       1 onto a squat session, marking Chest & Back done and lying to the
       cursor. If what was actually logged matches a different split day and
       matches the recommended day NOT AT ALL, the day is saved as the one it
       is — and the recommendation is left uncompleted, so the cycle continues
       from where the athlete really trained. */
    let contentMismatch=false;
    if(workoutSource==='plan'&&!editingRecord&&!dayOverride&&recommendation&&savedDays.length){
      /* Judge by EVIDENCE — sets that were actually logged (plus an explicit
         manual muscle selection), never the recommendation's own muscle list,
         which rides into draft.muscles whether or not anything was done. */
      const evidence=new Set<string>([...exerciseDriven,...(existingDay?.topSets||[]).flatMap(set=>{const primary=liftPrimary(set.lift);return primary.length?primary:[set.muscle]})].filter(muscle=>muscle!=='Cardio'));
      if(evidence.size){
        const scoreOf=(muscles:string[]=[])=>muscles.reduce((total,muscle)=>total+(evidence.has(muscle)?1:0),0);
        const recScore=scoreOf(recommendation.splitDay.muscles);
        /* A TIE GOES TO THE NEAREST DAY AHEAD, NEVER THE FIRST IN THE LIST.
           "Sharms" and "Sharms 2" carry the same muscles; picking the first
           match saved a Sharms 2 session as position 3, and the cycle,
           told position 3 was done, moved to 4 — Long Run the morning after
           Sharms 2, with Rest skipped. Ties resolve to the split day closest
           at or after the one that was due. */
        let bestIndex=-1,bestScore=0;const count=savedDays.length;const duePos=recommendation.splitDay.position;
        const distance=(index:number)=>((index+1-duePos)%count+count)%count;
        savedDays.forEach((day,index)=>{const score=scoreOf((day.muscles||[]).filter(muscle=>muscle!=='Cardio'));if(score>bestScore||(score===bestScore&&score>0&&distance(index)<distance(bestIndex))){bestScore=score;bestIndex=index}});
        if(recScore===0&&bestScore>0&&bestIndex+1!==recommendation.splitDay.position){
          contentMismatch=true;
          draft.title=savedDays[bestIndex].name||title;
          draft.recommendationId=undefined;draft.splitDayId=undefined;
          draft.splitId=activeSplitId;draft.splitPosition=bestIndex+1;
          /* The matched split day's list IS the muscles — split stays the
             single source of truth once the right day is identified. */
          draft.muscles=Array.from(new Set([...(savedDays[bestIndex].muscles||[]).filter(muscle=>muscle!=='Cardio'),...(hasCardio||existingDay?.hasCardio?['Cardio']:[])]));
        }
      }
    }
    let result=editingRecord?updateRecord(editingRecord.id,draft,{removedCardioIds:[...removedCardioIds.current]}):addRecord(draft);
    /* FINISHING A DAY WHOSE SETS WERE ALREADY SAVED IS NOT A DUPLICATE. Every
       set is saved the moment it is logged, so by Finish Day the record
       already holds them — and addRecord, seeing nothing new, refused with
       "already in your history" and the button did nothing. The day's details
       (effort, notes, body weight) go onto the existing record instead. */
    if(!result.ok&&'duplicate' in result&&result.duplicate&&!editingRecord){
      const day=result.duplicate;
      result=updateRecord(day.id,{...day,effort:effort||day.effort,notes:notes.trim()||day.notes,bodyWeight:bodyWeightToSave||day.bodyWeight,muscles:draft.muscles.length?Array.from(new Set([...day.muscles,...draft.muscles])):day.muscles},{removedCardioIds:[...removedCardioIds.current]});
    }
    if(!result.ok){setSaveMessage(editingRecord?'This workout could not be found. Return to History and try again.':'This exact workout is already in your history. Nothing was saved twice.');return}
    // Only real training closes out the day's recommendation. A body-weight
    // check-in or a note must not consume the workout you still owe.
    if(!editingRecord&&!requestedDate&&workoutSource==='plan'&&!contentMismatch&&(savedTopSets.length>0||savedTopSetKeys.length>0||hasCardio||quickLoggedKeys.length>0))markCompleted();markWorkoutDone(sessionIso);setSaved(true);navigate(editingRecord?'/history':'/');
  };
  const removeWorkout=async()=>{if(!editingRecord||!window.confirm(`Delete the workout record for ${todayShort}? This permanently removes it from History and Insights.`))return;setSaveMessage('');const removed=await deleteRecord(editingRecord.id);if(removed)navigate('/history');else setSaveMessage('The workout could not be deleted. Check the sync message and try again.')};
  if(editId&&!editingRecord)return <div className="narrow stack-xl"><PageIntro eyebrow="WORKOUT HISTORY" title="Workout not found" copy="This workout may have been removed from this device."/><section className="card"><Link className="button" to="/history">Return to History</Link></section></div>;
  /* RESUME MUST LEAD TO FINISH. Today said "In progress · Resume workout",
     and Resume landed here — "Today · complete", with no way to finish — so
     the day stayed in progress for good. While the day is still open, this
     screen says so and its first button finishes it. */
  const stillOpen=Boolean(completedOnEntry&&openWorkout(sessionIso));
  const finishOpenDay=()=>{markWorkoutDone(sessionIso);navigate('/')};
  if(completedOnEntry)return <div className="narrow stack-xl workout-editor completed-workout-entry">
    <PageIntro eyebrow={todayLong.toUpperCase()} title={stillOpen?'Workout in progress':'Today is logged'}/>
    <section className="card completed-day-card">
      <span className="completed-day-check"><Icon name="check" size={18} stroke={2.6}/></span>
      <div><span className="eyebrow">{stillOpen?'Today · in progress':'Today · complete'}</span><h2>{completedOnEntry.title}</h2><p>{completedOnEntry.muscles.filter(muscle=>muscle!=='Cardio').join(' · ')||(completedOnEntry.hasCardio?'Cardio':'Completed training')}</p></div>
      <CompletedDayReview record={completedOnEntry} unit={weightUnit} records={records} metric={weightUnit==='kg'}/>
      {stillOpen&&<button type="button" className="button wide finish-open-day" onClick={finishOpenDay}>Finish workout</button>}
      <footer><Link className={stillOpen?'button ghost':'button'} to={`/workout?edit=${completedOnEntry.id}&cardio=1`}>＋ Add a session</Link><Link className="button ghost" to={`/workout?edit=${completedOnEntry.id}`}>Edit workout</Link><Link className="button ghost" to="/history">Open history</Link></footer>
      <small className="second-session-hint">Two-a-day? “Add a session” opens today’s log so an evening run or extra lift lands on the same training day.</small>
    </section>
  </div>;
  return <div className="narrow stack-xl workout-editor">{/* THE INTRO DESCRIBED THE BUTTONS DIRECTLY UNDER IT. "Start from today's
        plan, pick a day from your split, or record only what you did" is the
        three source buttons, read out. Editing and back-dating still get a
        line, because those two states are not obvious from the screen. */}
    <PageIntro copy={editingRecord?'Update the saved results for this day.':requestedDate?'Log anything you completed on this date — it saves as one training day.':''} />
    {editingRecord&&<section className="coach-loaded"><div><span>Editing completed session</span><strong>{editingRecord.title}</strong><small>Saving replaces this session on {todayShort}; it will not create a duplicate.</small></div><div className="button-row"><Link to="/history">Cancel</Link><button type="button" className="text-button danger" onClick={removeWorkout}>Delete workout</button></div></section>}
    {editingRecord&&savedDays.length>0&&<section className="card form-card edit-split-assign"><label className="plan-day-picker">Split day for this workout<select value={dayOverride?String(selectedPlanDay):(editingRecord.splitPosition?String(editingRecord.splitPosition-1):'')} onChange={event=>{/* PICKING THE DAY BRINGS THE DAY'S LIFTS. Assigning Chest & Back to a morning run used to change only a label: the sets to log still had to be found by hand. The day's prescribed top sets now appear as rows, after whatever is already logged. */const logged=topSets.filter(set=>set.lift&&set.weight>0&&set.reps>0);if(event.target.value===''){setDayOverride(false);setTopSets(logged);return}const index=Number(event.target.value);setSelectedPlanDay(index);setDayOverride(true);const done=new Set(logged.map(set=>canonicalLiftKey(set.lift)));setTopSets([...logged,...prescribeSplitDay(index).filter(set=>!done.has(canonicalLiftKey(set.lift)))])}}><option value="">Not assigned</option>{savedDays.map((day,index)=><option key={`${day.name}-${index}`} value={index}>{day.name}{editingRecord.splitPosition===index+1?' · currently assigned':''}</option>)}</select></label><small>Assigning a split day counts this session toward it and the cycle continues from there.</small></section>}
    {/* "SAVED DAILY RECOMMENDATION · Today, Log, and Coach are using recommendation 3f2a…" was the engine talking to itself. */}{!editingRecord&&<section className="card workout-source-card compact-workout-source"><div className="workout-date"><div><span className="eyebrow">{todayShort}</span><strong>{workoutSource==='plan'?(plannedDay?.name||'Today’s workout'):workoutSource==='split'?(savedDay?.name||'Choose a day'):written?.name||'Blank workout'}</strong></div><button type="button" className="text-button workout-change" onClick={()=>setShowSources(open=>!open)} aria-expanded={showSources}>{showSources?'Done':'Change'}</button></div>{/* The day was already chosen on Today; the options stay behind Change. */}{showSources&&<div className="source-options"><button className={workoutSource==='plan'?'active':''} onClick={()=>{setWorkoutSource('plan');setDayOverride(false);setSelectedPlanDay(recommendationIndex);setTopSets(keepingTodaysWork(recommendationTopSets))}}><b>Today’s plan</b></button><button className={workoutSource==='split'?'active':''} onClick={()=>{setWorkoutSource('split');setDayOverride(true);setTopSets(keepingTodaysWork(prescribeSplitDay(selectedPlanDay)))}}><b>Pick a day</b></button><button className={workoutSource==='blank'?'active':''} onClick={()=>{setWorkoutSource('blank');setDayOverride(false);setTopSets([])}}><b>Blank</b></button></div>}{showSources&&workoutSource==='split'&&(savedDays.length>0?<label className="plan-day-picker">Which day of your split<select value={selectedPlanDay} onChange={event=>{const index=Number(event.target.value);setSelectedPlanDay(index);setDayOverride(true);setTopSets(keepingTodaysWork(prescribeSplitDay(index)))}}>{savedDays.map((day,index)=><option key={`${day.name}-${index}`} value={index}>{day.name}{recommendation&&index===recommendationIndex?' · due today':''}</option>)}</select></label>:<p className="empty-history">Build a split in Plan first — then its days appear here.</p>)}{/* The "Split position 1 · Chest · Back · Synced with Today and Coach." card said the day's name a third time; the title above and the picker already do. */}{workoutSource==='blank'&&!written&&<div className="free-muscle-picker"><div><span className="field-caption">WHAT DID YOU TRAIN?</span><small>Pick the muscle groups — they decide which exercises are offered and what this day counts toward.</small></div><div className="muscle-picker">{muscleOptions.filter(muscle=>muscle!=='Cardio').map(muscle=><button type="button" className={freeMuscles.includes(muscle)?'muscle-chip active':'muscle-chip'} onClick={()=>toggleFreeMuscle(muscle)} key={muscle}>{muscle}</button>)}</div>{!freeMuscles.length&&<small className="free-muscle-hint">Cardio-only day? Leave these empty and log it below.</small>}</div>}</section>}
    {/* A split day says what was trained; the muscle chips are for a day with none. */}{editingCustom&&!dayOverride&&<section className="card workout-source-card compact-workout-source edit-muscles"><div className="free-muscle-picker"><div><span className="field-caption">WHAT DID YOU TRAIN?</span><small>These decide what this day counts toward in Activities and muscle frequency.</small></div><div className="muscle-picker">{muscleOptions.filter(muscle=>muscle!=='Cardio').map(muscle=><button type="button" className={freeMuscles.includes(muscle)?'muscle-chip active':'muscle-chip'} onClick={()=>toggleFreeMuscle(muscle)} key={muscle}>{muscle}</button>)}</div></div></section>}
    {/* LOGGING IS LINEAR AND SMALL. The old screen opened on a full entry form —
        lift dropdown, history browser, two dials, a calculated-max card — all
        for a set that had not happened yet. The day now reads as a compact list;
        entering a set is a popup (the sheet), so the screen holds the day and
        the popup holds the question. */}
    {!editingRecord&&workoutSource==='blank'&&<ForgeWritesIt dateIso={sessionIso} session={written} onSession={setWritten}/>}
    {!topSets.length&&!cardioOnlyDay&&<section className="card form-card top-set-launch"><div className="section-title compact-title"><div><h3>Lifts</h3></div></div><button type="button" className="button add-top-set-button" onClick={openTopSetSheet}>＋ Add a lift</button></section>}
    {addingTopSet&&<TopSetSheet unit={weightUnit} exercises={strengthCatalogue} suggested={allowedStrengthExercises.map(exercise=>exercise.name)} dayMuscles={sourceMuscles.filter(muscle=>muscle!=='Cardio')} existing={topSets.map(set=>set.lift).filter(Boolean)} onClose={()=>setAddingTopSet(false)} onSave={saveTopSetFromSheet} blockedReason={noDayReason} askFor={sheetAsk}/>}
    {prCelebration&&<PrCelebration lift={prCelebration.lift} weight={prCelebration.weight} previous={prCelebration.previous} unit={weightUnit} onDone={dismissPrCelebration}/>}
    {topSets.length>0&&<TopSetCards askFor={planAskFor} planLabel={plannedDay?.name?`FROM ${plannedDay.name.toUpperCase()}`:undefined} sets={topSets} onChange={updateTopSet} onQuickLog={quickLogTopSet} onEditLogged={editLoggedTopSet} loggedKeys={loggedTopSetKeys} exercises={allowedStrengthExercises} muscles={sourceMuscles.filter(muscle=>muscle!=='Cardio')} records={records} date={sessionIso} unit={weightUnit} onAdd={openTopSetSheet} onRemove={removeTopSet} onDeleteLogged={deleteLoggedTopSet} onCreateExercise={createExerciseForTopSet} blockedReason={noDayReason}/>}
    {quickLogMessage&&<div className="quick-log-flash" role="status"><small>{quickLogMessage}</small>
      {/* ONE TAP: HOW DID IT FEEL. Reps left in the tank tell the coach what weight and reps cannot. */}
      {feltLift&&<div className="felt" role="group" aria-label="How did that set feel?"><span>How did it feel?</span>{(['easy','good','hard'] as Effort[]).map(effort=><button type="button" key={effort} className={feltLift.chosen===effort?'on':''} onClick={()=>{saveEffort(sessionIso,feltLift.lift,effort);setFeltLift({...feltLift,chosen:effort})}}>{effort==='easy'?'Easy':effort==='good'?'Good':'Grinder'}</button>)}</div>}
    </div>}
    <CardioBuilder tucked={!cardioOnlyDay&&topSets.length>0} onEntriesChange={(hasEntries,entries)=>{noteCardioRemovals(entries);setHasCardio(hasEntries);setCardioSessions(entries);persistCardio(entries)}} initialOpen={Boolean(searchParams.get('cardio'))} initialEntries={editingRecord?.cardioSessions??todayRecord?.cardioSessions} plannedSummary={written&&workoutSource==='blank'?written.summary:usingSplit&&chosenRecommendation?.cardio?.selected?chosenRecommendation.cardio.summary:undefined} plannedCircuit={written&&workoutSource==='blank'?{name:written.name,plan:written.plan}:usingSplit&&chosenRecommendation?.cardio?.selected&&chosenRecommendation.cardio.session.plan.structure==='Circuit'?{name:chosenRecommendation.cardio.title,plan:chosenRecommendation.cardio.session.plan}:undefined}/>
    <details className="card form-card session-details" open={Boolean(editingRecord&&(editingRecord.notes||editingRecord.effort||editingRecord.bodyWeight))}><summary><span><strong>Notes &amp; body weight</strong><small>Optional</small></span></summary><div className="field-grid session-context"><DialField label="Today's body weight" kind="bodyweight" unit={weightUnit} value={bodyWeight} onChange={setBodyWeight} hint={setup?.currentWeight?`Optional · last on file ${setup.currentWeight} ${weightUnit}`:'Optional'} /><label>Session effort<select value={effort} onChange={e=>setEffort(e.target.value)}><option value="">Not recorded</option><option>Easy</option><option>Moderate</option><option>Hard</option><option>Max effort</option></select></label></div><label>Workout notes<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={4} placeholder="How did it feel?" /></label></details>
    {/* THE ONE ACTION THE SCREEN IS FOR, pinned where the thumb is, saying
        how much of the day is done — on a bar of its own, so it never sits on
        top of a set's Save button. */}
    <div className="workout-finish-bar">{saveMessage&&<div className={saved?'save-confirmation':'save-confirmation save-warning'} role="status">{saveMessage}{saved&&<> <Link to="/history">View in Activities <Icon name="arrow" size={14}/></Link></>}</div>}{(()=>{const done=topSets.filter(set=>set.lift&&loggedTopSetKeys.includes(set.id||`${set.muscle}::${set.lift}::${set.weight}::${set.reps}`)).length;return <>{!saved&&!editingRecord&&done>0&&<button type="button" className="button secondary wide pause-workout" onClick={()=>{markWorkoutOpen(sessionIso,window.location.hash.replace(/^#/,"")||"/workout");navigate('/')}}>Pause workout<small>Saved so far · resume from Today</small></button>}<button className="button wide save-workout" onClick={saveWorkout}>{saved?<>Workout saved <Icon name="check"/></>:<>Finish workout{topSets.length>0&&<small>{done} of {topSets.length} {topSets.length===1?'lift':'lifts'} done</small>}</>}</button></>})()}</div></div>;
}

export function InsightsPage() {
  return <div className="stack-xl"><PageIntro copy="True maxes, comparable sets, and training consistency — kept intentionally separate." />
    <section className="metrics-strip"><Metric value="1,210 lb" label="Strength total" delta="+35 lb in 90 days" /><Metric value="475 lb" label="Squat 1RM" /><Metric value="315 lb" label="Bench 1RM" /><Metric value="420 lb" label="Deadlift 1RM" /></section>
    <div className="dashboard-grid"><section className="card span-2"><div className="card-head"><div><span className="eyebrow">Squat · 12 months</span><h3>Tested 1RM progression</h3></div><select className="compact-select"><option>Squat</option><option>Bench Press</option></select></div><div className="line-chart"><div className="grid-lines"/><svg viewBox="0 0 600 190" preserveAspectRatio="none"><polyline points="0,155 85,148 170,118 255,126 340,85 425,92 510,48 600,31" fill="none" stroke="currentColor" strokeWidth="5" vectorEffect="non-scaling-stroke"/><circle cx="600" cy="31" r="7" fill="currentColor"/></svg><div className="chart-labels"><span>Sep</span><span>Nov</span><span>Jan</span><span>Mar</span><span>May</span><span>Jul</span></div></div></section><section className="card"><span className="eyebrow">Personal records</span><div className="record-list">{[['Squat','475 lb','Jul 21'],['Bench','315 lb','Jul 21'],['Hack Squat','500 ×3','Aug 2'],['Pull Ups','105 ×5','Jul 31']].map(r=><div key={r[0]}><span>{r[0]}</span><strong>{r[1]}</strong><small>{r[2]}</small></div>)}</div></section></div></div>;
}

export function ProfilePage() {
  return <div className="stack-xl"><section className="profile-hero"><div className="avatar xlarge">PN</div><div><span className="eyebrow">Athlete profile</span><h2>{athlete.name}</h2><p>@{athlete.username} · {athlete.level} · {athlete.goal}</p></div><Link className="button secondary" to="/onboarding">Edit profile</Link></section><section className="metrics-strip compact"><Metric value="190 lb" label="Current weight" /><Metric value="178 lb" label="Starting weight" /><Metric value={athlete.height} label="Height" /><Metric value={`${athlete.age}`} label="Age" /></section>
    <div className="profile-grid"><Link className="feature-card" to="/profile/split"><span className="feature-number">4 DAYS</span><h3>Build Your Split</h3><p>Push Strength · Pull Strength · Lower Body · Upper Volume</p><b>Manage training split <Icon name="arrow" size={14}/></b></Link><Link className="feature-card" to="/friends"><span className="feature-number">8 FRIENDS</span><h3>Your training circle</h3><p>Share only the progress metrics you choose.</p><b>Manage friends <Icon name="arrow" size={14}/></b></Link><Link className="feature-card" to="/settings/security"><span className="feature-number">Secure</span><h3>Account & security</h3><p>Google sign-in, authenticator, and active sessions.</p><b>Open security <Icon name="arrow" size={14}/></b></Link><Link className="feature-card" to="/settings/billing"><span className="feature-number">Pro trial</span><h3>Plan & billing</h3><p>14 days remaining. No charge during this prototype.</p><b>View plan <Icon name="arrow" size={14}/></b></Link></div></div>;
}

export function OnboardingPage() {
  const [step,setStep]=useState(1); return <div className="narrow stack-xl"><PageIntro eyebrow={`PROFILE SETUP · ${step} OF 3`} title={step===1?'Tell us about you':step===2?'Shape your training':'Privacy & preferences'} copy="This information makes recommendations safer, more relevant, and easier to compare over time." /><div className="stepper">{[1,2,3].map(n=><i key={n} className={n<=step?'active':''}/>)}</div><section className="card form-card">
    {step===1&&<><div className="field-grid"><label>Display name<input defaultValue="Preston Noland" /></label><label>Username<input defaultValue="prestonlifts" /></label><label>Date of birth<input type="date" defaultValue="1997-04-18" /></label><label>Height<input defaultValue="6 ft 0 in" /></label><label>Starting weight<input defaultValue="178 lb" /></label><label>Current weight<input defaultValue="190 lb" /></label></div></>}
    {step===2&&<><label>Primary goal<div className="choice-grid">{['Build strength','Build muscle','Improve endurance','General fitness'].map((x,i)=><button className={i===0?'choice active':'choice'} key={x}>{x}</button>)}</div></label><label>Experience level<select defaultValue="Advanced"><option>Beginner</option><option>Intermediate</option><option>Advanced</option><option>Competitive</option></select></label><label>Available equipment<textarea defaultValue="Barbell, rack, bench, cables, hack squat, dumbbells" /></label></>}
    {step===3&&<><label>Units<div className="segmented"><button className="active">Imperial</button><button>Metric</button></div></label><label>Profile visibility<select><option>Friends only</option><option>Private</option><option>Public</option></select></label><div className="toggle-row"><div><strong>Allow friend comparisons</strong><span>You still choose which metrics each friend can see.</span></div><input type="checkbox" defaultChecked /></div><div className="toggle-row"><div><strong>Training reminders</strong><span>Gentle reminders on scheduled workout days.</span></div><input type="checkbox" defaultChecked /></div></>}
    <div className="form-actions">{step>1&&<button className="button ghost" onClick={()=>setStep(step-1)}>Back</button>}<button className="button" onClick={()=>setStep(Math.min(3,step+1))}>{step===3?'Save profile':'Continue'} <Icon name="arrow"/></button></div></section></div>;
}

export function SplitBuilderPage() { return <div className="stack-xl"><PageIntro eyebrow="PROFILE · TRAINING PLAN" title="Build Your Split" copy="Give every training day a clear job. Your recommendations use this structure—not a generic weekly template." action={<button className="button">Save split</button>} /><section className="card split-summary"><div><span className="eyebrow">Active split</span><input className="title-input" defaultValue="Strength + Conditioning" /></div><div><strong>4</strong><span>training days</span></div><div><strong>3</strong><span>recovery days</span></div></section><div className="split-builder">{splitDays.map((d,i)=><section className="day-card" key={d.day}><div className="day-index">{String(i+1).padStart(2,'0')}</div><div className="day-content"><div className="card-head"><div><span className="eyebrow">{d.day}</span><h3>{d.name}</h3></div><button className="icon-button">•••</button></div><span className="field-caption">Muscle groups</span><div className="tag-row">{d.groups.map(g=><span className="tag" key={g}>{g}</span>)}</div><span className="field-caption">Focus lifts</span><div className="lift-list">{d.lifts.map(l=><span key={l}>{l}<b><Icon name="external" size={14}/></b></span>)}</div></div></section>)}<button className="add-day">＋ Add training day</button></div></div> }

export function FriendsPage() { const [query,setQuery]=useState(''); return <div className="stack-xl"><PageIntro eyebrow="COMMUNITY" title="Train alongside your people" copy="Friendships are mutual. Progress stays private until you choose what to share." /><div className="search-box"><span><Icon name="search" size={20}/></span><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search by username" /><button>Search</button></div><section><div className="section-row"><h3>Friend requests</h3><span className="count">1</span></div><div className="request-card"><span className="avatar blue">ML</span><div><strong>Morgan Lee</strong><small>@morgantrains · 3 mutual friends</small></div><button className="button small-button">Accept</button><button className="button ghost small-button">Decline</button></div></section><section><div className="section-row"><h3>Your friends</h3><span className="muted">8 total</span></div><div className="friends-grid">{friends.map(f=><article className="friend-card" key={f.username}><div className="friend-top"><span className="avatar" style={{background:f.accent,color:'#08110e'}}>{f.initials}</span><span className="status-dot">{f.status}</span></div><h3>{f.name}</h3><p>@{f.username}</p><div className="friend-stats"><span><strong>{f.sessions}</strong>sessions / week</span><span><strong>{f.total}</strong>strength total</span></div><div className="button-row"><Link className="button secondary small-button" to="/insights/compare">Compare</Link><button className="icon-button">•••</button></div></article>)}</div></section></div> }

export function ComparePage() { return <div className="stack-xl"><PageIntro eyebrow="FRIEND INSIGHTS" title="You vs. Adam" copy="A useful comparison without turning training into a leaderboard." action={<select className="compact-select"><option>Adam Davis</option><option>Jordan Miles</option></select>} /><div className="compare-head"><div><span className="avatar xlarge">PN</span><strong>You</strong><small>@prestonlifts</small></div><span>VS</span><div><span className="avatar xlarge mint">AD</span><strong>Adam</strong><small>@adamlifts</small></div></div><section className="card compare-table"><div className="compare-row header"><span>Metric</span><span>You</span><span>Adam</span></div>{[['Strength total','1,210 lb','1,145 lb'],['Weekly sessions','4','5'],['Current streak','6 days','12 days'],['Squat 1RM','475 lb','455 lb'],['Bench 1RM','315 lb','330 lb']].map(r=><div className="compare-row" key={r[0]}><span>{r[0]}</span><strong>{r[1]}</strong><strong>{r[2]}</strong></div>)}</section><section className="privacy-note"><span><Icon name="eye" size={22}/></span><div><strong>Adam shares 5 metrics with you</strong><p>Neither of you can see body weight, age, private notes, or workout details.</p></div><button>Edit what I share</button></section></div> }

export function SecurityPage() { return <div className="narrow stack-xl"><PageIntro eyebrow="ACCOUNT" title="Security" copy="Keep sign-in simple while protecting training history and personal information." /><section className="card settings-list"><div className="setting-row"><span className="setting-icon">G</span><div><strong>Google account</strong><small>preston@example.com</small></div><span className="verified">Connected</span></div><div className="setting-row"><span className="setting-icon">#</span><div><strong>Authenticator app</strong><small>Add a Google Authenticator-compatible second step.</small></div><button className="button secondary small-button">Set up</button></div><div className="setting-row"><span className="setting-icon"><Icon name="lock" size={18}/></span><div><strong>Active sessions</strong><small>1 device · Chrome on macOS</small></div><button className="text-button">Review</button></div></section><section className="card"><span className="eyebrow">Sign-in policy</span><h3>Google is your primary identity</h3><p className="muted">Your username is public inside the app, but it is not a password. Optional authenticator codes add protection without creating a second password to remember.</p></section></div> }

export function BillingPage() { return <div className="stack-xl"><PageIntro eyebrow="MEMBERSHIP" title="Choose the support you need" copy="Billing is a visual prototype. No payment information is collected yet." /><div className="plans"><article className="plan-card"><span className="eyebrow">Free</span><h3>$0 <small>/ forever</small></h3><p>Everything needed to log consistently.</p><ul><li>Workout and top-set logging</li><li>Goals and core insights</li><li>Up to 5 friends</li></ul><button className="button ghost wide">Current plan</button></article><article className="plan-card featured"><span className="plan-badge">Recommended</span><span className="eyebrow">Pro</span><h3>$7.99 <small>/ month</small></h3><p>Deeper guidance for serious progress.</p><ul><li>Advanced training insights</li><li>Unlimited friends and comparisons</li><li>AI-assisted programming</li><li>Data export and priority support</li></ul><button className="button wide">Start 14-day trial</button></article><article className="plan-card"><span className="eyebrow">Coach</span><h3>Coming soon</h3><p>Program and monitor multiple athletes.</p><ul><li>Coach dashboard</li><li>Athlete programming</li><li>Shared progress reports</li></ul><button className="button ghost wide" disabled>Join waitlist</button></article></div></div> }
