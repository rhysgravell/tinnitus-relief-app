import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Pressable } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import SleepScreen from '../../app/(tabs)/sleep';
import { usePlayback } from '../../context/PlaybackContext';
import { SettingsProvider, useSettings } from '../../context/SettingsContext';
import { SoundStateProvider } from '../../context/SoundStateContext';
import * as reminders from '../../store/reminders';
import * as sessions from '../../store/sessions';
import * as settings from '../../store/settings';
import * as soundState from '../../store/soundState';
import { DEFAULT_SETTINGS } from '../../store/settings';
import { DEFAULT_SOUND_STATE } from '../../store/soundState';
import type { Session } from '../../store/sessions';

// This test lives outside `app/` on purpose — Expo Router bundles every file under the app
// directory as a route. See the guard in ./routes.test.ts.

// The playback provider pulls in expo-audio and a player this screen never drives. Sleep
// only asks it one question — whether a sound is playing underneath the breathing sheet.
jest.mock('../../context/PlaybackContext', () => ({
  usePlayback: jest.fn(),
}));

jest.mock('expo-router', () => ({
  useRouter: jest.fn(),
  // The real hook needs a navigator; running the effect once matches a first focus.
  useFocusEffect: jest.fn(),
}));

const push = jest.fn();

/** What the provider reports. Only the two fields the screen reads are needed. */
function playback(state: { playing: boolean; silent?: boolean }) {
  jest
    .mocked(usePlayback)
    .mockReturnValue({ silent: false, ...state } as ReturnType<typeof usePlayback>);
}

const lastSession: Session = {
  soundId: 'evening-forest',
  endedAt: new Date().toISOString(),
  durationMinutes: 30,
  timerMinutes: 45,
};

/** Several reads land on mount — settings, the last session, the provider. */
async function renderScreen() {
  const rendered = render(
    <SettingsProvider>
      <SoundStateProvider>
        <SleepScreen />
      </SoundStateProvider>
    </SettingsProvider>
  );
  await act(async () => {});
  return rendered;
}

function reminder() {
  return screen.getByRole('switch');
}

/**
 * The Settings screen, as far as this test is concerned: something else under the same
 * provider that changes a setting Sleep is showing.
 */
function ChangeDefaultTimer() {
  const { update } = useSettings();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="change the default timer"
      onPress={() => update({ defaultTimerMinutes: 15 })}
    />
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useRouter).mockReturnValue({ push } as unknown as ReturnType<typeof useRouter>);
  jest.mocked(useFocusEffect).mockImplementation((effect) => {
    // Calling a hook here is legal: the mock stands in for a hook, so it runs during a
    // component's render.
    useEffect(() => effect(), [effect]);
  });

  playback({ playing: false });
  jest.spyOn(settings, 'getSettings').mockResolvedValue(DEFAULT_SETTINGS);
  jest.spyOn(settings, 'updateSettings').mockResolvedValue(DEFAULT_SETTINGS);
  jest.spyOn(sessions, 'getLastSession').mockResolvedValue(null);
  jest.spyOn(soundState, 'getSoundStates').mockResolvedValue({});
  jest.spyOn(soundState, 'migrateFavourites').mockResolvedValue(undefined);
  jest.spyOn(reminders, 'scheduleReminder').mockResolvedValue('scheduled');
  jest.spyOn(reminders, 'cancelReminder').mockResolvedValue(undefined);
  // The hook checks a stored-on reminder against the OS as it mounts. That check is its
  // own test's business; here it agrees, so these screens see what they were given.
  jest.spyOn(reminders, 'reminderState').mockResolvedValue('scheduled');
});

