/* NOTHING IS LOST BY SIGNING OUT. What only the phone held (the guided coach's
   setup, learned weights, voice and notification choices, dismissed prompts)
   is copied to the account and put back at sign-in. These are the rules for
   what goes in the copy and how it comes back. */
globalThis.window = globalThis.window || { dispatchEvent() {} };
const makeStore = seed => { const data = { ...seed }; return { data, get length() { return Object.keys(data).length; }, key: i => Object.keys(data)[i] ?? null, getItem: k => k in data ? data[k] : null, setItem: (k, v) => { data[k] = String(v); }, removeItem: k => { delete data[k]; } }; };
globalThis.localStorage = makeStore({});
const { isBackedUp, snapshot, restoreInto } = await import('./src/features/profile/deviceState.ts');
let fails = 0;
const check = (label, ok, detail = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — ${detail}`}`); if (!ok) fails += 1; };

console.log('\nWhat goes in the copy');
for (const key of ['forge-guided-prefs-v1', 'forge-guided-weights-v1', 'forge-guided-count-v1', 'forge-today-mode', 'forge-today-build', 'forge-voice', 'forge-speak', 'forge-notification-prefs-v1', 'forge-coach-override-v1', 'forge-coaching-strategy-v1', 'forge-noticed-shown', 'forge-split-guide-v1', 'forge-training-preferences', 'forge-run-history', 'forge-goals-max-mode'])
  check(`${key} is kept`, isBackedUp(key));
check('a key nobody has written yet is kept too', isBackedUp('forge-some-new-thing-v1'));
console.log('\nWhat stays out');
for (const key of ['forge-workout-history-v1', 'forge-workout-pending-v1', 'forge-goals', 'forge-training-plan-v1', 'forge-ai-plan-v1', 'forge-athlete-setup-v1:abc', 'forge-athlete-setup-saved-at:abc'])
  check(`${key} has its own home on the account`, !isBackedUp(key));
for (const key of ['forge-appearance-v5', 'forge-native-push-token', 'forge-last-user-id', 'forge-guided-mic-v1', 'forge-device-state-restored'])
  check(`${key} is the device’s`, !isBackedUp(key));
for (const key of ['forge-guided-resume-v1', 'forge-guided-live-v1', 'forge-partner-invite', 'forge-workout-open-2026-11-28'])
  check(`${key} is only true for a moment`, !isBackedUp(key));
check('nothing that is not Forge’s', !isBackedUp('sb-abc-auth-token') && !isBackedUp('theme'));

console.log('\nTaking the copy');
const phone = makeStore({ 'forge-guided-prefs-v1': '{"place":"Gym"}', 'forge-guided-weights-v1': '{"goblet-squat":35}', 'forge-goals': '[1,2,3]', 'forge-appearance-v5': '{}', 'sb-x-auth-token': 'secret', 'forge-huge': 'x'.repeat(200000) });
const copy = snapshot(phone);
check('holds the coach setup and the learned weights', copy['forge-guided-prefs-v1'] === '{"place":"Gym"}' && copy['forge-guided-weights-v1'] === '{"goblet-squat":35}');
check('and not the caches, the look, or the sign-in token', !('forge-goals' in copy) && !('forge-appearance-v5' in copy) && !('sb-x-auth-token' in copy));
check('one runaway value is left out, the rest still goes', !('forge-huge' in copy) && Object.keys(copy).length === 2, Object.keys(copy).join());
check('the same phone gives the same copy (so unchanged is not re-sent)', JSON.stringify(snapshot(phone)) === JSON.stringify(copy));

console.log('\nPutting it back after signing in');
const cleared = makeStore({ 'forge-appearance-v5': '{"theme":"dark"}' });
const count = restoreInto(cleared, { ...copy, 'forge-goals': '[9]', 'sb-x-auth-token': 'evil', 'forge-guided-resume-v1': '{}', 'forge-bad': 42 });
check('the coach setup and weights are back', cleared.data['forge-guided-prefs-v1'] === '{"place":"Gym"}' && cleared.data['forge-guided-weights-v1'] === '{"goblet-squat":35}' && count === 2, `${count}: ${Object.keys(cleared.data).join()}`);
check('nothing outside the copy’s rules is written, whatever the row holds', !('forge-goals' in cleared.data) && !('sb-x-auth-token' in cleared.data) && !('forge-guided-resume-v1' in cleared.data) && !('forge-bad' in cleared.data));
const used = makeStore({ 'forge-guided-weights-v1': '{"goblet-squat":45}' });
restoreInto(used, copy);
check('what is already on the phone is newer and is left alone', used.data['forge-guided-weights-v1'] === '{"goblet-squat":45}' && used.data['forge-guided-prefs-v1'] === '{"place":"Gym"}');
check('an empty or broken row restores nothing and does not throw', restoreInto(makeStore({}), null) === 0 && restoreInto(makeStore({}), 'x') === 0);
if (fails) process.exit(1);
