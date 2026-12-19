import { useCallback, useEffect, useRef } from "react";
import { captureException } from "@sentry/browser";

import { HOME_POLL_INTERVAL_MS } from "popup/constants/home";

export enum HomePollTrigger {
  POLL = "poll",
  RECONNECT = "reconnect",
}

interface UseHomePollParams {
  /** A new key restarts the timer and forgets the old key's in-flight read. */
  pollKey: string | null;
  isEnabled: boolean;
  isOnline: boolean;
  intervalMs?: number;
  /** Held in a ref: a new identity restarts nothing. */
  read: (trigger: HomePollTrigger) => Promise<unknown>;
}

/**
 * Re-reads one Home section on an interval. A round is skipped while offline
 * or while a read for the same key is still running; when the connection
 * returns, one read runs at once.
 */
export const useHomePoll = ({
  pollKey,
  isEnabled,
  isOnline,
  intervalMs = HOME_POLL_INTERVAL_MS,
  read,
}: UseHomePollParams) => {
  const readRef = useRef(read);
  readRef.current = read;
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;
  // Reads in flight, counted by key: a key stays busy until each of its
  // reads has settled (after A→B→A, A's first load can still be running
  // when its second one settles), and a late settle of an old key's read
  // can't clear the new key's guard.
  const inFlightRef = useRef(new Map<string, number>());
  const keyRef = useRef(pollKey);
  keyRef.current = pollKey;

  const track = useCallback((load: Promise<unknown>) => {
    const key = keyRef.current;
    if (key === null) {
      return;
    }
    const inFlight = inFlightRef.current;
    inFlight.set(key, (inFlight.get(key) ?? 0) + 1);
    const release = () => {
      const left = (inFlight.get(key) ?? 1) - 1;
      if (left > 0) {
        inFlight.set(key, left);
      } else {
        inFlight.delete(key);
      }
    };
    load.then(release, release);
  }, []);

  const run = useCallback(
    (trigger: HomePollTrigger) => {
      const key = keyRef.current;
      if (key === null || inFlightRef.current.has(key)) {
        return;
      }
      let load: Promise<unknown>;
      try {
        load = Promise.resolve(readRef.current(trigger));
      } catch (error) {
        captureException(`Error starting a Home poll read - ${error}`);
        return;
      }
      track(load);
    },
    [track],
  );

  useEffect(() => {
    if (pollKey === null || !isEnabled) {
      return undefined;
    }
    const timer = setInterval(() => {
      if (isOnlineRef.current) {
        run(HomePollTrigger.POLL);
      }
    }, intervalMs);
    return () => clearInterval(timer);
  }, [pollKey, isEnabled, intervalMs, run]);

  const wasOnlineRef = useRef(isOnline);
  useEffect(() => {
    const hasCameBack = isOnline && !wasOnlineRef.current;
    wasOnlineRef.current = isOnline;
    if (hasCameBack && isEnabled) {
      run(HomePollTrigger.RECONNECT);
    }
  }, [isOnline, isEnabled, run]);

  return { track };
};
