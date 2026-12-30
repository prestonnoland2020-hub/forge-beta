import { EdgeGlow, Odometer } from './MotionBits';
import { reducedMotion } from '../lib/fx';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useToday } from '../lib/dayClock';
import { MileageStartupCheck } from './MileageGate';
import { EffortCheck } from './EffortCheck';
import { CoachCheckIn } from './CoachCheckIn';
import { GarminConnectPrompt } from './GarminConnectPrompt';
import { ForgeNoticed } from './ForgeNoticed';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { flushSync } from 'react-dom';
import { syncKeyboardState } from '../features/shell/nativeChrome';
import { useAdaptiveTraining } from '../features/training/AdaptiveTrainingProvider';
import { useProfileSetup } from '../features/profile/ProfileSetupProvider';
import { useAuth } from '../features/auth/AuthProvider';
import { ForgeMark } from './ForgeStrikeMark';
import { useGoalPredictionLog } from '../features/goals/goalPredictionLog';
import { useWorkoutHistory } from '../features/training/WorkoutHistoryProvider';
import { isDemoMode } from '../lib/env';
import { useSyncStatus } from '../features/sync/SyncStatusProvider';
import { localDayIso } from '../lib/time';
import { useAthleteNotes } from '../features/training/useAthleteNotes';
import { needsFollowUp } from '../features/training/athleteNotesService';
import { loadNotificationPrefs, maybeNotifyFollowUp, maybeNotifyPartnerTrained, saveNotificationPrefs } from '../lib/notifications';
import { loadPartners } from '../features/friends/partnerService';
import { registerServiceWorker, syncPushSubscription } from '../lib/push';
import { openNotificationTaps, promptAndRegisterOnLaunch } from '../lib/nativePush';
import { onWrappedReminderTap } from '../lib/wrappedReminder';
import { getActivityConnection, syncStravaActivities } from '../features/training/activityConnectionService';
import { importStravaActivities } from '../features/training/stravaImportService';
import { getGarminConnection, syncGarmin } from '../features/training/garminConnectionService';
import { tap, tick } from '../lib/haptics';
import { Icon } from './Icon';
import { UpgradeSheet } from './UpgradeSheet';
import { PageTip } from './PageTip';

/* One flat nav. The old "Manage" drawer hid Goals behind two taps and held a
   standalone exercise library that duplicated what the Log screen already does;
   exercises are only ever added while logging, so the library moved to Profile. */
/* Preston's nav: the AI coach lives in the floating bubble alone (a tab AND a
   bubble was the same door twice), Progress lives behind the chart bubble
   beside the log button up top, and Goals + Activities stand on their own. */
const primaryNav = [
  ['/', 'Today', 'home'],
  ['/workout', 'Log', 'plus'],
  ['/plan', 'Plan', 'calendar'],
  ['/goals', 'Goals', 'target'],
  ['/history', 'Activities', 'history'],
] as const;

type NavGlyphName = typeof primaryNav[number][2] | 'library' | 'you' | 'chart' | 'coach' | 'gear' | 'partners';
function NavGlyph({ name }: { name: NavGlyphName }) {
  const paths: Record<NavGlyphName, ReactNode> = {
    home: <><path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V21h13V9.5M9 21v-7h6v7"/></>,
    plus: <><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></>,
    history: <><path d="M4 6v5h5"/><path d="M5.5 17a8 8 0 1 0-.8-9"/><path d="M12 7v5l3 2"/></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></>,
    chart: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></>,
    target: <><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m15 9 6-6M17 3h4v4"/></>,
    library: <><path d="M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4Z"/><path d="M7 16h12M9 8h6M9 11h6"/></>,
    coach: <><path d="M12 3a7 7 0 0 1 7 7c0 2.4-1.2 4.1-2.6 5.4-.6.6-.9 1.3-.9 2.1V19a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-1.5c0-.8-.3-1.5-.9-2.1C5.2 14.1 5 12.4 5 10a7 7 0 0 1 7-7Z"/><path d="M9.5 10.5 11 12l3.5-3.5"/></>,
    partners: <><circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.8-3 3.1-4.6 6-4.6s5.2 1.6 6 4.6"/><path d="M15.5 5.6a3.1 3.1 0 0 1 0 5.8M17.6 14.9c1.8.5 3 1.9 3.4 4.1"/></>,
    you: <><circle cx="12" cy="8.2" r="3.6"/><path d="M4.8 20.2c1.1-3.4 3.9-5.2 7.2-5.2s6.1 1.8 7.2 5.2"/></>,
    gear: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.09a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.09a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1Z"/></>,
  };
  return <span className="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg></span>;
}

