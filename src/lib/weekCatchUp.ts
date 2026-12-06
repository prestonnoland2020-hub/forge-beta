/* THE WEEK ADDS UP. Today's easy run used to be the miles the plan pinned to
   that split day. On a rolling split the days the long run and quality were
   pinned to do not all land in a given week, and a skipped long run never
   came back, so an athlete could run more than Today asked every day and
   still finish 7 miles under the week the coach measured him against.

   Now an easy day takes its share of what is LEFT: the week's planned miles,
   less what is already run this week, split over the run days left
   (today included). Never less than the plan's own number for the day, and
   never a jump: at most half again the day's miles, and never past the
   week's long run. A week already on pace keeps the plan's number. */
export function catchUpMiles(input: {
  allotted: number;          // the plan's easy miles for this day
  weekMiles: number;         // the plan week's total
  runSoFar: number;          // miles logged in this plan week before today
  runDaysLeft: number;       // plan run days left this week, today included
  longRunMiles?: number;     // this week's long run
}): number {
  const { allotted, weekMiles, runSoFar, runDaysLeft, longRunMiles } = input;
  if (!(allotted > 0) || !(weekMiles > 0) || runDaysLeft < 1) return allotted;
  const share = Math.max(0, weekMiles - runSoFar) / runDaysLeft;
  if (share <= allotted) return allotted;
  const ceiling = Math.min(allotted * 1.5, longRunMiles && longRunMiles > 0 ? longRunMiles : Infinity);
  return Math.round(Math.min(share, ceiling) * 10) / 10;
}
