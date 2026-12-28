/**
 * Time-of-day wording. Both of these are pure functions taking the current time as an
 * argument rather than reading the clock themselves, so the awkward cases — 2am, the
 * boundary at noon, a session that ran across midnight — are testable.
 */

/** Where the greeting changes over, in whole hours of the local day. */
const AFTERNOON_FROM = 12;
const EVENING_FROM = 18;

/**
 * Anything before this hour belongs to the night before — the greeting above, the wording
 * of `relativeDayLabel`, and the night a session or a check-in is filed under in
 * `store/sessions.ts` and `store/checkIns.ts`. Up here with the other two boundaries
 * because it is one of them: it is where the greeting turns over into morning.
 */
export const NIGHT_UNTIL_HOUR = 5;

/**
 * Midday on the night a moment belongs to — the date, as a date, for stepping back through
 * a window of days. Midday rather than midnight so a clock change, where a day is 23 hours
 * long, cannot carry the arithmetic onto the wrong date.
 *
 * Lives here with the hour it turns on rather than in `store/checkIns.ts`, so the wording
 * below and the filing in the stores can take the same answer from the same function. Two
 * moments are in the same night exactly when this returns the same instant for both.
 */
export function nightAnchor(now: Date): Date {
  const night = new Date(now);
  if (night.getHours() < NIGHT_UNTIL_HOUR) night.setDate(night.getDate() - 1);
  night.setHours(12, 0, 0, 0);
  return night;
}

/**
 * The line above the title on Sounds. There is no name to address the user by — nothing
 * in the app collects one, since the onboarding screen that would is deferred — so the
 * greeting stands alone rather than inventing a placeholder.
 *
 * Morning starts at the 5am turnover, not at midnight. This used to greet 1am as morning
 * deliberately, on the grounds that the design names only three greetings — but the app
 * decided elsewhere that the night runs to 5am, and the Check-in screen says so out loud
 * ("How was last night?"). Greeting the same hour as morning on one screen and calling it
 * last night on another is the app disagreeing with itself, at the hour it is most likely
 * to be opened.
 *
 * "Late night" rather than a fourth good-wish: it states the clock, which is all the app
 * knows. Why someone is awake at 3am is theirs, and a greeting is the wrong place to guess.
 */
export function greetingFor(now: Date): string {
  const hour = now.getHours();
  if (hour >= EVENING_FROM) return 'Good evening';
  if (hour >= AFTERNOON_FROM) return 'Good afternoon';
  if (hour >= NIGHT_UNTIL_HOUR) return 'Good morning';
  return 'Late night';
}

/**
 * How long until `greetingFor` would answer differently: the next of five, noon, six, or
 * midnight.
 *
 * Sounds is a tab, so it mounts once and stays mounted — a greeting worked out when it did
 * would still read "Good afternoon" hours later. This is what the screen re-reads the clock
 * on.
 */
export function msUntilGreetingChanges(now: Date): number {
  const next = new Date(now);
  next.setMinutes(0, 0, 0);

  const hour = now.getHours();
  if (hour < NIGHT_UNTIL_HOUR) {
    next.setHours(NIGHT_UNTIL_HOUR);
  } else if (hour < AFTERNOON_FROM) {
    next.setHours(AFTERNOON_FROM);
  } else if (hour < EVENING_FROM) {
    next.setHours(EVENING_FROM);
  } else {
    // Evening runs to midnight, where the late-night line takes over.
    next.setHours(0);
    next.setDate(next.getDate() + 1);
  }

  // On the boundary itself the answer is zero, and a timer set to zero would spin. A second
  // late is not something anyone reads a greeting closely enough to notice.
  return Math.max(MIN_GREETING_DELAY_MS, next.getTime() - now.getTime());
}

/** The shortest wait worth arming a timer for. */
const MIN_GREETING_DELAY_MS = 1000;

/** A time on the clock, with no date attached — what a reminder is set to. */
export type TimeOfDay = { hour: number; minute: number };

/**
 * Reads an "HH:mm" setting.
 *
 * Returns null for anything that is not a real time, so a value written by another build
 * or a corrupt entry cannot end up scheduling a reminder for hour 47.
 */
export function parseTimeOfDay(value: string): TimeOfDay | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;

  return { hour, minute };
}

