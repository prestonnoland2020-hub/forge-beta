import { supabase } from '../../lib/supabase';
import { pullEfforts } from '../../lib/setEffort';
import { calculateEstimatedOneRepMax } from '../../lib/strength';
import { resolveTopSetMuscle } from '../../lib/liftMuscles';
import type { CardioLogDraft } from '../../lib/cardioSession';
import { splitBodyweight } from '../../lib/guided/bodyweightSets';
import type { WorkoutRecord } from './WorkoutHistoryProvider';

type DayRow={id:string;workout_date:string;title:string;muscle_groups:string[];notes:string;body_weight:number|null;effort:string|null;recommendation_id:string|null;split_id:string|null;split_day_id:string|null;split_position:number|null;duration_minutes:number|null;top_sets:Array<{id:string;recommendation_top_set_id:string|null;muscle_group:string;lift_name:string;weight:number;reps:number;calculated_max:number|null;position:number;prescribed_reps:number|null;prescribed_weight:number|null}>;cardio_sessions:Array<{id:string;client_key:string|null;structure:string;activity:string;summary:string;prescription_snapshot:CardioLogDraft|null}>};

/* EVERY DAY, NOT THE FIRST THOUSAND. PostgREST answers an unbounded select
   with at most 1000 rows and says nothing about the ones it left behind, so an
   athlete with years of training silently lost their oldest days — and then
   the truncated list was written over the local copy, which is how a history
   shrinks without anyone touching it. Preston is at 1,409 days. Pages are
   pulled until one comes back short. */
const PAGE = 1000;
export async function loadWorkoutHistory():Promise<WorkoutRecord[]>{
  void pullEfforts();
  const columns='id,workout_date,title,muscle_groups,notes,body_weight,effort,recommendation_id,split_id,split_day_id,split_position,duration_minutes,top_sets(id,recommendation_top_set_id,muscle_group,lift_name,weight,reps,calculated_max,position,prescribed_reps,prescribed_weight),cardio_sessions(id,client_key,structure,activity,summary,prescription_snapshot)';
  const rows:DayRow[]=[];
  for(let from=0;;from+=PAGE){
    const {data,error}=await supabase.from('workout_days').select(columns).order('workout_date',{ascending:false}).range(from,from+PAGE-1);
    if(error)throw error;
    const page=(data||[]) as DayRow[];
    rows.push(...page);
    if(page.length<PAGE)break;
  }
  return rows.map(day=>{const seen=new Set<string>();const topSets=[...(day.top_sets||[])].sort((a,b)=>a.position-b.position).filter(set=>{const key=`${set.muscle_group.trim().toLowerCase()}|${set.lift_name.trim().toLowerCase()}|${Number(set.weight)}|${Number(set.reps)}`;if(seen.has(key))return false;seen.add(key);return true}).map(set=>({id:set.id,recommendationTopSetId:set.recommendation_top_set_id||undefined,muscle:resolveTopSetMuscle(set.muscle_group,set.lift_name,day.muscle_groups||[]),lift:set.lift_name,weight:Number(set.weight),reps:Number(set.reps),
    /* THE FORMULA OF THE DAY, APPLIED TO EVERY SET. Stored calculated maxes
       were written by whatever formula was current when the set was saved, so
       a history spanning a formula change plots two curves at once and the
       athlete's "best" comes from whichever era estimated highest. The
       estimate is deterministic and cheap: it is recomputed on read, and the
       stored column is left alone rather than backfilled destructively. */
    calculatedMax:calculateEstimatedOneRepMax(Number(set.weight),Number(set.reps))??undefined,completed:true,prescribedReps:set.prescribed_reps===null?undefined:Number(set.prescribed_reps),prescribedWeight:set.prescribed_weight===null?undefined:Number(set.prescribed_weight)}));const cardioSessions=(day.cardio_sessions||[]).map(session=>session.prescription_snapshot?{...session.prescription_snapshot,id:session.client_key||session.id,structure:session.structure as CardioLogDraft['structure'],activity:session.activity,summary:session.summary}:{id:session.client_key||session.id,structure:session.structure as CardioLogDraft['structure'],activity:session.activity,summary:session.summary,prescription:{}});const split=splitBodyweight(topSets);const first=split.strength[0];return{id:day.id,date:day.workout_date,title:day.title,muscles:day.muscle_groups||[],topSets:split.strength.length?split.strength:undefined,bodyweightSets:split.bodyweight.length?split.bodyweight:undefined,lift:first?.lift,weight:first?.weight,reps:first?.reps,calculatedMax:first?.calculatedMax,hasCardio:cardioSessions.length>0,cardioSessions:cardioSessions.length?cardioSessions:undefined,effort:day.effort||undefined,notes:day.notes||undefined,bodyWeight:day.body_weight===null?undefined:Number(day.body_weight),recommendationId:day.recommendation_id||undefined,splitId:day.split_id||undefined,splitDayId:day.split_day_id||undefined,splitPosition:day.split_position===null?undefined:Number(day.split_position),durationMinutes:day.duration_minutes===null||day.duration_minutes===undefined?undefined:Number(day.duration_minutes)}});
}

export async function saveWorkoutDay(record:WorkoutRecord,removedCardioIds:string[]=[]):Promise<string>{
  const payload={date:record.date,title:record.title,muscles:record.muscles,notes:record.notes||'',bodyWeight:record.bodyWeight??'',effort:record.effort||'',source:'app',sourceRecordId:record.id,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,recommendationId:record.recommendationId||'',selectedRecommendationTopSetIds:record.selectedRecommendationTopSetIds||[],splitId:record.splitId||'',splitDayId:record.splitDayId||'',splitPosition:record.splitPosition??'',durationMinutes:record.durationMinutes??'',topSets:[...(record.topSets||[]).filter(set=>set.completed!==false&&set.lift&&set.weight>0&&set.reps>0).map(set=>({...set,prescribedReps:set.prescribedReps??'',prescribedWeight:set.prescribedWeight??''})),...(record.bodyweightSets||[]).filter(set=>set.lift&&set.reps>0).map(set=>({muscle:set.muscle,lift:set.lift,weight:0,reps:set.reps,completed:true,prescribedReps:'',prescribedWeight:''}))],cardioSessions:record.cardioSessions||[],removedCardioIds};
  const {data,error}=await supabase.rpc('save_my_training_day',{day_payload:payload});
  if(error)throw error;
  return String(data);
}

/* The server's id for a date — for days the client still knows by the id it
   minted before the first save came back. */
export async function findWorkoutDayId(date:string):Promise<string>{
  const {data,error}=await supabase.from('workout_days').select('id').eq('workout_date',date).maybeSingle();
  if(error)throw error;
  if(!data?.id)throw new Error('This day has not reached the server yet — check the sync message and try again.');
  return String(data.id);
}

export async function deleteWorkoutDay(id:string):Promise<void>{
  const {error}=await supabase.rpc('delete_my_training_day',{target_day_id:id});
  if(error)throw error;
}
