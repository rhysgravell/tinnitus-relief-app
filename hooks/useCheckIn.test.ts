import { act, renderHook } from '@testing-library/react-native';
import { useCheckIn } from './useCheckIn';
import * as checkIns from '../store/checkIns';
import * as sessions from '../store/sessions';
import type { CheckIn } from '../store/checkIns';
import type { Session } from '../store/sessions';

/** Midday on 14 August 2026, the day every one of these tests is "today". */
const NOW = new Date(2026, 7, 14, 12, 0);

const yesterday: CheckIn = { date: '2026-08-13', loudness: 4, mood: 'tired' };
const logged: CheckIn = { date: '2026-08-14', loudness: 2, mood: 'calm' };

function history(entries: CheckIn[]) {
  jest.spyOn(checkIns, 'getCheckIns').mockResolvedValue(entries);
}

/** Sessions that ended at 10pm on each of the given dates. */
function ranOn(dates: string[]) {
  const log: Session[] = dates.map((date) => ({
    soundId: 'underwater',
    // Local rather than UTC: which night a session counts for is a local-clock question,
    // and a Z time would land on a different date depending on where the test is run.
    endedAt: new Date(`${date}T22:00:00`).toISOString(),
    durationMinutes: 30,
    timerMinutes: 45,
  }));
  jest.spyOn(sessions, 'getSessions').mockResolvedValue(log);
}

/** Mounts and does the read the screen's focus effect would do. */
async function setup() {
  const rendered = renderHook(() => useCheckIn());
  await act(async () => {
    await rendered.result.current.refresh();
  });
  expect(rendered.result.current.ready).toBe(true);
  return rendered;
}