/** "22:30" — the 24 hour clock the design writes these in. */
export function formatTimeOfDay({ hour, minute }: TimeOfDay): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(hour)}:${pad(minute)}`;
}

/**
 * The same time as it should be spoken: "10:30 pm", "9 pm". Assistive tech reads "22:30"
 * out as a pair of numbers, and the on-screen 24 hour clock is the design's, not the
 * user's — they may never have thought of half ten as 22:30.
 */
export function spokenTimeOfDay({ hour, minute }: TimeOfDay): string {
  const period = hour < 12 ? 'am' : 'pm';
  // Midnight and midday are 12, not 0 — the modulo gives 0 for both.
  const onTheClock = hour % 12 === 0 ? 12 : hour % 12;
  return minute === 0
    ? `${onTheClock} ${period}`
    : `${onTheClock}:${String(minute).padStart(2, '0')} ${period}`;
}

/**
 * How the resume card refers to when the last session ran: "Last night", "Yesterday",
 * "3 days ago". Deliberately vague — the exact minute is not why anyone reads this line.
 *
 * The near cases turn on the night rather than on the calendar day, because the calendar
 * day ends in the middle of this app's busiest stretch. A session at eleven, looked back on
 * at one, read "Last night" — a night the user had not yet been through, two hours after
 * running it.
 */
export function relativeDayLabel(when: Date, now: Date): string {
  const nights = nightsBetween(when, now);

  // Still inside the stretch it ran in, whichever side of midnight that began. Zero or
  // fewer, so a clock moved backwards reads as "just now" rather than as a negative count.
  if (nights <= 0) {
    return ranInTheNight(when) ? 'Earlier tonight' : 'Earlier today';
  }

  // One night back, which the calendar may put either today or the day before yesterday:
  // something that finished at 1am and is read over breakfast is last night, and so is
  // something from Monday evening read at 2am on Wednesday.
  if (nights === 1) {
    return ranInTheNight(when) ? 'Last night' : 'Yesterday';
  }

  // Further back the wording goes vague, and by then days are what a person counts in —
  // nights would call something two and a half days old "3 days ago".
  // Counted in calendar days, but never fewer than two: this is past "Last night" and
  // "Yesterday" already. A session at 1am files under the night before, so two nights back
  // can be one calendar day back — which read "1 days ago", a step behind the label it
  // had worn the day before.
  const days = Math.max(2, wholeDaysBetween(when, now));
  return days < 7 ? `${days} days ago` : 'Over a week ago';
}

/**
 * How long until `relativeDayLabel` could answer differently for any session: the next of
 * five, where the night turns over, or midnight, where the calendar day the vague tail
 * counts in turns over.
 *
 * The resume card sits on Sounds, which is a tab and never remounts, so a label worked out
 * once would go on saying "Earlier tonight" into the next evening.
 */
export function msUntilDayLabelChanges(now: Date): number {
  const next = new Date(now);
  next.setMinutes(0, 0, 0);

  if (now.getHours() < NIGHT_UNTIL_HOUR) {
    next.setHours(NIGHT_UNTIL_HOUR);
  } else {
    next.setHours(0);
    next.setDate(next.getDate() + 1);
  }

  return Math.max(MIN_GREETING_DELAY_MS, next.getTime() - now.getTime());
}

/**
 * Whether a session ran in the night part of its night rather than in the daylight part —
 * the evening, or the small hours before the turnover. It decides "night" against "day"
 * wording; which night it was is `nightAnchor`'s business.
 */
function ranInTheNight(when: Date): boolean {
  const hour = when.getHours();
  return hour >= EVENING_FROM || hour < NIGHT_UNTIL_HOUR;
}

/**
 * Nights apart, where `wholeDaysBetween` counts calendar days. Both moments are taken to
 * midday of the night they belong to first, which is also what keeps a clock change from
 * moving the count.
 */
function nightsBetween(when: Date, now: Date): number {
  return wholeDaysBetween(nightAnchor(when), nightAnchor(now));
}

/**
 * Calendar days apart, not elapsed hours: 11pm to 7am the next morning is one day, which
 * is how a person would describe it.
 */
function wholeDaysBetween(when: Date, now: Date): number {
  const startOfDay = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((startOfDay(now) - startOfDay(when)) / msPerDay);
}
