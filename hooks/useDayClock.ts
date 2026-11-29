import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { msUntilDayLabelChanges } from '../utils/time';

/**
 * The time, for the resume card's "Earlier tonight" / "Last night", moved on whenever that
 * wording could change.
 *
 * Sounds is a tab: it mounts once and stays mounted, and the card only reads the clock when
 * the screen happens to redraw. Nothing else on the screen is guaranteed to change between
 * a session at ten on Saturday and the app being picked up at nine on Sunday — the greeting
 * says "Good evening" both times — so the card would go on calling last night "tonight".
 *
 * The same two triggers as `useGreeting`: a timer to the next turnover, for a screen left
 * open across one, and coming back into the app, which is the case that actually happens.
 */
export function useDayClock(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Re-armed from the clock each time, so a timer that fired late still lands right.
    const arm = () => {
      timer = setTimeout(() => {
        setNow(new Date());
        arm();
      }, msUntilDayLabelChanges(new Date()));
    };

    arm();
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNow(new Date());
    });
    return () => subscription.remove();
  }, []);

  return now;
}