beforeEach(() => {
  jest.restoreAllMocks();
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  history([]);
  ranOn([]);
  jest.spyOn(checkIns, 'saveCheckIn').mockImplementation(async (entry) => [entry]);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useCheckIn', () => {
  it('reads nothing until it is asked to', async () => {
    // The screen asks on focus, which is also its first read — so there is no mount read
    // for the focus one to race.
    const { result } = renderHook(() => useCheckIn());
    expect(result.current.ready).toBe(false);
    expect(result.current.draft).toEqual({ loudness: null, mood: null });
    expect(checkIns.getCheckIns).not.toHaveBeenCalled();
  });

  it('opens on an empty draft for a day with nothing logged', async () => {
    history([yesterday]);
    const { result } = await setup();

    expect(result.current.draft).toEqual({ loudness: null, mood: null });
    expect(result.current.status).toBe('incomplete');
  });

  it('opens on what was logged today rather than on a blank form', async () => {
    // Coming back to the screen should show the day as it stands, not ask again.
    history([yesterday, logged]);
    const { result } = await setup();

    expect(result.current.draft).toEqual({ loudness: 2, mood: 'calm' });
    expect(result.current.status).toBe('saved');
  });

  it('hands back the whole history for the trend', async () => {
    history([yesterday, logged]);
    const { result } = await setup();
    expect(result.current.entries).toEqual([yesterday, logged]);
  });

  it('is ready to save once both answers are in', async () => {
    const { result } = await setup();

    act(() => result.current.setLoudness(3));
    expect(result.current.status).toBe('incomplete');

    act(() => result.current.setMood('low'));
    expect(result.current.status).toBe('new');
  });

  it('writes the entry under today and keeps what came back', async () => {
    const { result } = await setup();

    act(() => result.current.setLoudness(3));
    act(() => result.current.setMood('low'));
    await act(async () => result.current.save());

    expect(checkIns.saveCheckIn).toHaveBeenCalledWith({
      date: '2026-08-14',
      loudness: 3,
      mood: 'low',
    });
    expect(result.current.status).toBe('saved');
    expect(result.current.entries).toEqual([{ date: '2026-08-14', loudness: 3, mood: 'low' }]);
  });

  it('keeps a save that lands while a refresh is still reading', async () => {
    // Back into the app, which re-reads, and the day logged before that read comes back.
    const { result } = await setup();
    let land: (entries: CheckIn[]) => void = () => {};
    jest
      .mocked(checkIns.getCheckIns)
      .mockReturnValueOnce(new Promise((resolve) => (land = resolve)));

    let reading: Promise<void> = Promise.resolve();
    act(() => {
      reading = result.current.refresh();
    });
    act(() => result.current.setLoudness(2));
    act(() => result.current.setMood('calm'));
    await act(async () => result.current.save());
    expect(result.current.status).toBe('saved');

    // The read was taken before the save, so it has no entry for today.
    await act(async () => {
      land([]);
      await reading;
    });
    expect(result.current.status).toBe('saved');
    expect(result.current.entries).toEqual([logged]);
  });

  it('goes back to changed as soon as an answer is edited again', async () => {
    history([logged]);
    const { result } = await setup();

    act(() => result.current.setLoudness(5));
    expect(result.current.status).toBe('changed');
  });

  it('refuses to write a half-answered day', async () => {
    const { result } = await setup();

    act(() => result.current.setLoudness(3));
    await act(async () => result.current.save());

    expect(checkIns.saveCheckIn).not.toHaveBeenCalled();
  });

  it('leaves an unsaved answer alone when the screen is returned to', async () => {
    const { result } = await setup();
    act(() => result.current.setMood('good'));

    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.draft.mood).toBe('good');
  });

  it('picks up an entry written elsewhere on the same day', async () => {
    const { result } = await setup();
    history([logged]);

    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.entries).toEqual([logged]);
  });

  it('starts a fresh day when the night turns over', async () => {
    // The screen can sit open all night. Last night's half-answer is not tonight's.
    history([logged]);
    const { result } = await setup();
    expect(result.current.draft).toEqual({ loudness: 2, mood: 'calm' });

    jest.setSystemTime(new Date(2026, 7, 15, 9, 0));
    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.draft).toEqual({ loudness: null, mood: null });
    expect(result.current.status).toBe('incomplete');
  });

  it('is still the same night at half past midnight', async () => {
    // Midnight is not the turnover: someone checking in at 00:30 is answering for the
    // night they have just had, and the answer they had half-given still stands.
    history([logged]);
    const { result } = await setup();

    jest.setSystemTime(new Date(2026, 7, 15, 0, 30));
    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.draft).toEqual({ loudness: 2, mood: 'calm' });
  });

  it('brings back the nights a session ran on', async () => {
    // The sentence under the chart is written from these and the check-ins together.
    ranOn(['2026-08-12', '2026-08-13']);
    const { result } = await setup();

    expect([...result.current.nights].sort()).toEqual(['2026-08-12', '2026-08-13']);
  });

  it('has no nights to correlate against before the read lands', async () => {
    ranOn(['2026-08-13']);
    const { result } = renderHook(() => useCheckIn());
    expect(result.current.nights.size).toBe(0);
    await act(async () => {});
  });

  it('reads the check-ins and the sessions in one go', async () => {
    // Two reads one after the other would write the caption on screen twice.
    await setup();
    expect(checkIns.getCheckIns).toHaveBeenCalledTimes(1);
    expect(sessions.getSessions).toHaveBeenCalledTimes(1);
  });

  it('files a check-in saved after midnight under the night it is about', async () => {
    // The session that ran at 11pm is filed under the 14th; a check-in typed at 00:30 has
    // to land on the same night, or the trend counts that night as one without a session.
    const { result } = await setup();
    act(() => result.current.setLoudness(3));
    act(() => result.current.setMood('low'));

    jest.setSystemTime(new Date(2026, 7, 15, 0, 30));
    await act(async () => result.current.save());

    expect(checkIns.saveCheckIn).toHaveBeenCalledWith({
      date: '2026-08-14',
      loudness: 3,
      mood: 'low',
    });
  });

  it('files a check-in saved after the turnover under the new night', async () => {
    const { result } = await setup();
    act(() => result.current.setLoudness(3));
    act(() => result.current.setMood('low'));

    jest.setSystemTime(new Date(2026, 7, 15, 9, 0));
    await act(async () => result.current.save());

    expect(checkIns.saveCheckIn).toHaveBeenCalledWith({
      date: '2026-08-15',
      loudness: 3,
      mood: 'low',
    });
  });
});