/* THE TAB BAR. Five destinations, each owning the screens that are steps into
   it, so the tab you came from stays lit while you are inside it. */
const tabs = [
  /* Four tabs. Plan was a fifth whose top row repeated Today; it now opens
     from "See your week" on Today, and Today stays lit while it is open. */
  { to: '/', label: 'Today', icon: 'home', owns: (path: string) => path === '/' || path === '/insights' || path === '/plan' },
  { to: '/goals', label: 'Goals', icon: 'target', owns: (path: string) => path === '/goals' },
  /* Partners are a destination of their own: who trained, and what they did. */
  { to: '/partners', label: 'Partners', icon: 'partners', owns: (path: string) => path.startsWith('/partners') },
  { to: '/history', label: 'Activities', icon: 'history', owns: (path: string) => path === '/history' },
  { to: '/profile', label: 'Profile', icon: 'you', owns: (path: string) => path === '/profile' || path === '/split' || path === '/exercises' },
] as const;

/* How deep a screen sits under its tab, which is what decides the direction a
   screen moves: deeper slides in from the right, shallower slides back from
   the left, and a move between tabs cross-fades — the way every iOS app does
   it, so the motion says where you went. */
function screenDepth(path: string, search: string) {
  if (tabs.some(tab => tab.to === path)) return path === '/profile' && new URLSearchParams(search).get('view') ? (new URLSearchParams(search).get('view') === 'settings' ? 1 : 2) : 0;
  if (/^\/partners\/.+/.test(path)) return 2;
  return 1;
}

