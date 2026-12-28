import {
  formatTimeOfDay,
  greetingFor,
  msUntilDayLabelChanges,
  msUntilGreetingChanges,
  nightAnchor,
  NIGHT_UNTIL_HOUR,
  parseTimeOfDay,
  relativeDayLabel,
  spokenTimeOfDay,
} from './time';

/** Local time, since both functions read the local calendar day. */
function at(iso: string): Date {
  return new Date(iso);
}

describe('greetingFor', () => {
  it.each([
    ['2026-08-09T06:30:00', 'Good morning'],
    ['2026-08-09T11:59:00', 'Good morning'],
    ['2026-08-09T12:00:00', 'Good afternoon'],
    ['2026-08-09T17:59:00', 'Good afternoon'],
    ['2026-08-09T18:00:00', 'Good evening'],
    ['2026-08-09T23:30:00', 'Good evening'],
  ])('greets %s with "%s"', (iso, expected) => {
    expect(greetingFor(at(iso))).toBe(expected);
  });

  it('does not greet the small hours as morning, which the rest of the app calls night', () => {
    // This used to answer "Good morning" on purpose, since the design names only three
    // greetings. But the night runs to 5am everywhere else — the Check-in screen asks
    // "How was last night?" at the same hour — so morning starting at midnight had the app
    // contradicting itself.
    expect(greetingFor(at('2026-08-09T00:01:00'))).toBe('Late night');
    expect(greetingFor(at('2026-08-09T03:00:00'))).toBe('Late night');
    expect(greetingFor(at('2026-08-09T04:59:00'))).toBe('Late night');
  });

  it('turns over into morning at the hour the night ends', () => {
    // The same boundary the filing uses, rather than a second number to drift from it.
    expect(greetingFor(at('2026-08-09T05:00:00'))).toBe('Good morning');
  });

  it('says only what the clock says about the small hours', () => {
    // Why someone is awake at 3am is theirs. The line states the hour and guesses nothing,
    // so it is true of a night shift as well as of a bad night.
    const line = greetingFor(at('2026-08-09T03:00:00'));
    expect(line).not.toMatch(/\?|sleep|awake|still/i);
  });

  it('calls night exactly the hours that are filed under the night before', () => {
    // The rule rather than the hours: one boundary for the greeting and the filing, so
    // moving the turnover cannot leave the two disagreeing again.
    for (let hour = 0; hour < 24; hour += 1) {
      const line = greetingFor(at(`2026-08-09T${String(hour).padStart(2, '0')}:30:00`));
      expect(line === 'Late night').toBe(hour < NIGHT_UNTIL_HOUR);
    }
  });

  it('never addresses the user by name', () => {
    // The design reads "Good evening, Rhys", but nothing in the app collects a name — the
    // onboarding screen that would is deferred — so the greeting stands alone.
    expect(greetingFor(at('2026-08-09T20:00:00'))).not.toContain(',');
  });
});

describe('msUntilGreetingChanges', () => {
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;

  it('counts the morning down to noon', () => {
    expect(msUntilGreetingChanges(at('2026-08-09T09:30:00'))).toBe(2.5 * HOUR);
  });

  it('counts the afternoon down to six', () => {
    expect(msUntilGreetingChanges(at('2026-08-09T17:45:00'))).toBe(15 * MINUTE);
  });

  it('counts the evening down to midnight, where the late-night line takes over', () => {
    expect(msUntilGreetingChanges(at('2026-08-09T22:30:00'))).toBe(1.5 * HOUR);
  });

  it('counts the small hours down to the turnover, not all the way to noon', () => {
    // The screen is open at 2am and the line has to move at five. Counting to noon would
    // leave "Late night" up over breakfast.
    expect(msUntilGreetingChanges(at('2026-08-09T02:00:00'))).toBe(3 * HOUR);
  });

  it('lands on the hour the greeting actually changes', () => {
    const now = at('2026-08-09T09:30:00');
    const next = new Date(now.getTime() + msUntilGreetingChanges(now));

    expect(greetingFor(next)).toBe('Good afternoon');
    expect(greetingFor(new Date(next.getTime() - 1))).toBe('Good morning');
  });

  it('lands on the turnover from the small hours too', () => {
    const now = at('2026-08-09T02:00:00');
    const next = new Date(now.getTime() + msUntilGreetingChanges(now));

    expect(greetingFor(next)).toBe('Good morning');
    expect(greetingFor(new Date(next.getTime() - 1))).toBe('Late night');
  });

  it('never asks for a timer of nothing', () => {
    // On the boundary itself the honest answer is zero, and a timer set to zero would spin.
    expect(msUntilGreetingChanges(at('2026-08-09T12:00:00'))).toBeGreaterThan(0);
    expect(msUntilGreetingChanges(at('2026-08-09T18:00:00'))).toBeGreaterThan(0);
  });

  it('counts from the moment it is given, seconds and all', () => {
    // Rounded up to the minute the timer would land early, with the greeting unchanged.
    expect(msUntilGreetingChanges(at('2026-08-09T11:59:30'))).toBe(30 * 1000);
  });
});

