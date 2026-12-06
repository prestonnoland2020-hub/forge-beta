import { lastEffort } from '../../lib/setEffort';
import { createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type ReactNode } from 'react';
import { useToday } from '../../lib/dayClock';
import { isDemoMode } from '../../lib/env';
import { buildDailyRecommendation,recommendationFingerprint,DAILY_RECOMMENDATION_VERSION,type DailyRecommendation,type RecommendationSplitDay } from '../../lib/dailyRecommendationEngine';
import { useAuth } from '../auth/AuthProvider';
import { useGoals } from '../goals/GoalsProvider';
import { enduranceTarget } from '../../lib/qualitySession';
import { peakConflict } from '../../lib/interference';
import { paceModel } from '../../lib/paceModel';
import { medianWeeklyMiles,longestContinuousRun } from '../../lib/goalTrajectory';
import { catchUpMiles } from '../../lib/weekCatchUp';
import { runLines } from '../../lib/stats';
import { planRunningEvidence } from './planRunningEvidence';
import { useProfileSetup } from '../profile/ProfileSetupProvider';
import { useAdaptiveTraining } from './AdaptiveTrainingProvider';
import { useCoachingStrategy } from './CoachingStrategyProvider';
import { useTrainingLibrary } from './TrainingLibraryProvider';
import { useWorkoutHistory } from './WorkoutHistoryProvider';
import { loadCycleSnapshot,loadDailyRecommendation,saveDailyRecommendation,type CycleSnapshot } from './dailyRecommendationService';
import { readLocalAiPlan,currentWeekIndex,blockIsOver,planBlockFor,runningPeaks,wavePrescription,waveSlot,goalLiftNames,testsOneRepMax,resolveWeekRunning,weekCycleDays,bestsFromHistory,chooseMaxAttempts,loggedSinglesByLift,isRestDay,waveIndexOf,ACCESSORY_REPS,ACCESSORY_SESSIONS_PER_RAISE,FAILURES_BEFORE_BACKOFF,EXPOSURES_BEFORE_MAX} from './aiPlanService';
import { localDayIso } from '../../lib/time';
import { calculateEstimatedOneRepMax } from '../../lib/strength';
import { canonicalLiftKey,sameLift, splitDayKey } from '../../lib/liftAliases';
import { repeatShape,findCompletedRepeats } from '../../lib/sessionAlreadyDone';
import { useAthleteNotes } from './useAthleteNotes';
import type { PlannedCardio } from '../../components/CardioPlanBuilder';
import { bodyLogState,bodyLogReason,exerciseBlocked,easyRunWeeks } from '../../lib/bodyLog';
import { useTodayOverride } from './coachOverrides';
import { shortenRecommendation,easeRecommendation,moderateRecommendation,EASE_PERCENT } from '../../lib/coachActions';

type Value={recommendation:DailyRecommendation|null;loading:boolean;syncError:string|null;toggleTopSet:(id:string)=>void;setCardioSelected:(selected:boolean)=>void;markCompleted:()=>void;refresh:()=>void;
  /* The full prescription for ANY split position, built by the same pipeline
     as today's. The workout logger uses it when the athlete chooses a day the
     cycle does not currently owe. */
  recommendationFor:(position:number,name?:string)=>DailyRecommendation|null;
  /* The split's days, in order: the chips on Today pick from these. */
  splitDays:Array<{position:number;name:string;type:string;muscles:string[]}>;
  /* The calendar date recommendation.splitDay belongs to — today, or tomorrow
     when today has already been trained. */
  anchorDate:string;
  /* AND THE POSITION THAT DATE IS OWED, which is NOT always the position on
     `recommendation`. Once today's session is logged the stored row stays on
     screen as the completed day — that is the point of it — so its position is
     the day just FINISHED while anchorDate has moved to tomorrow. Anything
     drawing a calendar from the pair painted the finished day onto tomorrow:
     Preston logged Sharms 2 on Monday and the plan offered Sharms 2 again on
     Tuesday, with the rest day pushed to Wednesday and the whole week shifted
     behind it. The cursor knows the answer; this is it. */
  anchorPosition:number};
const Context=createContext<Value|null>(null);
const isoToday=()=>{const date=new Date();return`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`};

function localSplitDays():RecommendationSplitDay[]{
  try{const saved=JSON.parse(localStorage.getItem('forge-training-plan-v1')||'null') as {days?:Array<{name:string;dayType:string;muscles?:string[];exercises?:string[];cardio?:unknown[];cardioPolicy?:string}>}|null;return(saved?.days||[]).map((day,index)=>({position:index+1,name:day.name||`Day ${index+1}`,type:['strength','cardio','mixed','rest','hyrox'].includes(day.dayType)?day.dayType as RecommendationSplitDay['type']:'rest',muscles:day.muscles||[],exercises:day.exercises||[],cardioTypes:day.dayType==='hyrox'?['HYROX']:day.dayType==='cardio'||day.dayType==='mixed'?['Forge']:[],...(day.dayType==='hyrox'&&day.cardioPolicy==='planned'&&day.cardio?.[0]?{plannedCardio:day.cardio[0] as PlannedCardio}:{})}))}catch{return[]}
}

/* A HYROX DAY THE ATHLETE WROTE lives in the local plan (the server's split
   rows have no place for a circuit), so a split day from the server picks it up
   here by name. */
function withOwnHyrox(day:RecommendationSplitDay):RecommendationSplitDay{
  if(day.type!=='hyrox'||day.plannedCardio)return day;
  const own=localSplitDays().find(item=>item.type==='hyrox'&&item.name===day.name&&item.plannedCardio);
  return own?{...day,plannedCardio:own.plannedCardio}:day;
}

