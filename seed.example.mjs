/* A MADE-UP ATHLETE FOR THE BROWSER SUITES.

   seed.mjs is gitignored: it may hold a real person's training. When it is
   missing, runtests.mjs copies this file to seed.mjs so the 46 suites that
   import { setup, goals, days } can still run. Dates are relative to today,
   so "last week" is always last week. */
const DAY = 86400000;
const iso = offset => { const d = new Date(Date.now() - offset * DAY); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export const setup = {
  displayName: 'Sam', username: 'sam', birthDate: '1994-05-12', units: 'Imperial', height: '70',
  startingWeight: '190', currentWeight: '185', primaryFocus: 'Hybrid',
  strengthExperience: 'Intermediate', runningExperience: 'Recreational',
  trainingDays: 5, runningDays: 3, weeklyMileage: 15, longestRun: 6,
  strengthSessionMinutes: 60, cardioSessionMinutes: 40, combinedSessionMinutes: 75,
  minWeeklyMileage: 10, maxWeeklyMileage: 25,
  scheduleStyle: 'Rolling cycle', equipment: 'Full gym', environment: 'Road',
  splitSource: 'Custom',
  splitDays: [
    { name: 'Chest & Back', type: 'Strength', muscles: ['Chest', 'Back'], exercises: ['Bench Press', 'Pull Ups', 'Lat Pulldown'] },
    { name: 'Easy run', type: 'Cardio' },
    { name: 'Legs', type: 'Strength', muscles: ['Legs'], exercises: ['Squat', 'Romanian Deadlift'] },
    { name: 'Rest', type: 'Rest' },
    { name: 'Shoulders & Arms', type: 'Strength', muscles: ['Shoulders', 'Arms'], exercises: ['Overhead Press', 'Barbell Curl'] },
    { name: 'Tempo run', type: 'Cardio' },
    { name: 'Rest', type: 'Rest' },
  ],
  injuryConstraint: false, limitationNotes: '', wearableIntent: 'Manual only',
  profileVisibility: 'Private', acceptedSafety: true, completedAt: '2026-09-01T00:00:00.000Z',
  acceptedTermsAt: '2026-09-01T00:00:00.000Z', healthConsentAt: '2026-09-01T00:00:00.000Z',
};

export const goals = [
  { type: 'Strength', title: 'Bench 275', exercise: 'Bench Press', metric: 'Real 1RM', target: '275', current: '225', unit: 'lb', date: iso(-120), connection: '' },
  { type: 'Endurance', title: '5K in 22:00', target: '22:00', date: iso(-90), connection: '', eventDistance: '5', eventDistanceUnit: 'km' },
];

const lift = (lift, muscle, weight, reps) => ({ muscle, lift, weight, reps, completed: true });
const run = (miles, minutes) => ({ id: `run-${miles}-${minutes}`, structure: 'steady', activity: 'Run', summary: `${miles} mi`, prescription: { distance: miles, distanceUnit: 'miles', duration: minutes } });

/* Eight weeks, a little heavier and a little faster each week. */
export const days = [];
for (let week = 7; week >= 0; week--) {
  const base = week * 7 + 1; const up = 7 - week;
  days.push({ id: `d${base + 6}`, date: iso(base + 6), title: 'Chest & Back', muscles: ['Chest', 'Back'], hasCardio: false,
    topSets: [lift('Bench Press', 'Chest', 205 + up * 5, 6), lift('Pull Ups', 'Back', 45 + up * 5, 8), lift('Lat Pulldown', 'Back', 170 + up * 5, 10)] });
  days.push({ id: `d${base + 5}`, date: iso(base + 5), title: 'Easy run', muscles: [], hasCardio: true, cardioSessions: [run(4, 40 - up * 0.5)] });
  days.push({ id: `d${base + 4}`, date: iso(base + 4), title: 'Legs', muscles: ['Legs'], hasCardio: false,
    topSets: [lift('Squat', 'Legs', 275 + up * 5, 5), lift('Romanian Deadlift', 'Legs', 225 + up * 5, 8)] });
  days.push({ id: `d${base + 2}`, date: iso(base + 2), title: 'Shoulders & Arms', muscles: ['Shoulders', 'Arms'], hasCardio: false,
    topSets: [lift('Overhead Press', 'Shoulders', 125 + up * 2.5, 6), lift('Barbell Curl', 'Arms', 85 + up * 2.5, 10)] });
  days.push({ id: `d${base + 1}`, date: iso(base + 1), title: 'Tempo run', muscles: [], hasCardio: true, cardioSessions: [run(3.1, 26 - up * 0.3)] });
}
days.sort((a, b) => a.date.localeCompare(b.date));
