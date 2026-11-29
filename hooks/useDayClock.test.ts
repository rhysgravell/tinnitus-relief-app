import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import type { AppStateStatus } from 'react-native';
import { useDayClock } from './useDayClock';
import { relativeDayLabel } from '../utils/time';

/** Local time, since the label reads the local clock. */
function at(iso: string) {
  return new Date(iso);
}

/** The app-state listeners the hook has registered, in place of the real subscription. */
let listeners: ((state: AppStateStatus) => void)[] = [];

function foreground() {
  act(() => listeners.forEach((listener) => listener('active')));
}

/**
 * Moves the clock on and lets any timer due in that stretch fire. Fake timers carry the
 * clock with them, so this must not also set the system time — that would count it twice.
 */
function advance(ms: number) {
  act(() => jest.advanceTimersByTime(ms));
}

beforeEach(() => {
  jest.useFakeTimers();

  listeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, handler) => {
    const listener = handler as (state: AppStateStatus) => void;
    listeners.push(listener);
    return {
      remove: () => {
        listeners = listeners.filter((entry) => entry !== listener);
      },
    } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const HOUR = 60 * 60 * 1000;

/** A session that finished at ten on Saturday night. */
const ENDED = at('2026-08-08T22:00:00');

describe('useDayClock', () => {
  it('opens on the time it is', () => {
    jest.setSystemTime(at('2026-08-08T22:30:00'));
    const { result } = renderHook(() => useDayClock());

    expect(result.current.getTime()).toBe(at('2026-08-08T22:30:00').getTime());
  });

  it('moves on at the turnover, without the screen being remounted', () => {
    // Sounds is a tab. It mounts once and is never taken down again.
    jest.setSystemTime(at('2026-08-09T04:30:00'));
    const { result } = renderHook(() => useDayClock());
    expect(relativeDayLabel(ENDED, result.current)).toBe('Earlier tonight');

    advance(HOUR);
    expect(relativeDayLabel(ENDED, result.current)).toBe('Last night');
  });

  it('reads the clock again on the way back into the app', () => {
    // Left on Sounds after Saturday's session and picked up on Sunday evening. The greeting
    // says "Good evening" both times, so nothing else on the screen would have moved.
    jest.setSystemTime(at('2026-08-08T22:30:00'));
    const { result } = renderHook(() => useDayClock());
    expect(relativeDayLabel(ENDED, result.current)).toBe('Earlier tonight');

    // Timers are not to be relied on while the app is away, so none fire here.
    jest.setSystemTime(at('2026-08-09T21:00:00'));
    foreground();

    expect(relativeDayLabel(ENDED, result.current)).toBe('Last night');
  });

  it('stops listening once the screen is gone', () => {
    jest.setSystemTime(at('2026-08-08T22:30:00'));
    const { unmount } = renderHook(() => useDayClock());
    unmount();

    expect(listeners).toHaveLength(0);
    expect(jest.getTimerCount()).toBe(0);
  });
});
