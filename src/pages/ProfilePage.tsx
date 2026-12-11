import { replayTour } from '../components/AppTour';
import { resetTips } from '../components/PageTip';
import { useEffect, useState } from 'react';
import { useAuth } from '../features/auth/AuthProvider';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { NotificationSettings } from '../components/NotificationSettings';
import { BillingSettings } from '../components/BillingSettings';
import { HelpFaq } from '../components/HelpFaq';
import { useBilling } from '../features/billing/BillingProvider';
import { useWrappedYear } from '../components/WrappedEntry';
import { CoachBodyLog } from '../components/CoachBodyLog';
import { CoachMemorySettings } from '../components/CoachMemorySettings';
import { useAthleteNotes } from '../features/training/useAthleteNotes';
import { useAdaptiveTraining } from '../features/training/AdaptiveTrainingProvider';
import { ConnectionsView } from '../components/ConnectionsView';
import { useGoals } from '../features/goals/GoalsProvider';
import { useWorkoutHistory } from '../features/training/WorkoutHistoryProvider';
import { runLines } from '../lib/stats';
import { useProfileSetup } from '../features/profile/ProfileSetupProvider';
import { useAppearance } from '../features/preferences/AppearanceProvider';
import { beginStravaConnection, disconnectStrava, finishStravaConnection, getActivityConnection, syncStravaActivities, type ActivityConnectionStatus } from '../features/training/activityConnectionService';
import { importStravaActivities } from '../features/training/stravaImportService';
import { beginGarminConnection, disconnectGarmin, finishGarminConnection, getGarminConnection, loadGarminHealth, syncGarmin, type GarminConnectionStatus } from '../features/training/garminConnectionService';