export function DailyRecommendationProvider({children}:{children:ReactNode}){
  const {user}=useAuth();const {goals}=useGoals();const {records}=useWorkoutHistory();const {profile,recovery,history}=useAdaptiveTraining();const {setup}=useProfileSetup();const {exercises}=useTrainingLibrary();const {strategy}=useCoachingStrategy();
  const [cycle,setCycle]=useState<CycleSnapshot>({nextPosition:1,revision:0,days:[]});const [stored,setStored]=useState<DailyRecommendation|null>(null);const [loading,setLoading]=useState(!isDemoMode);const [syncError,setSyncError]=useState<string|null>(null);const [refreshKey,setRefreshKey]=useState(0);
  /* A user-requested regenerate must WIN over the saved snapshot: without
     this flag the reload finds the old row, its fingerprint still matches,
     and the button hands back exactly the card it was asked to replace. */
  const forceRegenerate=useRef(false);
  useEffect(()=>{const refreshCycle=()=>setRefreshKey(key=>key+1);window.addEventListener('forge-training-cycle-changed',refreshCycle);window.addEventListener('forge-ai-plan-changed',refreshCycle);return()=>{window.removeEventListener('forge-training-cycle-changed',refreshCycle);window.removeEventListener('forge-ai-plan-changed',refreshCycle)}},[]);
  const fallbackDays=useMemo(()=>{const local=localSplitDays();if(local.length)return local;return(setup?.splitDays||[]).map((day,index)=>({position:index+1,name:day.name||`Day ${index+1}`,type:day.type.toLowerCase() as RecommendationSplitDay['type'],muscles:day.muscles||[],exercises:[],cardioTypes:day.type==='Hyrox'?['HYROX']:day.type==='Cardio'||day.type==='Mixed'?['Forge']:[]}))},[setup,refreshKey]);
  useEffect(()=>{if(isDemoMode||!user){setCycle(current=>({...current,days:fallbackDays}));setLoading(false);return}let active=true;setLoading(true);void loadCycleSnapshot(user.id).then(next=>{if(active){setCycle(next);setSyncError(null)}}).catch(error=>{if(active){setCycle(current=>({...current,days:fallbackDays}));setSyncError(error instanceof Error?error.message:'Could not load your split position.')}}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[user,fallbackDays,refreshKey]);
  const days=cycle.days.length?cycle.days:fallbackDays;const trainingDays=days.filter(day=>day.type!=='rest');
  /* Inference walks the WHOLE split, rest included. Matching the last logged
     day against trainingDays only meant the day after a rest day's neighbour
     was the next TRAINING day — the rest day was never a candidate, so the
     cycle silently shortened by one every lap. */
  const inferredPosition=useMemo(()=>{
    if(!days.length)return 1;
    const latest=[...records].filter(record=>(record.topSets||[]).length||(record.cardioSessions||[]).length||record.muscles.some(muscle=>muscle!=='Cardio')).sort((a,b)=>b.date.localeCompare(a.date))[0];
    if(!latest)return (trainingDays[0]||days[0]).position;
    let completedIndex=latest.splitPosition?days.findIndex(day=>day.position===latest.splitPosition):-1;
    if(completedIndex<0){
      const recordMuscles=new Set(latest.muscles.map(muscle=>muscle.toLowerCase()));
      const scored=days.map((day,index)=>({index,score:day.muscles.filter(muscle=>recordMuscles.has(muscle.toLowerCase())).length+(day.type==='cardio'&&latest.hasCardio?1:0)})).sort((a,b)=>b.score-a.score);
      if(scored[0]?.score)completedIndex=scored[0].index;
    }
    const next=days[(Math.max(-1,completedIndex)+1)%days.length];
    /* Same calendar rule as the stored cursor: rest is owed the day after
       training and no longer. */
    const gap=Math.round((new Date(`${isoToday()}T12:00:00`).getTime()-new Date(`${latest.date}T12:00:00`).getTime())/86400000);
    if(next.type==='rest'&&gap>=2){const nextIndex=days.findIndex(day=>day.position===next.position);return (days[(nextIndex+1)%days.length]||next).position}
    return next.position;
  },[records,days,trainingDays]);
  /* A REST DAY IS A DAY IN THE SPLIT. Every cursor path resolved against
     trainingDays — the split with rest filtered OUT — so a cursor landing on a
     rest day found nothing at or after it and wrapped to the first training
     day. Rest could never be shown: the cycle jumped from Sharms 2 straight to
     Chest & Back while the Plan tab was still scheduling the rest day. The
     cursor now walks the whole split.

     Rest is satisfied by the calendar, not by logging: it is due only until
     the day it fell on has passed, so the athlete rests today and the next
     training day is up tomorrow without tapping anything. Logging a workout
     anyway advances the cycle exactly as before. */
  /* ONLY A SPLIT DAY MOVES THE PLAN. A rest day that is due sits and waits, and
     after a couple of days of nothing it steps aside so the cycle is not
     stranded. But "nothing" has to mean no SPLIT day — an athlete who walks on
     a Saturday has not trained his split, and that walk should not be what
     decides his rest day has expired. Anything logged without a split position
     (a Strava import, a stray walk, a one-off row) leaves the cursor exactly
     where it was. */
  const lastSplitDayDate=useMemo(()=>[...records]
    .filter(record=>record.splitPosition&&((record.topSets||[]).length||(record.cardioSessions||[]).length))
    .sort((a,b)=>b.date.localeCompare(a.date))[0]?.date||'',[records]);
  const nextAfter=(position:number)=>days.find(day=>day.position>position)||days[0];
  const statePosition=(()=>{
    const atCursor=days.find(day=>day.position===cycle.nextPosition)||days.find(day=>day.position>cycle.nextPosition)||days[0];
    if(!atCursor)return trainingDays[0]?.position;
    /* Rest falls on the day AFTER the last logged session, so it is due while
       that gap is a single day. Once two days have passed the rest has been
       had and the next training day is up — an athlete away for a week is not
       owed a week of rest days. */
    const daysSinceLogged=lastSplitDayDate?Math.round((new Date(`${isoToday()}T12:00:00`).getTime()-new Date(`${lastSplitDayDate}T12:00:00`).getTime())/86400000):0;
    if(atCursor.type==='rest'&&daysSinceLogged>=2)return nextAfter(atCursor.position)?.position??atCursor.position;
    return atCursor.position;
  })();
  /* TODAY STAYS TODAY'S DAY ONCE SOMETHING IS LOGGED ON IT. The cursor is the
     position AFTER the last logged session, so the moment a set was saved the
     recommendation flipped to tomorrow's day — the logger's header changed to
     "Shoulders & Arms · position 2" under a Bench Press that had just been
     saved, and Finish Day then marked the wrong day complete. A day with work
     on it is pinned to the split day that work was logged against; the cursor
     moves on when the date does. */
  const todayRecord=records.find(record=>record.date===isoToday()
    &&((record.topSets||[]).some(set=>set.completed!==false)||(record.cardioSessions||[]).length>0));
  const trainedToday=Boolean(todayRecord);
  const pinnedPosition=todayRecord?.splitPosition&&days.some(day=>day.position===todayRecord.splitPosition)?todayRecord.splitPosition:undefined;
  /* WHAT THE ATHLETE AGREED WITH THE COACH. "Rest today" or "make it the
     upper day" is an override for today only; it never moves the cycle, and
     a day already trained is left alone. */
  const coachOverride=useTodayOverride(isoToday());
  /* THE BODY LOG IS READ BEFORE THE DAY IS CHOSEN, because being sick
     decides the day: every scheduled day is rest until it clears. */
  const {notes:athleteNotes}=useAthleteNotes();
  const bodyLog=useMemo(()=>bodyLogState(athleteNotes,isoToday()),[athleteNotes]);
  const coachSwap=!pinnedPosition&&coachOverride?.position&&days.some(day=>day.position===coachOverride.position)?coachOverride.position:undefined;
  const coachRest=!pinnedPosition&&(Boolean(coachOverride?.rest)||bodyLog.sick);
  const duePosition=pinnedPosition??coachSwap??(cycle.revision>0?(statePosition||cycle.nextPosition):inferredPosition);
  /* WHICH DAY THIS SPLIT DAY IS FOR. Pinned, it is today's. Unpinned on a day
     already trained (a record with no split position), the position is the
     one after the last session, so it belongs to tomorrow — and anything
     drawing a calendar from it has to know that. */
  const anchorDate=(()=>{if(!trainedToday||pinnedPosition)return isoToday();const next=new Date();next.setHours(12,0,0,0);next.setDate(next.getDate()+1);return`${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}-${String(next.getDate()).padStart(2,'0')}`})();
  const splitDayRaw=days.find(day=>day.position===duePosition)||trainingDays[0]||days[0]||{position:1,name:'Start training',type:'strength' as const,muscles:[],exercises:[],cardioTypes:[]};
  const splitDay=coachRest?{...splitDayRaw,name:'Rest day',type:'rest' as const,muscles:[],exercises:[],cardioTypes:[]}:splitDayRaw;
  const coachStamp=coachOverride?`${coachOverride.rest?'R':''}:${coachOverride.position||''}:${coachOverride.minutes||''}`:'';
  /* Re-read when the day turns, so a phone that slept overnight wakes to today's plan. */
  useToday();
  const date=isoToday();
  /* eslint-disable-next-line react-hooks/exhaustive-deps */
  const aiPlanStamp=useMemo(()=>readLocalAiPlan()?.generatedAt||'',[refreshKey]);
  /* The goal gate decides whether max week tests a lift, so the overlay MUST
     recompute when goals arrive. Without this the memo ran once against an
     empty goals list and the athlete's goal lift held a double on max week. */
  const goalStamp=useMemo(()=>goals.filter(goal=>goal.type==='Strength').map(goal=>`${goal.exercise}`).sort().join('|'),[goals]);
  /* A daily row is keyed to the athlete's running preferences and split, not
     just the date: a snapshot saved when the split had not loaded said "no
     cardio today" and outlived the correction, because the fingerprint never
     mentioned those inputs. */
  /* The overlay reads the split list and the athlete's running preferences to
     place cardio. Both arrive asynchronously, so the memo must recompute when
     they do — otherwise it decides "no run today" against an empty split and
     never revisits it. */
  /* A CHECK-IN CHANGES TODAY, so it is part of what today is fingerprinted
     on — otherwise the saved row from before the check-in was reused all day
     and "backing today off" was only ever a sentence on a card. */
  const recoveryStamp=recovery.confidence==='Low'?'':`${recovery.readiness}:${recovery.strengthFatigue}`;
  /* THE BODY LOG IS AN INPUT TO TODAY. A note is part of the fingerprint, so
     the saved row from before "my knee hurts" is not reused all day. */
  const bodyLogStamp=`${bodyLog.areas.join('+')}|${bodyLog.restrictions.join('+')}${bodyLog.sick?':sick':''}${bodyLog.easing?':easing':''}${bodyLog.easeRunning?':ease-run':''}${bodyLog.easeLifting?':ease-lift':''}|${(bodyLog.easeMuscles||[]).join('+')}|${(bodyLog.easeLifts||[]).join('+')}`;
  /* Starting numbers are an input too: giving them must replace the saved "Find your weight" row. */
  const startStamp=(setup?.startingNumbers||[]).map(item=>`${item.lift}:${item.weight}x${item.reps}`).join('+');
  const planInputsStamp=useMemo(()=>[days.map(day=>day.name).join('|'),setup?.runningDays,setup?.minWeeklyMileage,setup?.maxWeeklyMileage,recoveryStamp,bodyLogStamp,coachStamp,startStamp].join('::'),[days,setup?.runningDays,setup?.minWeeklyMileage,setup?.maxWeeklyMileage,recoveryStamp,bodyLogStamp,coachStamp,startStamp]);
  const inputFingerprint=useMemo(()=>recommendationFingerprint({date,splitDay,exercises,records,goals,loadBiasPercent:strategy.loadBiasPercent,cycleRevision:cycle.revision,aiPlanStamp,planInputsStamp}),[planInputsStamp,date,splitDay,exercises,records,goals,strategy.loadBiasPercent,cycle.revision,aiPlanStamp]);
  /* ONE PIPELINE, ANY DAY OF THE SPLIT.

     This used to build the due day and nothing else, so the workout logger —
     which lets the athlete pick a different split day — had no prescription to
     show and fell back to a hand-rolled list with weight 0 and reps 0. Picking
     "Chest & Back" on a day the cycle owed rest produced a blank logger and a
     prompt to map exercises the split had already named.
     
     Building a chosen day through a SEPARATE path would have been worse than
     the blank: two prescriptions for the same day, differing by whatever the
     shortcut left out. So the whole thing is a function of the day now, the due
     day is simply the argument Today passes, and the logger passes whichever
     day the athlete picked. */
  const buildBase=useCallback((rawDay:RecommendationSplitDay)=>{const day=withOwnHyrox(rawDay);return buildDailyRecommendation({date,splitDay:day,exercises,records,goals,recovery,profile,runningHistory:history,loadBiasPercent:strategy.loadBiasPercent,thresholdSecondsPerMile:day.type==='hyrox'?paceModel(records,enduranceTarget(goals),date,medianWeeklyMiles(records),setup?.excludedEfforts||[]).threshold:undefined,metric:setup?.units==='Metric',bodyLog,inputFingerprint:recommendationFingerprint({date,splitDay:day,exercises,records,goals,loadBiasPercent:strategy.loadBiasPercent,cycleRevision:cycle.revision,aiPlanStamp,planInputsStamp})});},[date,exercises,records,goals,recovery,profile,history,strategy.loadBiasPercent,cycle.revision,aiPlanStamp,planInputsStamp]);
  /* The stored AI program is authoritative for today's numbers: when its
     current week prescribes a top set for this split day, that exercise,
     weight, and reps replace the engine's guess — so Today, Plan, and the
     coach all quote the same prescription. */
  /* Judged once per change of history, not once per split day asked about. */
  /* eslint-disable-next-line react-hooks/exhaustive-deps */
  const runEvidence=useMemo(()=>{const plan=readLocalAiPlan();return plan?planRunningEvidence(records,plan,setup,goals):null},[records,goals,setup,aiPlanStamp]);
  const applyPlan=useCallback((generatedBase:DailyRecommendation)=>{
    const storedPlan=readLocalAiPlan();
    if(!generatedBase||!storedPlan)return generatedBase;
    /* A FINISHED BLOCK PRESCRIBES NOTHING. Its weeks are clamped, so past the
       end this read the last week forever — a max single or a race-week taper
       repeated every day while the Plan tab said "Block complete". Between
       blocks Today is the engine's day, the same as before a block existed. */
    if(blockIsOver(storedPlan,date))return generatedBase;
    const rawWeek=storedPlan.plan.weeks[currentWeekIndex(storedPlan)];
    if(!rawWeek)return generatedBase;
    /* Same correction the Plan page applies: the athlete's stated running days
       and mileage floor decide the week, so Today never comes up empty on a
       day the plan simply forgot to schedule. */
    /* THE SAME WINDOW THE PLAN PAGE MEASURES — computed by the same helper,
       from the plan's own start date. Rotating the cycle to start on today
       instead produced a different set of easy days and therefore a different
       split of the week's miles: Today said 6.5 mi for the run the Plan tab
       called 3.5. One window, one answer. */
    const planRhythm=(()=>{try{return (JSON.parse(localStorage.getItem('forge-training-plan-v1')||'null')?.rhythm==='weekly'?'weekly':'rolling') as 'weekly'|'rolling'}catch{return 'rolling' as const}})();
    const windowDays=weekCycleDays(storedPlan.startDate,currentWeekIndex(storedPlan),days,planRhythm,{position:generatedBase.splitDay.position});
    const windowStartIso=(()=>{const start=new Date(`${storedPlan.startDate}T12:00:00`);start.setDate(start.getDate()+currentWeekIndex(storedPlan)*7);return `${start.getFullYear()}-${String(start.getMonth()+1).padStart(2,'0')}-${String(start.getDate()).padStart(2,'0')}`;})();
    const week=resolveWeekRunning(rawWeek,windowDays,{easyRunWeeks:easyRunWeeks(athleteNotes,isoToday()),runningDays:Number(setup?.runningDays)||profile?.runningDays,minWeeklyMileage:Number(setup?.minWeeklyMileage)||0,maxWeeklyMileage:Number(setup?.maxWeeklyMileage)||0,weeklyMileage:Number(setup?.weeklyMileage)||profile?.weeklyMileage,/* The profile's readiness, as the Plan tab resolves with: a low-confidence guess counts as ready, so a hard run is never dropped here and kept there. */readiness:profile?.readiness,goalPaceSecondsPerMile:enduranceTarget(goals)?.paceSecondsPerMile,goalMiles:enduranceTarget(goals)?.miles,/* The same evidence the Plan tab resolves with — what he actually runs, his longest run, the judged paces and ladder levels. Without them the hard run was sized differently here, and the easy miles left over with it: Today said 3 mi where the week list said 2.5. */longestRunMiles:profile?.longestRunMiles,recentWeeklyMileage:medianWeeklyMiles(records),recentLongestRun:longestContinuousRun(records),paces:runEvidence?.paces||paceModel(records,enduranceTarget(goals),date,medianWeeklyMiles(records),setup?.excludedEfforts||[]),levels:runEvidence?.levels.levels},planBlockFor(storedPlan,goals));
    /* THE PLAN OWNS TODAY'S CARDIO. The engine's weekly generator was a
       second opinion that could contradict the block — 4 × 200 m on a leg
       day the plan had given an easy run. With a stored plan, today's cardio
       is exactly the plan's placement for this split day: long run on
       longRunDay, quality on qualityDay (never on a lower-body day), the
       plan's easy run on its easy days, and NOTHING anywhere else. */
    /* A HYROX day is Forge's own session; the plan's runs never land on it. */
    if(generatedBase.splitDay.type==='hyrox')return generatedBase;
    const dayName=generatedBase.splitDay.name;
    const LOWER=['Quads','Hamstrings','Glutes','Calves'];
    const lowerBody=(generatedBase.splitDay.muscles||[]).some(muscle=>LOWER.includes(muscle))
      ||(week.topSets||[]).some(set=>splitDayKey(set.splitDay)===splitDayKey(dayName)&&/squat|deadlift|lunge|leg press|rdl/i.test(set.exercise))
      ||/\bleg/i.test(dayName);
    const planSession=(role:'Long'|'Quality'|'Easy',title:string,summary:string,rationale:string,plan:Record<string,unknown>):NonNullable<DailyRecommendation['cardio']>=>({
      id:`plan-cardio-${role.toLowerCase()}-${week.week}`,title,summary,rationale,selected:true,
      session:{id:`plan-${role.toLowerCase()}-${week.week}`,goal:'AI program',event:'Custom Run',role,title,phase:week.phase,week:week.week,
        plan:{id:Date.now(),targetSource:'Goal generated',...plan} as never,
        rationale,placement:dayName,stress:role==='Quality'?'High':role==='Long'?'Moderate':'Low',progression:'',scaleNotes:[],status:'Scheduled'},
    });
    let doneQuality:ReturnType<typeof findCompletedRepeats>=null;
    const planCardio=(()=>{
      if(week.longRunMiles>0&&week.longRunDay===dayName)
        return planSession('Long','Long run',`Long Run · ${week.longRunMiles} mi @ ${week.longRunPace}`,`Week ${week.week} long run from your program.`,{structure:'Steady',activity:'Long Run',distance:String(week.longRunMiles),distanceUnit:'miles',pace:week.longRunPace});
      if(week.quality&&!/no goal/i.test(week.quality)&&week.qualityDay===dayName&&!lowerBody){
        /* ALREADY RUN IT? THEN DO NOT ASK FOR IT AGAIN. The quality session is
           pinned to a split day, and an athlete with a track available on the
           Sunday runs it on the Sunday. Prescribing the same six 400s the next
           morning, with the six of them sitting one day back in the log, reads
           as an app that does not look at what it was given. Only the exact
           prescribed repeat distance counts as evidence — see
           sessionAlreadyDone for why a generic interval detector would misfire
           on device auto-laps. */
        const shape=repeatShape({title:week.quality,summary:`${week.quality}${week.qualityPace?` @ ${week.qualityPace}`:''}`});
        const done=shape?findCompletedRepeats(records,shape,generatedBase.date):null;
        if(!done)
          return planSession('Quality',week.quality,`${week.quality}${week.qualityPace?` @ ${week.qualityPace}`:''}`,`Week ${week.week} quality session from your program.`,{structure:'Custom',activity:'Quality Run',customTarget:`${week.quality}${week.qualityPace?` @ ${week.qualityPace}`:''}`});
        /* The session is spent for the week; what is left on this day is easy
           volume, if the week had any to give. Falling through to the easy
           branch below does exactly that. */
        doneQuality=done;
      }
      if((week.easyDays||[]).includes(dayName)){
        /* Today's easy run is the distance this day was allotted, at the
           athlete's easy pace — the same number the week's mileage sums. */
        const easyIndex=(week.easyDays||[]).indexOf(dayName);
        const allotted=week.easyRuns?.[easyIndex>=0?easyIndex:0];
        /* THE WEEK ADDS UP (lib/weekCatchUp): this day's share of the miles
           still to run, so doing what Today says lands on the week's total. */
        const weekStartIso=windowStartIso;
        const todayIndex=Math.max(0,Math.round((new Date(`${generatedBase.date}T12:00:00`).getTime()-new Date(`${weekStartIso}T12:00:00`).getTime())/86400000));
        const runDay=(name:string)=>name===week.longRunDay&&week.longRunMiles>0||name===week.qualityDay&&Boolean(week.quality)&&!/no goal/i.test(week.quality)||(week.easyDays||[]).includes(name);
        const runDaysLeft=windowDays.slice(todayIndex).filter(day=>runDay(day.name)).length;
        const runSoFar=runLines(records).filter(run=>run.date>=weekStartIso&&run.date<generatedBase.date).reduce((sum,run)=>sum+run.miles,0);
        const miles=allotted?catchUpMiles({allotted,weekMiles:week.mileage,runSoFar,runDaysLeft,longRunMiles:week.longRunMiles}):allotted;
        const behind=miles&&allotted&&miles>allotted;
        if(miles)return planSession('Easy','Easy run',`Easy Run · ${miles} mi @ ${week.easyPace}`,`Week ${week.week} easy volume from your program${behind?`, a little longer to keep the week at ${week.mileage} mi`:''}${lowerBody?' — easy only alongside heavy legs':''}.`,{structure:'Steady',activity:'Easy Run',distance:String(miles),distanceUnit:'miles',pace:week.easyPace});
        if(week.easyMinutes>0)return planSession('Easy','Easy run',`Easy Run · ${week.easyMinutes} min @ ${week.easyPace}`,`Week ${week.week} easy volume from your program${lowerBody?' — easy only alongside heavy legs':''}.`,{structure:'Steady',activity:'Easy Run',duration:String(week.easyMinutes),pace:week.easyPace});
      };
      return undefined;
    })();
    /* Say why, rather than silently dropping the session. An athlete who
       cannot see that Forge noticed assumes it forgot. */
    const planRunBlocked=bodyLog.blocksRunning&&planCardio&&/run/i.test(planCardio.title);
    const noImpact=planRunBlocked&&planCardio?(()=>{const minutes=Number((planCardio.session.plan as {duration?:string}).duration)||Math.round((Number((planCardio.session.plan as {distance?:string}).distance)||3)*9)||30;return{...planCardio,id:`${planCardio.id}-noimpact`,title:`Bike or row · ${minutes} min easy`,summary:`Bike or row · ${minutes} min easy`,rationale:`No running while you’re working around ${bodyLogReason(bodyLog).toLowerCase()}. ${minutes} easy minutes on the bike or rower keeps the aerobic work.`,session:{...planCardio.session,role:'Easy' as const,title:`Bike or row · ${minutes} min easy`,stress:'Low' as const,plan:{...(planCardio.session.plan as object),activity:'Bike',structure:'Steady',distance:undefined,distanceUnit:undefined,pace:undefined,duration:String(minutes)} as never}}})():planCardio;
    const cardioBase={...generatedBase,cardio:planCardio&&doneQuality&&!planRunBlocked
      ?{...planCardio,rationale:`${planCardio.rationale} Your ${week.quality} is already done — ${doneQuality.matched} × ${Math.round(doneQuality.meters)} m logged ${doneQuality.date===generatedBase.date?'today':`on ${doneQuality.date}`} — so today stays easy.`}
      :noImpact,bodyLogNote:generatedBase.bodyLogNote||(planRunBlocked?`${bodyLogReason(bodyLog)}: running swapped for bike or row.`:undefined)};
    const rawMatch=week?.topSets?.find(set=>set.splitDay===generatedBase.splitDay.name)||week?.topSets?.find(set=>splitDayKey(set.splitDay)===splitDayKey(generatedBase.splitDay.name));
    if(!rawMatch)return cardioBase;
    /* THE GOAL LIFT OWNS ITS DAY — same repair the Plan page applies, so
       Today never prescribes a machine variation on a day that maps the
       athlete's actual goal lift. */
    /* WITH TWO GOAL LIFTS ON ONE DAY, whichever sat first in the split's
       exercise list owned the day forever — so a race-week goal could never
       take priority over an old one. The nearest deadline owns it, and a day
       already prescribing one of the athlete's goal lifts is left alone. */
    const goalNames=goalLiftNames(goals);
    const goalDueByLift=new Map(goals.filter(goal=>goal.exercise).map(goal=>[canonicalLiftKey(String(goal.exercise)),goal.date?new Date(`${goal.date}T12:00:00`).getTime():Number.MAX_SAFE_INTEGER] as const));
    const dayGoalLifts=(generatedBase.splitDay.exercises||[]).filter(name=>goalNames.has(canonicalLiftKey(name)));
    const dayOwner=dayGoalLifts.some(name=>canonicalLiftKey(name)===canonicalLiftKey(rawMatch.exercise))
      ?rawMatch.exercise
      :[...dayGoalLifts].sort((a,b)=>(goalDueByLift.get(canonicalLiftKey(a))??Number.MAX_SAFE_INTEGER)-(goalDueByLift.get(canonicalLiftKey(b))??Number.MAX_SAFE_INTEGER)||a.localeCompare(b))[0];
    const matchRaw=dayOwner&&canonicalLiftKey(dayOwner)!==canonicalLiftKey(rawMatch.exercise)?{...rawMatch,exercise:dayOwner}:rawMatch;
    /* A goal lift the body log holds does not lead the day; the day keeps
       whatever the engine could prescribe around it. */
    const matchLibrary=exercises.find(item=>sameLift(item.name,matchRaw.exercise));
    if(matchLibrary&&exerciseBlocked(matchLibrary,bodyLog))return cardioBase;
    const match=matchRaw;
    /* EVERY recommended top set runs the same 8/6/4/2/1 wave — not just the
       day's goal lift. An accessory used to come from a separate progression,
       so one card on the day said "8-rep week" while the next said something
       else. Each lift now waves off ITS OWN calculated max through inverse
       Epley, from the athlete's current logged best: a PR yesterday raises
       today, a miss holds the wave. Only the goal-lift rule differs at the
       top of the wave — a tested single belongs to goal lifts alone; every
       other lift takes the heavy double instead. A lift with no logged
       history keeps the engine's baseline suggestion, since there is no max
       to wave off yet. */
    const weekIdx=currentWeekIndex(storedPlan);
    /* Today's prescription follows the WAVE rung, which is not the calendar
       week when the block entered the wave mid-way. */
    const waveIdx=waveIndexOf(storedPlan,weekIdx);
    const metric=Boolean(setup?.units==='Metric');
    const goalLifts=goalLiftNames(goals);
    /* Shared builder. This was a fourth copy, and its bare Epley read a logged
       405x1 as a 419 max — inflating a true single by 3.3% and prescribing off
       the inflated number. */
    const {bests:liveBests,singles:liveSingles,anchors:liveAnchors,sessions:liveSessions,misses:liveMisses,lastAt:liveLastAt,latest:liveLatest}=bestsFromHistory(records);
    /* ONE ATTEMPT PER LIFT PER WEEK, THE SAME ONE THE PLAN TAB PICKS. A
       rolling split shorter than seven days hits the same day twice inside a
       week; the Plan tab demoted the second exposure to the heavy double and
       Today did not, so the athlete was told to attempt a true single on both.
       `windowDays[0]` is today — the same window the running math uses — so
       both screens choose the same day. */
    /* THE SAME COSTS THE PLAN TAB USES, NOT SIMILAR ONES. A rolling split can
       land the same day name twice inside one window; the Plan tab charges the
       long run and the quality session to the FIRST occurrence only, and this
       charged every occurrence. Two different costs pick two different days
       and the two screens disagree about where the attempt is. */
    const longIndex=windowDays.findIndex(day=>day.name===week.longRunDay);
    const qualityIndex=windowDays.findIndex(day=>day.name===week.qualityDay);
    const easyNames=new Set(week.easyDays||[]);
    const easySet=new Set(windowDays.map((day,index)=>easyNames.has(day.name)?index:-1).filter(index=>index>=0));
    const weekStart=new Date(`${storedPlan.startDate}T12:00:00`);
    weekStart.setDate(weekStart.getDate()+currentWeekIndex(storedPlan)*7);
    /* Every set on every day, so a second goal lift on a day is weighed too,
       and the answer is a day per lift (see chooseMaxAttempts). */
    const attempts=chooseMaxAttempts(windowDays.map((day,index)=>{
      const dayIso=new Date(weekStart);dayIso.setDate(weekStart.getDate()+index);
      return{
        iso:localDayIso(dayIso),
        sets:(week.topSets||[]).filter(entry=>entry.splitDay===day.name).map(set=>{
          const key=canonicalLiftKey(set.exercise);
          const best=liveBests.get(key)||0;
          const setTests=testsOneRepMax(set.exercise,goalLifts);
          const live=best?wavePrescription(best,waveIdx,{metric,bestSingle:liveSingles.get(key)||0,tests:setTests,anchors:liveAnchors.get(key),accessory:!setTests,sessions:liveSessions.get(key)||0,misses:liveMisses.get(key),lastAt:liveLastAt.get(key),latest:liveLatest.get(key),ramped:(liveSessions.get(key)||0)>=EXPOSURES_BEFORE_MAX}):null;
          return{exercise:set.exercise,reps:live?.reps,hasHold:Boolean(live?.isMax)};
        }),
        cost:(index===longIndex?2:0)+(index===qualityIndex?3:0)+(easySet.has(index)?1:0),
      };
    }),loggedSinglesByLift(records));
    /* WHICH SLOT OF THE WINDOW TODAY ACTUALLY IS.

       This asked attemptDays.has(0). windowDays starts at the PLAN WEEK'S
       start date, not at today — the comment above it said otherwise and was
       wrong — so index 0 is today only on the one day a week the block began.
       On the other six the answer was about a different day entirely: Today
       handed out a 1RM attempt the Plan tab showed as a double, or printed
       "the attempt is scheduled on another day this week" over the day the
       Plan tab had chosen. */
    const noon=new Date();noon.setHours(12,0,0,0);
    const todayIndex=Math.max(0,Math.min(6,Math.round((noon.getTime()-weekStart.getTime())/86400000)));
    const isMaxWeek=waveSlot(waveIdx).isMax;
    /* ONE PEAK AT A TIME, decided the way the Plan tab decides it: when the
       race is nearer than the lift goal, the attempt holds at the double. */
    const horizons=planBlockFor(storedPlan,goals);
    const raceOwnsWeek=(tests:boolean)=>peakConflict({liftingMaxWeek:tests,runningPeakWeek:runningPeaks(week.phase),weeksToRace:horizons.weeksToRace,weeksToLiftGoal:horizons.weeksToLiftGoal})?.owner==='running';
    const waveFor=(exercise:string,fallback:{weight:number;reps:number},planned=false)=>{
      const key=canonicalLiftKey(exercise);
      const live={best:liveBests.get(key)||0,single:liveSingles.get(key)||0};
      const tests=testsOneRepMax(exercise,goalLifts);
      /* This lift's own attempt day, not whether the day holds any attempt. */
      const todayHoldsTheAttempt=attempts.get(key)===todayIndex;
      /* No logged history for this lift yet: nothing to wave off, so the
         engine's baseline stands and the card still asks for a first set. */
      /* The day's PLANNED lift asks for the week's reps, as the Plan tab and the
         coach do — "find your weight × 2" in a max week, not the engine's
         generic five. Only a lift the plan does not name keeps the engine's. */
      if(!live.best)return{weight:fallback.weight,reps:planned?Math.max(2,waveSlot(waveIdx).reps):fallback.reps,isMax:false,source:'baseline' as const,rationale:`Week ${week.week} of your program (${week.phase}) — log this lift once and it joins the wave.`};
      /* A tested single the athlete is not taking today falls back to the
         double the lift already earned, rather than being offered twice. */
      /* THE CHECK-IN KEEPS ITS PROMISE. The card says "Backing today off — no
         heavy singles, hold the load" under 55 and "easing" under 70, but the
         wave took no readiness input, so a beat-up athlete was still handed
         the attempt. Under 55 the single waits for another day; under 65 (or
         with high strength fatigue) the lift holds what it already did. */
      const lowReadiness=recovery.confidence!=='Low'&&recovery.readiness<55;
      const recovering=recovery.confidence!=='Low'&&(recovery.readiness<65||recovery.strengthFatigue==='High');
      const prescription=wavePrescription(live.best,waveIdx,{metric,bestSingle:live.single,tests:tests&&todayHoldsTheAttempt&&!lowReadiness&&!raceOwnsWeek(tests),holding:recovering||lastEffort(records,exercise)==='hard',anchors:liveAnchors.get(key),accessory:!tests,sessions:liveSessions.get(key)||0,misses:liveMisses.get(key),lastAt:liveLastAt.get(key),latest:liveLatest.get(key),ramped:(liveSessions.get(key)||0)>=EXPOSURES_BEFORE_MAX});
      const accessorySessions=liveSessions.get(key)||0;
      /* No session yet means the best is the starting number from setup, and the card says so. */
      const fromWhat=accessorySessions?`your best calc max ${live.best}`:`the starting number you gave (calc max ${live.best}) — your first logged set replaces it`;
      const slotLabel=prescription.isMax?'MAX WEEK — 1RM attempt':!tests?`${prescription.reps}-rep slot`:isMaxWeek&&raceOwnsWeek(tests)?'MAX WEEK — your race is closer, so the attempt holds at a heavy double':isMaxWeek?'MAX WEEK — the attempt is scheduled on another day this week':`${prescription.reps}-rep week`;
      /* A waved number IS derived from logged history — Today only prints a
         weight when the set says so, and an unwaved 'baseline' flag was
         hiding real prescriptions behind "Log a baseline set". */
      /* A lift with no goal on it is not on the wave's calendar at all — its
         cycle advances with its own sessions, so saying "week 4 of the wave"
         over it was describing a program it is not running. */
      const readinessNote=lowReadiness&&tests&&todayHoldsTheAttempt?` Readiness ${recovery.readiness} — the attempt waits for a better day.`:recovering?` Readiness ${recovery.readiness} — holding the load today.`:'';
      return{...prescription,source:'history' as const,rationale:(tests
        ?`8/6/4/2/1 wave · week ${week.week} (${slotLabel}) · from ${fromWhat}.`
        :`${ACCESSORY_REPS.join('/')} accessory cycle · session ${accessorySessions+1} on this lift (${slotLabel}) · ${(liveMisses.get(key)?.get(prescription.reps)||0)>=FAILURES_BEFORE_BACKOFF?`three misses at these reps, so this is the last load you completed at them`:`from ${fromWhat}, which gains a plate every ${ACCESSORY_SESSIONS_PER_RAISE}th completed session`}.`)+readinessNote};
    };
    /* The day's plan prescription leads with the goal lift; every other set
       keeps its own exercise and simply joins the wave. */
    let applied=false;
    const topSets=cardioBase.topSets.map(set=>{
      const leads=!applied&&(sameLift(set.exercise,match.exercise)||!generatedBase.topSets.some(other=>sameLift(other.exercise,match.exercise))&&set===generatedBase.topSets[0]);
      if(leads)applied=true;
      const exercise=leads?match.exercise:set.exercise;
      const wave=waveFor(exercise,set,leads);
      return{...set,exercise,weight:wave.weight,reps:wave.reps,source:wave.source,calculatedMax:calculateEstimatedOneRepMax(wave.weight,wave.reps)||0,rationale:wave.rationale};
    });
    return{...cardioBase,topSets};
  },[records,goals,setup,days,profile,aiPlanStamp,goalStamp,planInputsStamp,recovery,bodyLog,exercises,runEvidence]); // eslint-disable-line react-hooks/exhaustive-deps

  /* The due day, and the same pipeline for any other. `buildFor` is what the
     logger calls when the athlete overrides the day; nothing about it is a
     preview or an approximation — it is the identical prescription that day
     will carry when the cycle reaches it. */
  const buildFor=useCallback((day:RecommendationSplitDay)=>applyPlan(buildBase(day)),[applyPlan,buildBase]);
  const generated=useMemo(()=>{
    const built=buildFor(splitDay);
    if(!built)return built;
    /* Sick: the day is rest (coachRest above), and the card says why and
       how it ends. Easing back: the same session, lighter. */
    /* A fatigue note that names one part of training eases that part only —
       "keep the running easy" does not take ten percent off the squat. */
    const easeMuscles=bodyLog.easeMuscles||[];const easeLifts=bodyLog.easeLifts||[];
    const partial=!bodyLog.easing&&!bodyLog.sick&&!coachRest&&(bodyLog.easeRunning||bodyLog.easeLifting||easeMuscles.length>0||easeLifts.length>0);
    const partialScope={cardio:Boolean(bodyLog.easeRunning),set:(set:{exercise:string;muscle:string})=>Boolean(bodyLog.easeLifting)||easeMuscles.includes(set.muscle)||easeLifts.some(lift=>sameLift(lift,set.exercise))};
    const lighter=bodyLog.easing&&!bodyLog.sick&&!coachRest?easeRecommendation(built,setup?.units==='Metric')
      :partial?easeRecommendation(built,setup?.units==='Metric',partialScope):built;
    const partialNote=partial&&lighter!==built?[bodyLog.easeRunning&&built.cardio?'Easy running while you rebuild — lifting as planned':'',built.topSets.some(set=>set.weight>0&&partialScope.set(set))?`${EASE_PERCENT}% lighter on ${bodyLog.easeLifting?'your lifts':[...easeMuscles.length?['the '+easeMuscles.join(', ').toLowerCase()+' work']:[],...easeLifts].join(' and ')}`:''].filter(Boolean).join(' · '):'';
    const eased=bodyLog.pregnant&&lighter!==built?moderateRecommendation(lighter,setup?.units==='Metric'):lighter;
    /* Pregnancy and postpartum say what changed and whose word comes first. */
    const bodyNote=bodyLog.sick&&!pinnedPosition?'You’re sick, so today is a rest day. Tell Forge when you feel better and it will ease you back in.'
      :bodyLog.pregnant&&eased!==built?'Pregnancy · moderate loads, no max attempts, easy cardio. Your clinician’s advice comes first.'
      :bodyLog.postpartum&&eased!==built?'Postpartum · lighter loads, no running or impact until you’re cleared. Tell Forge when you are.'
      :partialNote?partialNote
      /* Only when something was actually taken down. easeRecommendation always
         returns a new object, so on a rest day — nothing to lighten — this
         still read "10% lighter today". */
      :eased!==built&&(eased.topSets.some((set,index)=>set.weight!==built.topSets[index]?.weight)||eased.cardio!==built.cardio)?`Easing back in · ${EASE_PERCENT}% lighter today`:undefined;
    if(!coachOverride)return bodyNote?{...eased,coachNote:bodyNote}:eased;
    const fitted=coachOverride.minutes&&!coachRest?shortenRecommendation(eased,coachOverride.minutes):eased;
    return{...fitted,coachNote:bodyNote||coachOverride.note||undefined};
  },[buildFor,splitDay,coachOverride,coachRest,bodyLog,pinnedPosition,setup?.units]);
  /* NAME FIRST, POSITION SECOND. The logger numbers the days from the local
     copy of the split; this list comes from the server's. They normally agree,
     but they are two lists, and one omitted rest day shifts every index after
     it — which would silently prescribe the wrong day's lifts. The name is the
     part both copies actually share. */
  const recommendationFor=useCallback((position:number,name?:string)=>{
    const exact=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();const byName=name?(days.find(item=>exact(item.name,name))||days.find(item=>splitDayKey(item.name)===splitDayKey(name))):undefined;
    const day=byName||days.find(item=>item.position===position);
    return day?buildFor(day):null;
  },[days,buildFor]);
  /* ONCE TODAY IS LOGGED, TODAY'S CARD IS FROZEN. Logging a set changes the
     history, which changed the fingerprint, which rebuilt the card from the
     new history — so Preston's 365 x 12 Smith squat (the card he was given)
     was replaced by the NEXT session's 395 x 10, and the coach told him he
     "beat 395 x 10 planned", a prescription he never saw. What was asked
     before the first set is what today is judged against. */
  const loggedToday=records.some(record=>record.date===date&&((record.topSets?.length||0)>0||(record.cardioSessions?.length||0)>0));
  useEffect(()=>{if(isDemoMode||!user){setStored(current=>current?.status==='completed'||(current&&loggedToday)||current?.inputFingerprint===inputFingerprint?current:generated);return}let active=true;setLoading(true);void loadDailyRecommendation(user.id,date).then(async existing=>{if(!active)return;if(forceRegenerate.current&&existing?.status!=='completed'){forceRegenerate.current=false;const saved=await saveDailyRecommendation(user.id,generated);if(active)setStored(saved);return}forceRegenerate.current=false;if(existing?.status==='completed'||(existing&&loggedToday)||(existing?.algorithmVersion===DAILY_RECOMMENDATION_VERSION&&existing?.inputFingerprint===inputFingerprint)){setStored(existing);return}const saved=await saveDailyRecommendation(user.id,generated);if(active)setStored(saved)}).then(()=>{if(active)setSyncError(null)}).catch(error=>{if(active){setStored(generated);setSyncError(error instanceof Error?error.message:'Could not save today’s recommendation.')}}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[user,date,inputFingerprint,generated,loggedToday]);
  const persist=useCallback((next:DailyRecommendation)=>{setStored(next);if(!isDemoMode&&user)void saveDailyRecommendation(user.id,next).then(setStored).catch(error=>setSyncError(error instanceof Error?error.message:'Could not save recommendation choices.'))},[user]);
  /* A stored row is only usable if it still has the day it belongs to. A row
     written by an older version — or one that came back half-parsed — has no
     splitDay, and every screen that reads recommendation.splitDay.name went
     blank behind "Forge hit a snag". Fall back to the freshly built one rather
     than handing the app a recommendation with a hole in it. */
  const recommendation=(stored?.splitDay?stored:null)||generated;
  const value=useMemo<Value>(()=>({recommendation,loading,syncError,recommendationFor,splitDays:days.map(day=>({position:day.position,name:day.name,type:String(day.type),muscles:day.muscles||[]})),anchorDate,anchorPosition:duePosition,toggleTopSet:id=>{if(!recommendation)return;persist({...recommendation,topSets:recommendation.topSets.map(set=>set.id===id?{...set,selected:!set.selected}:set)})},setCardioSelected:selected=>{if(!recommendation?.cardio)return;persist({...recommendation,cardio:{...recommendation.cardio,selected}})},markCompleted:()=>{if(recommendation)setStored({...recommendation,status:'completed'})},refresh:()=>{forceRegenerate.current=true;setStored(null);setRefreshKey(key=>key+1)}}),[recommendation,loading,syncError,persist,recommendationFor,days,anchorDate,duePosition]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useDailyRecommendation(){const value=useContext(Context);if(!value)throw new Error('Daily recommendation provider missing');return value}
