import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import {
  DEFAULT_SOUND_STATE,
  afterSession,
  getSoundStates,
  migrateFavourites,
  recordSession as persistSession,
  toggleSaved as persistSaved,
} from '../store/soundState';
import type { SessionSetup, SoundState, SoundStates } from '../store/soundState';

type SoundStateContextValue = {
  /** Only sounds the user has touched appear here; the rest fall back to the defaults. */
  states: SoundStates;
  /** False until the first read from storage has landed. */
  ready: boolean;
  stateFor: (id: string) => SoundState;
  toggleSaved: (id: string) => Promise<void>;
  /** Remembers a finished session's volume and timer, and counts it. */
  recordSession: (id: string, setup: SessionSetup) => Promise<void>;
  /**
   * Re-reads storage, which is what puts right anything shown here whose write did not land.
   */
  refresh: () => Promise<void>;
};

const SoundStateContext = createContext<SoundStateContextValue | null>(null);

/**
 * Per-sound state — saved, last volume, last timer — shared across the screens that read
 * and write it. Sounds, Saved and Session all show the same star, so it cannot be loaded
 * per screen or a star tapped on one would be stale on the next.
 *
 * Provided at the root rather than inside the tab layout: Session is presented over the
 * tabs from the root stack, so a provider inside the tabs would not reach it.
 */
export function SoundStateProvider({ children }: { children: ReactNode }) {
  const [states, setStates] = useState<SoundStates>({});
  const [ready, setReady] = useState(false);
  /** `ready`, for the callbacks below, which are made once and would otherwise see false. */
  const readyRef = useRef(false);

  useEffect(() => {
    let active = true;
    // Favourites from before the redesign are folded in first, so a returning user's
    // saved list is already correct by the time anything reads it. Allowed to fail: it
    // writes, and a provider that never became ready would leave Saved empty and every
    // star on Sounds hollow. The old key survives a failure, so the next launch retries.
    migrateFavourites()
      .catch(() => {})
      .then(() => getSoundStates())
      .then((stored) => {
        if (!active) return;
        setStates(stored);
        readyRef.current = true;
        setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const stateFor = useCallback(
    (id: string) => ({ ...DEFAULT_SOUND_STATE, ...states[id] }),
    [states]
  );

  /** Changes whose write has not landed yet. Read by `refresh` — see below. */
  const writing = useRef(0);
  /** Every change ever made here, counted. Also read by `refresh` — see below. */
  const changes = useRef(0);

  const toggleSaved = useCallback(async (id: string) => {
    // Not before the first read has landed. Until then the star on screen is a guess, and
    // the read would land on top of the tap: the star going back to what it was in memory,
    // while on disk — where the flip is made from the stored value, not the guess — it had
    // moved. The stars are left enabled rather than disabled: on Sounds a disabled star
    // passes the touch to the card under it, and opening a session is not what was asked.
    if (!readyRef.current) return;
    // Flipped in memory first so the star answers the tap rather than the disk. The store
    // derives the same flip from the same stored value, so the two agree.
    setStates((current) => ({
      ...current,
      [id]: { ...DEFAULT_SOUND_STATE, ...current[id], saved: !current[id]?.saved },
    }));
    writing.current += 1;
    changes.current += 1;
    try {
      await persistSaved(id);
    } catch {
      // The star has already moved, and there is nothing useful to tell someone at 3am
      // about a write that did not land. It goes back on the next read, which is honest.
    } finally {
      writing.current -= 1;
    }
  }, []);

  const recordSession = useCallback(async (id: string, setup: SessionSetup) => {
    // In memory as well as on disk, because the next session opens from this copy. Written
    // to storage alone, a sound turned down and closed came back at its old volume when it
    // was opened again — louder, and at night.
    setStates((current) => ({
      ...current,
      [id]: afterSession({ ...DEFAULT_SOUND_STATE, ...current[id] }, setup),
    }));
    writing.current += 1;
    changes.current += 1;
    try {
      await persistSession(id, setup);
    } catch {
      // The sound has already been let go, so there is nobody to tell.
    } finally {
      writing.current -= 1;
    }
  }, []);

  const refresh = useCallback(async () => {
    const before = changes.current;
    const stored = await getSoundStates();
    // A star tapped while this read was in the air is not in what came back, and the tap
    // is the newer truth of the two — so the read is dropped rather than allowed to undo
    // it. Whatever it would have brought arrives on the next focus instead. The same goes
    // for a session recorded meanwhile.
    //
    // Two things to notice, not one. A write still in flight is the obvious case; a tap
    // whose write began and finished inside the read is the quiet one — nothing is in
    // flight by the time the read lands, but the value it carries was fetched before the
    // tap and would put the star back.
    if (writing.current > 0 || changes.current !== before) return;
    setStates(stored);
  }, []);

  const value = useMemo<SoundStateContextValue>(
    () => ({ states, ready, stateFor, toggleSaved, recordSession, refresh }),
    [states, ready, stateFor, toggleSaved, recordSession, refresh]
  );

  return <SoundStateContext.Provider value={value}>{children}</SoundStateContext.Provider>;
}

/**
 * Throws outside a provider rather than falling back to empty state: a screen that
 * silently failed to save would look like it worked and lose the tap.
 */
export function useSoundStates(): SoundStateContextValue {
  const value = useContext(SoundStateContext);
  if (!value) {
    throw new Error('useSoundStates must be used inside a SoundStateProvider');
  }
  return value;
}
