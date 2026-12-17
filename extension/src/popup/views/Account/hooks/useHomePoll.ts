import { useCallback, useEffect, useRef } from "react";

import { HOME_POLL_INTERVAL_MS } from "popup/constants/home";

export type HomePollTrigger = "poll" | "reconnect";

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
  // Reads in flight, by key, so a late settle of an old key's read can't
  // clear the new key's guard.
  const inFlightRef = useRef(new Set<string>());
  const keyRef = useRef(pollKey);
  keyRef.current = pollKey;

  const track = useCallback((load: Promise<unknown>) => {
    const key = keyRef.current;
    if (key === null) {
      return;
    }
    inFlightRef.current.add(key);
    const release = () => inFlightRef.current.delete(key);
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
      } catch {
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
        run("poll");
      }
    }, intervalMs);
    return () => clearInterval(timer);
  }, [pollKey, isEnabled, intervalMs, run]);

  const wasOnlineRef = useRef(isOnline);
  useEffect(() => {
    const cameBack = isOnline && !wasOnlineRef.current;
    wasOnlineRef.current = isOnline;
    if (cameBack && isEnabled) {
      run("reconnect");
    }
  }, [isOnline, isEnabled, run]);

  return { track };
};