describe('relativeDayLabel', () => {
  const now = at('2026-08-09T20:00:00');

  it('calls a session earlier the same day earlier today', () => {
    expect(relativeDayLabel(at('2026-08-09T09:00:00'), now)).toBe('Earlier today');
  });

  it('calls a session earlier the same evening earlier tonight', () => {
    // Nine o'clock seen from eleven: "Earlier today" is true but not how anyone says it.
    expect(relativeDayLabel(at('2026-08-09T21:00:00'), at('2026-08-09T23:00:00'))).toBe(
      'Earlier tonight'
    );
  });

  it('keeps an afternoon session as earlier today, even seen from the evening', () => {
    expect(relativeDayLabel(at('2026-08-09T17:59:00'), now)).toBe('Earlier today');
  });

  it('calls a session that ran past midnight last night', () => {
    // Technically today, but nobody describes 1am as this morning.
    expect(relativeDayLabel(at('2026-08-09T01:00:00'), now)).toBe('Last night');
  });

  it('keeps an evening session tonight when it is read after midnight', () => {
    // The case this app meets most and got wrong: a session at eleven, woken from and
    // reopened at one. Two hours old, the same night, and the card said "Last night".
    expect(relativeDayLabel(at('2026-08-09T23:00:00'), at('2026-08-10T01:00:00'))).toBe(
      'Earlier tonight'
    );
  });

  it('keeps a session in the small hours tonight while that night is still running', () => {
    expect(relativeDayLabel(at('2026-08-10T02:00:00'), at('2026-08-10T03:00:00'))).toBe(
      'Earlier tonight'
    );
  });

  it('calls it last night once the night has actually turned over', () => {
    // 4am read at 6am: the same calendar day, but the night ended in between.
    expect(relativeDayLabel(at('2026-08-10T04:00:00'), at('2026-08-10T06:00:00'))).toBe(
      'Last night'
    );
  });

  it('calls the night before the one you are in last night, after midnight', () => {
    // Saturday evening, read at 2am on Monday — one night back, though the calendar
    // counts two days. This used to read "2 days ago".
    expect(relativeDayLabel(at('2026-08-08T21:00:00'), at('2026-08-10T02:00:00'))).toBe(
      'Last night'
    );
  });

  it('never says last night about a session in the night it is still in', () => {
    // The rule rather than the hours: inside one night the label can only be an "Earlier",
    // whichever side of midnight the session or the reading falls.
    const night = ['2026-08-09T18:30:00', '2026-08-09T23:59:00', '2026-08-10T04:30:00'];
    for (const when of night) {
      for (const reading of night) {
        if (at(reading) < at(when)) continue;
        expect(relativeDayLabel(at(when), at(reading))).toBe('Earlier tonight');
      }
    }
  });

  it('takes the night from the same place the stores file it under', () => {
    // Not a second turnover to drift from `nightAnchor`: the label is "Earlier" exactly
    // when the two moments share an anchor.
    const when = at('2026-08-09T23:00:00');
    for (const reading of ['2026-08-10T01:00:00', '2026-08-10T09:00:00']) {
      const sameNight = nightAnchor(when).getTime() === nightAnchor(at(reading)).getTime();
      expect(relativeDayLabel(when, at(reading)).startsWith('Earlier')).toBe(sameNight);
    }
  });

  it('calls yesterday evening last night', () => {
    expect(relativeDayLabel(at('2026-08-08T22:30:00'), now)).toBe('Last night');
  });

  it('calls yesterday afternoon yesterday', () => {
    expect(relativeDayLabel(at('2026-08-08T14:00:00'), now)).toBe('Yesterday');
  });

  it('never counts back fewer days than the night it ran in', () => {
    // 1am on the 8th is the night of the 7th. Read on the 9th that is two nights back, but
    // only one calendar day — and the card said "1 days ago", the morning after it had
    // said "Last night".
    expect(relativeDayLabel(at('2026-08-08T01:00:00'), now)).toBe('2 days ago');
  });

  it('counts the days for anything in the last week', () => {
    expect(relativeDayLabel(at('2026-08-06T22:00:00'), now)).toBe('3 days ago');
  });

  it('stops counting past a week', () => {
    expect(relativeDayLabel(at('2026-07-20T22:00:00'), now)).toBe('Over a week ago');
  });

  it('counts calendar days rather than elapsed hours', () => {
    // Nine hours apart, but two different days: "Last night" beats "Earlier today".
    expect(relativeDayLabel(at('2026-08-08T23:00:00'), at('2026-08-09T08:00:00'))).toBe(
      'Last night'
    );
  });
});