describe('Sleep screen', () => {
  it('holds the card back until everything it states has been read', async () => {
    // "Wind-down at " with nothing after it, and a length that changed as the default
    // timer landed, are both worse than a card that appears a moment later.
    jest.mocked(settings.getSettings).mockReturnValue(new Promise(() => {}));
    await renderScreen();

    expect(screen.queryByTestId('tonight-card')).toBeNull();
    // The routine is static copy, so it is there from the first frame.
    expect(screen.getByText('Dim the lights')).toBeTruthy();
  });

  it('holds the card back until last night\'s session has been read', async () => {
    // Shown early, the card names a fallback sound and then swaps it for last night's.
    jest.mocked(sessions.getLastSession).mockReturnValue(new Promise(() => {}));
    await renderScreen();
    expect(screen.queryByTestId('tonight-card')).toBeNull();
  });

  it('holds the card back until the saved sounds have been read', async () => {
    // With no session to go on, the saved sound the user reaches for most is the answer —
    // so the first playable sound must not stand in for it while the read is in the air.
    jest.mocked(soundState.getSoundStates).mockReturnValue(new Promise(() => {}));
    await renderScreen();
    expect(screen.queryByTestId('tonight-card')).toBeNull();
  });

  it('opens with the screen title and what it is for', async () => {
    await renderScreen();
    expect(screen.getByRole('heading', { name: 'Sleep' })).toBeTruthy();
    expect(screen.getByText('Wind down for the night')).toBeTruthy();
  });

  it('leads with tonight, at the stored time', async () => {
    await renderScreen();
    expect(screen.getByText('Wind-down at 22:30')).toBeTruthy();
  });

  it('names what tonight will play and for how long', async () => {
    jest.mocked(sessions.getLastSession).mockResolvedValue(lastSession);
    await renderScreen();
    expect(screen.getByText('45 min · Evening Forest')).toBeTruthy();
  });

  it('offers something to play for a user with no history at all', async () => {
    await renderScreen();
    expect(screen.getByText(/^45 min · /)).toBeTruthy();
  });

  it('takes the length from the default timer rather than from last night', async () => {
    // The session has not started, so it will open on the default.
    jest.mocked(settings.getSettings).mockResolvedValue({
      ...DEFAULT_SETTINGS,
      defaultTimerMinutes: 15,
    });
    jest.mocked(sessions.getLastSession).mockResolvedValue(lastSession);
    await renderScreen();

    expect(screen.getByText('15 min · Evening Forest')).toBeTruthy();
  });

  it('takes the settings from the provider rather than reading them again', async () => {
    // This screen is a tab, so it is mounted once and kept. Its own read would be the one
    // it was still showing hours later. The second read here is `useReminder`, which keeps
    // its own because it owns a two-way sync with the OS as well as the stored value.
    await renderScreen();
    expect(settings.getSettings).toHaveBeenCalledTimes(2);
  });

  it('follows a default timer changed elsewhere without waiting for a relaunch', async () => {
    jest.mocked(sessions.getLastSession).mockResolvedValue(lastSession);
    render(
      <SettingsProvider>
        <SoundStateProvider>
          <SleepScreen />
          <ChangeDefaultTimer />
        </SoundStateProvider>
      </SettingsProvider>
    );
    await act(async () => {});
    expect(screen.getByText('45 min · Evening Forest')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'change the default timer' }));
    });
    expect(screen.getByText('15 min · Evening Forest')).toBeTruthy();
  });

  it('follows a wind-down changed in Settings once it is back in view', async () => {
    // Settings sets the same reminder through its own copy of the hook, and Sleep stays
    // mounted underneath, so coming back to this tab is the moment to look again.
    const focusEffects = new Set<() => void>();
    jest.mocked(useFocusEffect).mockImplementation((effect) => {
      focusEffects.add(effect as () => void);
      useEffect(() => effect(), [effect]);
    });
    await renderScreen();
    expect(screen.getByText('Wind-down at 22:30')).toBeTruthy();
    expect(reminder().props.accessibilityState).toMatchObject({ checked: false });

    jest.mocked(settings.getSettings).mockResolvedValue({
      ...DEFAULT_SETTINGS,
      windDownEnabled: true,
      windDownTime: '21:00',
    });
    await act(async () => {
      focusEffects.forEach((effect) => effect());
    });

    expect(screen.getByText('Wind-down at 21:00')).toBeTruthy();
    expect(reminder().props.accessibilityState).toMatchObject({ checked: true });
  });

  it('starts tonight from the card', async () => {
    jest.mocked(sessions.getLastSession).mockResolvedValue(lastSession);
    await renderScreen();

    fireEvent.press(screen.getByRole('button', { name: 'Start now' }));
    expect(push).toHaveBeenCalledWith({
      pathname: '/session',
      params: { soundId: 'evening-forest' },
    });
  });

  it('opens with the reminder off until it has been asked for', async () => {
    await renderScreen();
    expect(reminder().props.accessibilityState).toMatchObject({ checked: false });
  });

  it('schedules the reminder when it is switched on', async () => {
    await renderScreen();
    await act(async () => {
      fireEvent(reminder(), 'valueChange', true);
    });

    expect(reminders.scheduleReminder).toHaveBeenCalledWith('windDown', { hour: 22, minute: 30 });
    expect(reminder().props.accessibilityState).toMatchObject({ checked: true });
  });

  it('cancels it again when it is switched off', async () => {
    jest
      .mocked(settings.getSettings)
      .mockResolvedValue({ ...DEFAULT_SETTINGS, windDownEnabled: true });
    await renderScreen();
    expect(reminder().props.accessibilityState).toMatchObject({ checked: true });

    await act(async () => {
      fireEvent(reminder(), 'valueChange', false);
    });
    expect(reminders.cancelReminder).toHaveBeenCalledWith('windDown');
  });

  it('puts the switch back and says why when notifications are refused', async () => {
    jest.mocked(reminders.scheduleReminder).mockResolvedValue('denied');
    await renderScreen();

    await act(async () => {
      fireEvent(reminder(), 'valueChange', true);
    });

    expect(reminder().props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByText(/Notifications are off for this app/)).toBeTruthy();
  });

  it('lists the routine in order, numbered', async () => {
    await renderScreen();
    expect(screen.getByText('Dim the lights')).toBeTruthy();
    expect(screen.getByText('Put the screens down')).toBeTruthy();
    expect(screen.getByText('Slow breathing · 4 min')).toBeTruthy();
    expect(screen.getByText('Cool, dark, quiet room')).toBeTruthy();

    for (const numeral of ['1', '2', '3', '4']) {
      expect(screen.getByText(numeral)).toBeTruthy();
    }
  });

  it('offers the one step the app can do itself, and only that one', async () => {
    await renderScreen();
    expect(screen.getByRole('button', { name: 'Start slow breathing' })).toBeTruthy();
    expect(screen.getAllByText('Start')).toHaveLength(1);
  });

  it('opens the guided breathing in place rather than navigating away', async () => {
    // The sound is playing from the session behind this; leaving would stop it.
    await renderScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Start slow breathing' }));

    expect(screen.getByText('Breathe in')).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it('promises the sound underneath only when one is playing', async () => {
    playback({ playing: true });
    await renderScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Start slow breathing' }));

    expect(screen.getByText(/Your sound keeps playing underneath/)).toBeTruthy();
  });

  it('says nothing about a sound when the routine is run on its own', async () => {
    // Nothing was ever opened, so there is no sound to keep playing — the breathing can be
    // started straight from this screen.
    await renderScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Start slow breathing' }));

    expect(screen.queryByText(/Your sound keeps playing underneath/)).toBeNull();
    expect(screen.getByText(/breathe at the pace it sets/)).toBeTruthy();
  });

  it('keeps the step that opens it as honest as the sheet itself', async () => {
    // The step read "with your sound still playing underneath" whatever was or was not
    // playing — the sheet's promise, made one screen earlier and never checked.
    await renderScreen();
    expect(screen.queryByText(/your sound still playing underneath/)).toBeNull();
    expect(screen.getByText('Guided, with a circle to set the pace.')).toBeTruthy();
  });

  it('lets the step promise the sound when there is one playing', async () => {
    playback({ playing: true });
    await renderScreen();

    expect(screen.getByText('Guided, with your sound still playing underneath.')).toBeTruthy();
  });

  it('makes no promise for a sound with no recording behind it', async () => {
    // `silent` is a player that was opened but has nothing to play, which is as good as
    // nothing underneath.
    playback({ playing: true, silent: true });
    await renderScreen();

    expect(screen.queryByText(/your sound still playing underneath/)).toBeNull();
  });

  it('shows what a saved sound is when there is no session to repeat', async () => {
    jest.mocked(soundState.getSoundStates).mockResolvedValue({
      'at-the-beach': { ...DEFAULT_SOUND_STATE, saved: true, sessionCount: 4 },
    });
    await renderScreen();

    expect(screen.getByText('45 min · At the Beach')).toBeTruthy();
  });
});