export function AppShell({ coach }: { coach?: ReactNode }) {
  /* Deploy freshness for installed PWAs. iOS pins a Home-Screen app to the
     shell it installed with, and GitHub Pages caches index.html — so a fix
     can be live on the site while the icon on the phone still runs last
     night's engine. version.json is fetched uncached on open and whenever the
     app returns to the foreground; a mismatch surfaces one tap to reload. */
  /* Each goal's prediction is written down, and scored after its date. */
  useGoalPredictionLog();
  const [updateReady,setUpdateReady]=useState<string|false>(false);
  useEffect(()=>{
    let last=0;
    const check=async()=>{
      if(Date.now()-last<60000)return;last=Date.now();
      try{
        const response=await fetch(`version.json?t=${Date.now()}`,{cache:'no-store'});
        if(!response.ok)return;
        const data=await response.json() as {build?:string};
        if(data.build&&data.build!==__FORGE_BUILD__)setUpdateReady(data.build);
      }catch{/* offline — try again later */}
    };
    void check();
    const onVisible=()=>{if(document.visibilityState==='visible')void check()};
    document.addEventListener('visibilitychange',onVisible);
    /* An app left open on a screen all day never returns to the foreground,
       so it also looks every five minutes while it is on screen. */
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void check()},5*60000);
    return()=>{document.removeEventListener('visibilitychange',onVisible);window.clearInterval(timer)};
  },[]);

  const location = useLocation();
  const navigate = useNavigate();
  /* TAB SWITCHES CROSSFADE. The browser holds a picture of the current
     screen, React draws the next one synchronously inside the transition,
     and the two blend; header, tab bar and coach button are their own
     layers and hold still (forge-logbook.css). Without view transitions, or
     with reduced motion, it is a plain navigation and the CSS fade runs. */
  const goTab = useCallback((to: string, options?: { replace?: boolean }) => {
    const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
    /* No view transition: in the iPhone WebView it snapped instead of
       crossfading. Every screen change uses the one CSS motion (motion.css). */
    void doc; navigate(to, options);
  }, [navigate]);
  /* SHARED ELEMENT TRANSITIONS. A link marked data-vt goes through the same
     view transition as a tab, so an element named on both screens (the day's
     title on Today and on the workout, design-terms.css) moves across
     instead of fading out and back in. */
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.('a[data-vt]') as HTMLAnchorElement | null;
      if (!link) return;
      const url = new URL(link.href, window.location.href);
      const hash = url.hash.startsWith('#/') ? url.hash.slice(1) : '';
      event.preventDefault();
      goTab(hash || `${url.pathname}${url.search}`);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [goTab]);
  /* A TAB ANSWERS THE FIRST TAP. On iOS a tap that lands while the page is
     still coasting from a scroll only stops the scroll — the click never
     comes, so the bar felt stuck until it was tapped again. Touch events do
     arrive, so a short, still touch on a tab switches on touchend. */
  const tabTouch = useRef<{ x: number; y: number } | null>(null);
  /* SLIDE ACROSS THE BAR. A finger that moves sideways along the tab bar
     changes page as it crosses each tab, with a detent tick for every one,
     the way a picker wheel feels. The first change is a normal navigation and
     the rest replace it, so Back returns to where the slide began rather than
     stepping through every tab the finger passed. */
  const scrub = useRef<{ x: number; y: number; index: number; active: boolean; moved: boolean } | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  /* And a field that vanished while focused (a sheet closing, a screen
     changing) never sends its blur, which left the bar hidden as if the
     keyboard were up. Every screen change re-reads the real state. */
  useEffect(() => { syncKeyboardState(); }, [location.pathname, location.search]);
  /* A tap on the Jan 1 "Wrapped is here" notification (iPhone app) opens it. */
  useEffect(() => onWrappedReminderTap(route => navigate(route)), [navigate]);
  /* A NEW BUILD TAKES OVER BY ITSELF, at a moment nobody loses anything to.
     The pill asked for a tap most people never made, so a deploy reached them
     only whenever they happened to reload. Now the app reloads on its own —
     on moving between screens or coming back to the app — unless it is the
     workout logger, a field has focus, or a sheet is open; then the pill is
     the fallback. The reload adds ?v=<build> so GitHub Pages' ten-minute
     cache of index.html cannot hand back the old shell, and each build is
     tried once, so a deploy still propagating cannot loop the page. */
  useEffect(()=>{
    if(!updateReady)return;
    const tryReload=()=>{
      const busy=location.pathname==='/workout'
        ||document.activeElement instanceof HTMLInputElement||document.activeElement instanceof HTMLTextAreaElement||document.activeElement instanceof HTMLSelectElement
        ||Boolean(document.querySelector('[role="dialog"], .coach-bubble-panel.open'));
      if(busy)return;
      try{if(sessionStorage.getItem('forge-auto-update')===updateReady)return;sessionStorage.setItem('forge-auto-update',updateReady)}catch{return}
      const url=new URL(window.location.href);
      url.searchParams.set('v',updateReady);
      window.location.replace(url.href);
    };
    tryReload();
    const onVisible=()=>{if(document.visibilityState==='visible')tryReload()};
    document.addEventListener('visibilitychange',onVisible);
    return()=>document.removeEventListener('visibilitychange',onVisible);
  },[updateReady,location.pathname,location.search]);
  const screenKey = `${location.pathname}?${new URLSearchParams(location.search).get('view') || ''}`;
  const today = useToday();
  const lastScreen = useRef({ key: screenKey, depth: screenDepth(location.pathname, location.search) });
  /* Decided while rendering, not in an effect: the new screen's first frame
     has to carry the right direction, or it starts sliding the wrong way and
     corrects itself a frame later. */
  const motion = useRef<'push' | 'pop' | 'fade' | 'none'>('none');
  /* Set by goTab while the browser is crossfading: that screen change needs no
     CSS motion of its own. */
  const crossfading = useRef(false);
  if (lastScreen.current.key !== screenKey) {
    const depth = screenDepth(location.pathname, location.search);
    /* A tab switch is a native crossfade where the browser has view
       transitions (goTab): the old screen stays up until the new one has
       drawn, then they blend. The CSS fade started the new screen from empty,
       which read as a blink. */
    motion.current = crossfading.current ? 'none' : depth > lastScreen.current.depth ? 'push' : depth < lastScreen.current.depth ? 'pop' : 'fade';
    crossfading.current = false;
    lastScreen.current = { key: screenKey, depth };
  }
  /* A new screen starts at its top. Without this, switching tabs kept the
     last page's scroll and opened Goals halfway down an empty page. */
  const firstScreen = useRef(true);
  /* Before paint, so the new screen is drawn at the top rather than drawn mid-page and then jumped. */
  useLayoutEffect(() => { if (firstScreen.current) { firstScreen.current = false; return; } document.querySelector('.app-main')?.scrollTo(0, 0); window.scrollTo(0, 0); }, [screenKey]);
  /* A partner opened from Today is still inside Today, so Today stays lit. */
  const activeTab = tabs.findIndex(tab => tab.owns(location.pathname));
  /* A workout in progress and the full coach are tasks, not places: the tab
     bar steps aside for them the way a native app's does. */
  /* The tab bar stays on every screen, a workout and the coach included, so
     the athlete is never left without a way to the other tabs. It still steps
     aside for the keyboard and for an open sheet (app-chrome.css). */
  const hideTabs = false;
  const { recovery } = useAdaptiveTraining();
  const { setup } = useProfileSetup();
  const { failures: syncFailures, retryAll } = useSyncStatus();
  const { user } = useAuth();
  const { loading: historyLoading, syncing, syncError, retrySync, records: stravaRecords, addRecord: stravaAddRecord, updateRecord: stravaUpdateRecord } = useWorkoutHistory();
  /* THE FLOOR GLOW FOLLOWS THE WEEK. Days trained since Monday over the days
     the athlete trains: faint on the first session, fullest when the week is
     done. forge-logbook.css reads it as --week-glow. */
  const weekGlow = useMemo(() => {
    const now = new Date(`${today}T12:00:00`);
    const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const from = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
    const days = new Set(stravaRecords.filter(record => record.date >= from && record.date <= today && (record.topSets?.length || record.hasCardio)).map(record => record.date));
    return Math.min(1, days.size / Math.max(1, setup?.trainingDays || 4));
  }, [stravaRecords, today, setup?.trainingDays]);
  /* STRAVA SYNC RUNS WHEN THE ATHLETE LOOKS. A six-hour throttle meant a run
     recorded on the watch could sit unseen for most of a day: post it, open
     Forge, and it is not there — which reads as a broken integration, not a
     schedule. The athlete opening the app IS the signal that they want to see
     it, so the sync runs on open and again whenever they come back to the tab.
     A two-minute floor is all the throttling needed: it stops a burst of
     navigation from hammering Strava's rate limit while keeping "post a run,
     open Forge, it's there" true.

     It waits for history to load — importing against an empty record set
     would defeat the dedupe and double-log everything. */
  const SYNC_FLOOR_MS = 2 * 60 * 1000;
  const syncStravaNow = useCallback(async () => {
    if (isDemoMode || historyLoading) return;
    const throttleKey = 'forge-strava-auto-sync';
    if (Date.now() - Number(localStorage.getItem(throttleKey) || 0) < SYNC_FLOOR_MS) return;
    try {
      /* Garmin needs no pull — its activities arrive by push — but they only
         reach the log through this import, so a Garmin-only athlete runs it
         too. */
      const [strava, garmin] = await Promise.all([getActivityConnection().catch(() => null), getGarminConnection().catch(() => null)]);
      if (!strava?.connected && !garmin?.connected) return;
      localStorage.setItem(throttleKey, String(Date.now()));
      if (strava?.connected) await syncStravaActivities().catch(() => undefined);
      /* Garmin's history arrives a few years per run (Garmin's rate limit);
         each launch carries it on until it is all requested. */
      if (garmin?.connected && !garmin.historyComplete && !garmin.historyBlocked) await syncGarmin().catch(() => undefined);
      await importStravaActivities(stravaRecords, stravaAddRecord, stravaUpdateRecord);
    } catch { /* silent — manual sync remains in Profile → Connections */ }
  }, [historyLoading, stravaRecords, stravaAddRecord, stravaUpdateRecord]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void syncStravaNow(); }, [historyLoading]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    /* Coming back from Strava is the most likely moment a new activity
       exists, and on a phone that is a visibility change, not a page load. */
    const onReturn = () => { if (document.visibilityState === 'visible') void syncStravaNow(); };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    return () => { document.removeEventListener('visibilitychange', onReturn); window.removeEventListener('focus', onReturn); };
  }, [syncStravaNow]);
  const { notes } = useAthleteNotes();
  const [coachOpen, setCoachOpen] = useState(false);
  const [coachExpanded, setCoachExpanded] = useState(false);
  const initials = (setup?.displayName || 'Forge Athlete').split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase();
  /* ONE HEADER FOR THE WHOLE APP. Five places are destinations — the tabs —
     and the header names them. Everything else is a step INTO one of those,
     and a step in gets a back arrow to the place it belongs to, so nothing
     under Profile has to draw its own breadcrumb and no screen is a dead end.
     Sub-screens inside Profile are named by the header too, which is what
     lets the page below stop repeating its own name in 26px type. */
  /* WHERE A STEP IN STARTED. Partners belong to Profile, but Today links
     straight to them; a screen reached from Today carries { origin: '/' }, so
     back returns to Today instead of stranding the athlete in Profile, and
     the Today tab stays lit while they are in there. The list passes it on to
     a partner it opens, with { viaList } so back from that partner returns
     to the list first. */
  const navState = (location.state || {}) as { origin?: string; viaList?: boolean };
  const chrome = ((): { title: string; back?: string; backState?: { origin?: string } } => {
    const params = new URLSearchParams(location.search);
    /* A partner's own screen is a step in from the list, or from Today. */
    if (/^\/partners\/.+/.test(location.pathname)) {
      if (navState.origin && !navState.viaList) return { title: 'Partner', back: navState.origin };
      return { title: 'Partner', back: '/partners', backState: navState.origin ? { origin: navState.origin } : undefined };
    }
    switch (location.pathname) {
      case '/': return { title: 'Today' };
      case '/plan': return { title: 'Your week', back: '/' };
      case '/goals': return { title: 'Goals' };
      case '/history': return { title: 'Activities' };
      case '/workout': return { title: params.get('edit') ? 'Edit day' : params.get('date') ? 'Add a day' : 'Log workout', back: '/' };
      case '/insights': return { title: 'Progress', back: '/' };
      case '/coach': return { title: 'Ask Forge', back: '/' };
      case '/split': return { title: 'Your split', back: '/profile' };
      case '/exercises': return { title: 'Exercise library', back: '/profile' };
      case '/partners': return { title: 'Partners' };
      case '/profile': {
        const view = params.get('view');
        const names: Record<string, string> = { settings: 'Settings', billing: 'Plan & billing', coach: 'Coach & notifications', memory: 'What the coach knows', connections: 'Connections', devices: 'Connections', faq: 'FAQ' };
        /* An old link to the appearance page lands on Settings, where the
           light/dark switch lives now; the header says so. */
        if (view === 'appearance') return { title: 'Settings', back: '/profile' };
        if (view && names[view]) return { title: names[view], back: view === 'settings' ? '/profile' : '/profile?view=settings' };
        return { title: 'Profile' };
      }
      default: return { title: 'Forge' };
    }
  })();
  const hasRecoveryData = recovery.confidence !== 'Low';

  /* Body-log check-ins, best effort, once a day when the app opens.

     THE MORNING BRIEF IS THE SERVER'S. A page-side "Today's training" used to
     fire here too, from whatever `recommendation` was on the first render —
     before the cycle and the day's records had loaded — so it said "Rest" at
     7:40 while the Today card, a second later, said Long Run; and once sent,
     the day's tag was spent, so the correction never went out. forge-push
     sends the morning line from stored data at 6am; nothing here competes. */
  useEffect(() => {
    const prefs = loadNotificationPrefs();
    if (prefs.injuryFollowUp) notes.filter(needsFollowUp).forEach(note => maybeNotifyFollowUp(note.area || note.kind));
  }, [notes]);

  /* iOS retires push subscriptions after a quiet spell and says nothing, so
     the worker is registered and the subscription re-confirmed on every
     launch. Re-subscribing an endpoint that is still good costs nothing; it is
     the only way to notice one that is not. */
  useEffect(() => {
    if (isDemoMode || !user) return;
    void registerServiceWorker().then(() => syncPushSubscription());
  }, [user]);
  /* In the iPhone app a tapped notification opens the screen it is about. */
  useEffect(() => { openNotificationTaps(path => navigate(path)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /* Signed in, in the iPhone app: ask with Apple's pop-up once, and keep
     this phone registered (nativePush.promptAndRegisterOnLaunch). */
  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => void promptAndRegisterOnLaunch(() => {
      const prefs = { ...loadNotificationPrefs(), morningWorkout: true, partnerTrained: true };
      saveNotificationPrefs(prefs);
      return prefs;
    }), 1500);
    return () => window.clearTimeout(timer);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /* THE PARTNER NUDGE. Checked when the app opens and when it comes back to
     the foreground, which is when it can still change the day. It asks the
     server only for people who have trained, and only if the athlete has not
     logged yet — a nudge that arrives after you have trained is noise. */
  useEffect(() => {
    if (isDemoMode || !user || historyLoading) return;
    if (!loadNotificationPrefs().partnerTrained) return;
    const todayIso = localDayIso();
    const trainedToday = stravaRecords.some(record => record.date === todayIso
      && ((record.topSets || []).some(set => set.completed !== false) || (record.cardioSessions || []).length > 0));
    if (trainedToday) return;
    let active = true;
    void loadPartners()
      .then(partners => { if (active) maybeNotifyPartnerTrained(partners.filter(partner => partner.trainedToday).map(partner => partner.displayName)); })
      .catch(() => { /* the nudge is best effort */ });
    return () => { active = false; };
  }, [user, historyLoading, stravaRecords]);

  const [coachNamed, setCoachNamed] = useState(() => { try { return localStorage.getItem('forge-coach-opened') !== '1'; } catch { return true; } });
  /* GENIE: as the coach chat closes it is drawn down into the coach button. */
  const [coachGenie, setCoachGenie] = useState(false);
  const coachWasOpen = useRef(false);
  useEffect(() => {
    if (coachWasOpen.current && !coachOpen && !reducedMotion()) { setCoachGenie(true); const timer = window.setTimeout(() => setCoachGenie(false), 520); coachWasOpen.current = false; return () => clearTimeout(timer); }
    coachWasOpen.current = coachOpen;
  }, [coachOpen]);
  const markCoachSeen = () => { setCoachNamed(false); try { localStorage.setItem('forge-coach-opened', '1'); } catch { /* per-device */ } };
  useEffect(() => {
    const open = () => { setCoachOpen(true); setCoachNamed(false); };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (coachExpanded) setCoachExpanded(false);
        else setCoachOpen(false);
      }
    };
    /* "See it in Saved circuits" from inside the coach: the sheet gets out of
       the way so the screen the change landed on is what the athlete sees. */
    const close = () => { setCoachExpanded(false); setCoachOpen(false); };
    window.addEventListener('forge:open-coach', open);
    window.addEventListener('forge:close-coach', close);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('forge:open-coach', open);
      window.removeEventListener('forge:close-coach', close);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [coachExpanded]);

  return <div className="app-frame" style={{ '--week-glow': weekGlow.toFixed(2) } as CSSProperties}>
    {updateReady&&<button type="button" className="update-ready-pill" onClick={()=>window.location.reload()}>Forge updated · tap to refresh</button>}
    <aside className="sidebar">
      <NavLink className="brand" to="/" aria-label="Forge home"><ForgeMark /></NavLink>
      <nav className="side-nav" aria-label="Primary navigation">
        {primaryNav.map(([to, label, icon]) => <NavLink key={to} to={to} end={to === '/'}><NavGlyph name={icon}/>{label}</NavLink>)}
      </nav>
      <NavLink className="sidebar-foot" to="/profile"><div className="avatar small">{initials}</div><div><strong>{setup?.displayName || 'Athlete'}</strong><span>Profile</span></div><b>›</b></NavLink>
    </aside>
    <div className="app-main">
      <header className="topbar">
        <div className="top-title">
          {chrome.back && <Link className="top-back" to={chrome.back} state={chrome.backState} aria-label="Back"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></Link>}
          {/* The logo heads every screen; the screen's name stays for screen readers. */}
          <NavLink className="top-brand" to="/" aria-label="Forge home"><ForgeMark /></NavLink>
          <h1 className="sr-only">{chrome.title}</h1>
        </div>
        <div className="top-actions">
          {!isDemoMode && (historyLoading || syncing) && <span className="data-sync-state">{historyLoading ? 'Loading data…' : 'Saving…'}</span>}
          {hasRecoveryData && <NavLink className="top-readiness" to="/profile?view=connections"><span><Odometer value={recovery.readiness} /></span><small>Ready</small></NavLink>}
          <NavLink className="top-insights labeled" to="/insights" aria-label="Progress"><NavGlyph name="chart"/><span>Progress</span></NavLink>
          {location.pathname !== '/workout' && <NavLink className="top-log labeled" to="/workout" aria-label="Log a workout"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true"><path d="M12 6v12M6 12h12"/></svg><span>Log</span></NavLink>}
          {/* Settings has one door, the first row of Profile. A gear on every
              screen was a second way into the same list. */}
        </div>
      </header>
      {/* A PREVIEW BUILD SAYS SO, ON EVERY SCREEN. `.env` carries
          VITE_DEMO_MODE=true for local work, so a build made outside the deploy
          workflow ships the fake session with nothing saving anywhere — and
          looked identical to the real app. Now it cannot be mistaken for one. */}
      {isDemoMode && <div className="demo-banner" role="status">Preview build — training is not saved to an account.</div>}
      {/* ONE STRIP FOR EVERYTHING THAT HAS NOT REACHED THE ACCOUNT. Training
          days had this banner to themselves; goals, the exercise library and
          the profile/split failed in silence. They all report to one channel
          now, and it names what is unsaved rather than saying "something". */}
      {!isDemoMode && syncFailures.length > 0 && <div className="data-sync-error">
        <span>{syncFailures.length === 1
          ? `${syncFailures[0].label}: ${syncFailures[0].message} It is safe on this phone and will retry.`
          : `${syncFailures.map(failure => failure.label).join(', ')} haven’t reached your account. They’re safe on this phone and will retry.`}</span>
        <button onClick={() => { retrySync(); retryAll(); }}>Retry</button>
      </div>}
      {/* A NEW DAY OPENS THE SCREEN FRESH, so nothing keeps yesterday's
          date in its state. Not mid-workout: the logger holds unsaved sets. */}
      <main className={`page screen-${motion.current}`} key={location.pathname === '/workout' ? screenKey : `${screenKey}#${today}`}><Outlet /></main>
      <PageTip />
    </div>
    <nav className={`tab-bar${hideTabs ? ' away' : ''}${scrubbing ? ' scrubbing' : ''}`} aria-label="Tabs" style={{ '--tab-index': Math.max(0, activeTab) } as CSSProperties}
      onTouchStart={event => { const point = event.touches[0]; scrub.current = point ? { x: point.clientX, y: point.clientY, index: activeTab, active: false, moved: false } : null; }}
      onTouchMove={event => {
        const state = scrub.current; const point = event.touches[0];
        if (!state || !point) return;
        if (!state.active) {
          const dx = Math.abs(point.clientX - state.x), dy = Math.abs(point.clientY - state.y);
          if (dx < 12 || dx < dy) return;
          state.active = true; setScrubbing(true);
        }
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('.tab'));
        const index = items.findIndex(item => { const box = item.getBoundingClientRect(); return point.clientX >= box.left && point.clientX < box.right; });
        if (index < 0 || index === state.index) return;
        state.index = index;
        tick();
        goTab(tabs[index].to, { replace: state.moved });
        state.moved = true;
      }}
      onTouchEnd={() => { if (scrub.current?.active) setScrubbing(false); scrub.current = null; }}
      onTouchCancel={() => { if (scrub.current?.active) setScrubbing(false); scrub.current = null; }}>
      {activeTab >= 0 && <span className="tab-indicator" aria-hidden="true" />}
      {tabs.map((tab, index) => <NavLink key={tab.to} to={tab.to} end={tab.to === '/'} className={index === activeTab ? 'tab active' : 'tab'} aria-current={index === activeTab ? 'page' : undefined}
        onPointerDown={event => {
          /* The tab answers the finger, not the render. The indicator and the
             lit tab move on touch-down; the new screen follows when it has
             drawn. React sets the same values on its next render. */
          const nav = event.currentTarget.closest('.tab-bar') as HTMLElement | null;
          if (!nav || index === activeTab) return;
          nav.style.setProperty('--tab-index', String(index));
          nav.querySelectorAll('.tab').forEach((item, i) => item.classList.toggle('active', i === index));
        }}
        onClick={event => { if (index === activeTab) return; event.preventDefault(); tap(); goTab(tab.to); }}
        onTouchStart={event => { const point = event.touches[0]; tabTouch.current = point ? { x: point.clientX, y: point.clientY } : null; }}
        onTouchEnd={event => {
          const start = tabTouch.current; tabTouch.current = null;
          const point = event.changedTouches[0];
          if (!start || !point || Math.hypot(point.clientX - start.x, point.clientY - start.y) > 10) return;
          event.preventDefault();
          if (index !== activeTab) { tap(); goTab(tab.to); }
        }}><NavGlyph name={tab.icon}/><small>{tab.label}</small></NavLink>)}
    </nav>
    {/* THE COACH SPEAKS FIRST WHEN IT HAS SOMETHING THAT MATTERS. An athlete
        whose goal cannot be reached on the running they do is told on the way
        in, once a day, with the fix attached — not left to find a card on a
        tab they may never open. */}
    {/* ONE CONVERSATION AT A TIME. The check-in asks about the body and is
        answered in seconds; the mileage question asks about the program and
        deserves a clear head. The body goes first. */}
    {/* The effort question goes first: the mileage gate and the check-in are
        both computed from the evidence it is asking about. */}
    <EdgeGlow />
    <EffortCheck />
    <CoachCheckIn />
    <GarminConnectPrompt />
    <MileageStartupCheck />
    {/* What Forge noticed comes last and only now and again: it waits for any
        of the dialogs above to be answered first. */}
    <ForgeNoticed />
    <UpgradeSheet />
    {/* Open, the coach is a sheet over a dimmed screen, and tapping the dim
        closes it — on a phone always, on a desktop when expanded. */}
    {coachOpen && <button className={coachExpanded ? 'coach-bubble-backdrop expanded' : 'coach-bubble-backdrop'} type="button" aria-label="Close Forge coach" onClick={() => { if (coachExpanded) setCoachExpanded(false); else setCoachOpen(false); }} />}
    <div className={`${coachExpanded ? 'coach-bubble-shell expanded' : 'coach-bubble-shell'}${location.pathname === '/coach' || location.pathname === '/workout' ? ' coach-bubble-hidden' : ''}`}>
      <section className={coachOpen ? 'coach-bubble-panel open' : coachGenie ? 'coach-bubble-panel genie' : 'coach-bubble-panel'} aria-hidden={!coachOpen} aria-label="Forge AI coach">
        <header><div><span>AI coach</span><strong>Ask Forge</strong></div><div className="coach-window-actions"><button type="button" onClick={() => setCoachExpanded(value => !value)} aria-label={coachExpanded ? 'Restore Forge coach' : 'Expand Forge coach'} title={coachExpanded ? 'Restore' : 'Expand'}>{coachExpanded ? <Icon name="collapse"/> : <Icon name="expand"/>}</button><button type="button" onClick={() => { setCoachOpen(false); setCoachExpanded(false); }} aria-label="Close Forge coach">×</button></div></header>
        <div className="coach-bubble-content">{coach}</div>
      </section>
      {/* NAMED UNTIL IT HAS BEEN TRIED. A round logo meant nothing to a new
          athlete, and the coach is the reason Forge exists; the button says
          "Ask coach" until the first time it is opened. */}
      <button type="button" className={`${coachOpen ? 'coach-bubble-toggle active' : 'coach-bubble-toggle'}${coachNamed && !coachOpen ? ' named' : ''}`} onClick={() => { tap(); markCoachSeen(); setCoachOpen(open => !open); if (coachOpen) setCoachExpanded(false); }} aria-expanded={coachOpen} aria-label={coachOpen ? 'Close Forge coach' : 'Open Forge coach'}>
        {/* The coach is Forge, so its button carries Forge's mark — not the
            sparkle every AI feature in every app wears. */}
        <span>{coachOpen ? '×' : <i className="coach-mark" aria-hidden="true" />}</span><b>{coachOpen ? 'Close' : 'Ask coach'}</b>
      </button>
    </div>
  </div>;
}

/* The header already names the screen. A page that repeated that name in
   26px type underneath it read as two titles, so `title` is now optional:
   without one the intro is a quiet lead — an eyebrow, a line of guidance, an
   action — and pages whose name is the whole story pass nothing. */
export function PageIntro({ eyebrow, title, copy, action }: { eyebrow?: string; title?: string; copy?: string; action?: ReactNode }) {
  return <div className={title ? 'page-intro' : 'page-intro lead'}><div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}{title && <h2>{title}</h2>}{copy && <p>{copy}</p>}</div>{action}</div>;
}

export function Metric({ value, label, delta }: { value: string; label: string; delta?: string }) {
  return <div className="metric"><strong>{value}</strong><span>{label}</span>{delta && <small>{delta}</small>}</div>;
}