describe('parseTimeOfDay', () => {
  it('reads a stored reminder time', () => {
    expect(parseTimeOfDay('22:30')).toEqual({ hour: 22, minute: 30 });
  });

  it('reads midnight and the last minute of the day', () => {
    expect(parseTimeOfDay('00:00')).toEqual({ hour: 0, minute: 0 });
    expect(parseTimeOfDay('23:59')).toEqual({ hour: 23, minute: 59 });
  });

  it('accepts a single-digit hour', () => {
    expect(parseTimeOfDay('9:05')).toEqual({ hour: 9, minute: 5 });
  });

  it.each(['', '2230', '22.30', 'half ten', '22:3', '22:300'])(
    'refuses %p rather than guessing at it',
    (value) => {
      expect(parseTimeOfDay(value)).toBeNull();
    }
  );

  it.each(['24:00', '25:30', '22:60'])('refuses %p, which is not a time', (value) => {
    // A value written by another build must not end up scheduling a reminder for hour 47.
    expect(parseTimeOfDay(value)).toBeNull();
  });
});

describe('formatTimeOfDay', () => {
  it('writes the 24 hour clock the design uses', () => {
    expect(formatTimeOfDay({ hour: 22, minute: 30 })).toBe('22:30');
  });

  it('pads both halves so the column does not jump', () => {
    expect(formatTimeOfDay({ hour: 9, minute: 5 })).toBe('09:05');
  });

  it('round-trips what it parsed', () => {
    expect(formatTimeOfDay(parseTimeOfDay('07:45')!)).toBe('07:45');
  });
});

describe('spokenTimeOfDay', () => {
  it.each([
    [{ hour: 21, minute: 0 }, '9 pm'],
    [{ hour: 22, minute: 30 }, '10:30 pm'],
    [{ hour: 7, minute: 45 }, '7:45 am'],
    [{ hour: 12, minute: 0 }, '12 pm'],
    [{ hour: 0, minute: 30 }, '12:30 am'],
  ])('reads %j out as "%s"', (at, expected) => {
    expect(spokenTimeOfDay(at)).toBe(expected);
  });

  it('drops the minutes on the hour rather than saying "9:00 pm"', () => {
    // Which is how a person says it, and assistive tech reads the digits either way.
    expect(spokenTimeOfDay({ hour: 21, minute: 0 })).not.toContain(':');
  });
});

describe('msUntilDayLabelChanges', () => {
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;

  it('counts the small hours down to five, where the night turns over', () => {
    expect(msUntilDayLabelChanges(at('2026-08-09T01:30:00'))).toBe(3.5 * HOUR);
  });

  it('counts the day and evening down to midnight, where the calendar day turns over', () => {
    expect(msUntilDayLabelChanges(at('2026-08-09T21:00:00'))).toBe(3 * HOUR);
    expect(msUntilDayLabelChanges(at('2026-08-09T05:00:00'))).toBe(19 * HOUR);
  });

  it('never asks for a timer of zero on the boundary itself', () => {
    expect(msUntilDayLabelChanges(at('2026-08-10T00:00:00'))).toBeGreaterThan(0);
  });
});