type View='profile'|'settings'|'coach'|'memory'|'connections'|'billing'|'faq';
const VIEWS=['profile','settings','coach','memory','connections','billing','faq'] as const;
const isView=(value:string|null):value is View=>(VIEWS as readonly string[]).includes(String(value));
export function ProfilePage(){
  const navigate=useNavigate();
  const {user,signOut}=useAuth();const {setup}=useProfileSetup();const {profile,recovery,health,syncWearableHealth}=useAdaptiveTraining();const {goals}=useGoals();const {records,addRecord,updateRecord}=useWorkoutHistory();const {setTheme,resolved:resolvedTheme}=useAppearance();/* THE VIEW LIVES IN THE URL. The app header names the sub-screen and draws
     its back arrow from `?view=`, so switching views here has to go through
     the address — a local state the header could not see left it saying
     "Profile" over the appearance settings. */
  const [params,setParams]=useSearchParams();const requested=params.get('view');const view:View=requested==='devices'?'connections':requested==='appearance'?'settings':isView(requested)?requested:'profile';const setView=(next:View)=>setParams(next==='profile'?{}:{view:next});const {notes,upsert}=useAthleteNotes();const {isPro}=useBilling();const wrappedYear=useWrappedYear();
  const [activity,setActivity]=useState<ActivityConnectionStatus|null>(null);const [connectionMessage,setConnectionMessage]=useState('');const [connectionBusy,setConnectionBusy]=useState(false);const latest=health[health.length-1];const name=setup?.displayName||'Athlete';const initials=name.split(' ').map(part=>part[0]).join('').slice(0,2).toUpperCase();const metric=setup?.units==='Metric';const distanceUnit=metric?'km':'mi';const distanceValue=(miles:number)=>Number((metric?miles*1.609344:miles).toFixed(1));/* LOGGED RUNS, NOT THE SETUP GUESS. This read the weekly mileage answered in
     setup, so a brand-new athlete saw "5 mi in the last 7 days" beside a
     longest run of 0. */
  const weekAgo=(()=>{const day=new Date();day.setDate(day.getDate()-6);return `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`})();
  const weeklyDistance=distanceValue(Math.round(runLines(records).filter(line=>line.date>=weekAgo).reduce((sum,line)=>sum+line.miles,0)*10)/10);const longestDistance=distanceValue(profile.longestRunMiles);const runsShown=setup?.primaryFocus!=='Strength'||Number(longestDistance)>0;
  const loadConnection=async()=>{/* A status check that cannot reach the server is not news: it printed "Failed to send a request to the Edge Function" under Sign out. Connections already reads as not connected, and acting on it reports a real error. */try{setActivity(await getActivityConnection())}catch{setActivity(null)}};
  /* GARMIN, DIRECT. Data arrives by push, so after connecting or syncing the
     screen reads what has landed and hands the health days to the recovery
     engine; activities merge into the log through the same import Strava uses. */
  const [garmin,setGarmin]=useState<GarminConnectionStatus|null>(null);const [garminMessage,setGarminMessage]=useState('');const [garminBusy,setGarminBusy]=useState(false);
  const loadGarmin=async()=>{try{const status=await getGarminConnection();setGarmin(status);if(status.connected){const days=await loadGarminHealth();if(days.length)syncWearableHealth(days);await importStravaActivities(records,addRecord,updateRecord).catch(()=>null)}}catch{setGarmin(null)}};
  const garminAction=async(action:'connect'|'sync'|'disconnect')=>{setGarminBusy(true);setGarminMessage('');try{if(action==='connect')await beginGarminConnection();if(action==='sync'){const result=await syncGarmin();setGarminMessage(result.requested!==false?'Garmin is sending your last week. New activities appear within a few minutes.':result.refused==='permission'?'You’re up to date. Garmin sends new workouts, sleep and HRV to Forge each time your watch syncs with the Garmin Connect app.':result.refused==='rate-limit'?'Garmin is handling a lot of requests right now. Try again in a minute.':'Garmin didn’t accept the request. Try again in a few minutes.')}if(action==='disconnect'){await disconnectGarmin();setGarminMessage('Garmin disconnected. Data already imported stays in your account.')}await loadGarmin()}catch(reason){setGarminMessage(reason instanceof Error?reason.message:'The Garmin connection could not be updated.')}finally{setGarminBusy(false)}};
  useEffect(()=>{void loadGarmin();const params=new URLSearchParams(window.location.search);const code=params.get('code');const state=params.get('state');if(params.get('garmin')==='callback'&&code&&state){setView('connections');setGarminBusy(true);void finishGarminConnection(code,state).then(()=>{window.history.replaceState({},'',`${window.location.pathname}#/profile`);setGarminMessage('Garmin connected. Your history is on its way — sleep, HRV and activities appear over the next few minutes.');return loadGarmin()}).catch(reason=>setGarminMessage(reason instanceof Error?reason.message:'Garmin could not connect.')).finally(()=>setGarminBusy(false))}},[]);
  useEffect(()=>{void loadConnection();const params=new URLSearchParams(window.location.search);const code=params.get('code');const state=params.get('state');if(params.get('strava')==='callback'&&code&&state){setView('connections');setConnectionBusy(true);void finishStravaConnection(code,state).then(async()=>{window.history.replaceState({},'',`${window.location.pathname}#/profile`);await syncStravaActivities().catch(()=>null);const merged=await importStravaActivities(records,addRecord,updateRecord).catch(()=>({imported:0}));setConnectionMessage(`Strava connected${merged.imported?` — ${merged.imported} activities added to your training log`:''}. New activities import automatically.`);return loadConnection()}).catch(reason=>setConnectionMessage(reason instanceof Error?reason.message:'Strava could not connect.')).finally(()=>setConnectionBusy(false))}},[]);
  const connectionAction=async(action:'connect'|'sync'|'disconnect')=>{setConnectionBusy(true);setConnectionMessage('');try{if(action==='connect')await beginStravaConnection();if(action==='sync'){const result=await syncStravaActivities();const merged=await importStravaActivities(records,addRecord,updateRecord);setConnectionMessage(merged.imported?`${result.importedActivities||0} activities synced — ${merged.imported} added to your training log.`:`${result.importedActivities||0} activities synced. Your log already has all of them.`)}if(action==='disconnect'){await disconnectStrava();setConnectionMessage('Strava disconnected. Previously imported activity summaries remain in your account.')}await loadConnection()}catch(reason){setConnectionMessage(reason instanceof Error?reason.message:'The connection could not be updated.')}finally{setConnectionBusy(false)}};
  return <div className="stack-xl simple-profile">
    {view==='profile'&&<section className="simple-profile-head"><div className="avatar xlarge">{initials}</div><div><h2>{name}</h2><p>{/* Each half stays whole so the line never breaks straight after the separator. "Rolling cycle" was the scheduler's word, not the athlete's. */}<span className="nowrap">{/* A coached athlete said what kind of training; that is truer than a focus she never picked. */setup?.trainingMode==='coach'&&setup?.guidedStyle?setup.guidedStyle:setup?.primaryFocus||'Hybrid'} ·</span> <span className="nowrap">{setup?.trainingDays||4} days a week</span></p></div>{recovery.confidence!=='Low'&&<div className="profile-ready"><strong>{recovery.readiness}</strong><span>readiness</span></div>}<Link className="button secondary" to="/onboarding" state={{from:'/profile'}}>Edit profile</Link></section>}
    {/* SETTINGS IS THE GEAR'S SCREEN: everything about the app rather than
        the athlete. The tab strip that used to sit under the profile head
        overflowed a phone and hid the billing tab off its right edge; a list
        cannot hide anything. */}
    {/* SETTINGS, IN THREE SHORT GROUPS. Display is one switch, right here —
        light or dark is the only appearance choice there is, so it does not
        need a page of its own. Then what Forge connects to and how it coaches,
        then the account. Sign out stands alone at the bottom, where every
        phone puts it. */}
    {view==='settings'&&<div className="settings-groups">
      <section aria-labelledby="settings-display"><h3 id="settings-display">Display</h3>
        <div className="simple-settings-list">
          <button type="button" className="settings-row" onClick={()=>{replayTour();resetTips();navigate('/');}}><div><strong>Replay the tour</strong><span>The walkthrough of Today and the tip on each page</span></div><b>›</b></button>
          <div className="settings-row"><div><strong>Appearance</strong><span>Light or dark</span></div>
            <div className="settings-switch" role="radiogroup" aria-label="Appearance">
              {(['light','dark'] as const).map(tone=><button type="button" role="radio" key={tone} aria-checked={resolvedTheme===tone} className={resolvedTheme===tone?'active':''} onClick={()=>setTheme(tone)}>{tone==='light'?'Light':'Dark'}</button>)}
            </div>
          </div>
        </div>
      </section>
      <section aria-labelledby="settings-training"><h3 id="settings-training">Training</h3>
        <div className="simple-settings-list">
          <button type="button" onClick={()=>setView('coach')}><div><strong>Coach &amp; notifications</strong><span>Check-ins, reminders, limitations</span></div><b>›</b></button>
          <button type="button" onClick={()=>setView('memory')}><div><strong>What the coach knows about me</strong><span>See, edit or wipe what it remembers</span></div><b>›</b></button>
          <button type="button" onClick={()=>setView('connections')}><div><strong>Connections</strong><span>{activity?.connected||garmin?.connected?`${[garmin?.connected&&'Garmin',activity?.connected&&'Strava'].filter(Boolean).join(' & ')} connected · recovery and devices`:'Strava, smartwatches and health apps'}</span></div><b>›</b></button>
        </div>
      </section>
      <section aria-labelledby="settings-account"><h3 id="settings-account">Account</h3>
        <div className="simple-settings-list">
          <button type="button" onClick={()=>setView('billing')}><div><strong>Plan &amp; billing</strong><span>{isPro?'Forge Pro':'Forge Free'}</span></div><b>›</b></button>
          <button type="button" onClick={()=>setView('faq')}><div><strong>Help &amp; FAQ</strong><span>How Forge plans and measures</span></div><b>›</b></button>
          {/* The legal pages were reachable only from the sign-in screen, which
              a signed-in athlete never sees again. */}
          <button type="button" onClick={()=>{window.location.hash='/legal/privacy'}}><div><strong>Privacy &amp; legal</strong><span>Privacy, health data and terms</span></div><b>›</b></button>
        </div>
      </section>
      {/* A way out. There was no sign-out anywhere — the only exit was deleting
          the account — so a shared phone or a wrong Google account was stuck. */}
      <section aria-label="Sign out">
        <div className="simple-settings-list">
          <button type="button" className="settings-sign-out" onClick={()=>{if(window.confirm('Sign out of Forge on this device? Everything that has reached your account stays there.'))void signOut().catch(reason=>setConnectionMessage(reason instanceof Error?reason.message:'Could not sign out.'))}}><div><strong>Sign out</strong><span>{user?.email||'Signed in'}</span></div></button>
        </div>
        {connectionMessage&&<p className="connection-message">{connectionMessage}</p>}
      </section>
    </div>}
    {view==='billing'&&<BillingSettings/>}
    {view==='memory'&&<CoachMemorySettings/>}
    {view==='coach'&&<div className="stack-l coach-settings"><NotificationSettings/><CoachBodyLog notes={notes} upsert={upsert}/></div>}
    {view==='profile'&&<>{/* Running numbers only for someone who runs: a lifter's profile was half zeros. */}<section className={runsShown?'simple-profile-stats':'simple-profile-stats two'}><div><span>Workouts</span><strong>{records.length}</strong></div>{runsShown&&<div><span>Run · last 7 days</span><strong>{weeklyDistance} {distanceUnit}</strong></div>}{runsShown&&<div><span>Longest run</span><strong>{longestDistance} {distanceUnit}</strong></div>}<div><span>Active goals</span><strong>{goals.length}</strong></div></section><section className="simple-settings-list">{wrappedYear&&<Link to="/wrapped"><div><strong>Forge Wrapped {wrappedYear}</strong><span>{isPro?'Your year of training':'Forge Pro · your year of training'}</span></div><b>›</b></Link>}<Link to="/split"><div><strong>Split</strong><span>Training and rest-day structure</span></div><b>›</b></Link><Link to="/split?guide=1"><div><strong>Split guide</strong><span>Build your split step by step</span></div><b>›</b></Link><Link to="/exercises"><div><strong>Exercise library</strong><span>Browse every movement Forge knows</span></div><b>›</b></Link><Link to="/partners"><div><strong>Training partners</strong><span>Up to five people and what they trained</span></div><b>›</b></Link><button type="button" onClick={()=>setView('settings')}><div><strong>Settings</strong><span>Appearance, coach, connections, billing</span></div><b>›</b></button></section></>}
    {view==='connections'&&<div className="connection-stack"><section className="simple-recovery"><div><span className="eyebrow">Smartwatch recovery</span><h3>{recovery.confidence==='Low'?'No watch data yet':recovery.hardTrainingAllowed?'Recovery supports the plan':'Recovery safeguard active'}</h3><p>{recovery.confidence==='Low'?'Connect a watch below and Forge adjusts each day’s training from your sleep, HRV and resting heart rate. Until then it leaves recovery out rather than guess.':recovery.reasons.join(' · ')}</p></div><strong>{recovery.confidence==='Low'?'—':recovery.readiness}</strong></section>{/* Watch numbers only when a watch sent them: readiness can come from the morning check-in alone, and "0 hr · — ms · Unavailable" is not a reading. */}{latest.provider!=='Unavailable'&&<section className="simple-profile-stats"><div><span>Sleep</span><strong>{latest.sleepMinutes?`${Math.round(latest.sleepMinutes/6)/10} hr`:'—'}</strong></div><div><span>HRV</span><strong>{latest.hrvRmssd?`${latest.hrvRmssd} ms`:'—'}</strong></div><div><span>Resting HR</span><strong>{latest.restingHr?`${latest.restingHr} bpm`:'—'}</strong></div><div><span>Source</span><strong>{latest.provider}</strong></div></section>}<ConnectionsView garmin={garmin} garminBusy={garminBusy} garminMessage={garminMessage} onGarmin={action=>void garminAction(action)} strava={activity} stravaBusy={connectionBusy} stravaMessage={connectionMessage} onStrava={action=>void connectionAction(action)} /></div>}
    {view==='faq'&&<HelpFaq/>}
  </div>;
}
