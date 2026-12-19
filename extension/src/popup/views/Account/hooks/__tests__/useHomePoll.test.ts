import { act, renderHook } from "@testing-library/react";
import { captureException } from "@sentry/browser";

import { useHomePoll } from "../useHomePoll";

jest.mock("@sentry/browser", () => ({ captureException: jest.fn() }));

const INTERVAL = 15_000;

interface Props {
  pollKey: string | null;
  isEnabled: boolean;
  isOnline: boolean;
  read: (trigger: "poll" | "reconnect") => Promise<unknown>;
}

const setup = (overrides: Partial<Props> = {}) => {
  const read = jest.fn().mockResolvedValue(undefined);
  const initial: Props = {
    pollKey: "key-a",
    isEnabled: true,
    isOnline: true,
    read,
    ...overrides,
  };
  const hook = renderHook((props: Props) => useHomePoll(props), {
    initialProps: initial,
  });
  return { read, hook, initial };
};

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

describe("useHomePoll", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("reads every 15 s", () => {
    const { read } = setup();
    act(() => {
      jest.advanceTimersByTime(INTERVAL - 1);
    });
    expect(read).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith("poll");
  });

  it("keeps its timer through re-renders", () => {
    const { read, hook, initial } = setup();
    const newest = jest.fn().mockResolvedValue(undefined);
    act(() => {
      jest.advanceTimersByTime(5_000);
    });
    hook.rerender({ ...initial, read: jest.fn() });
    act(() => {
      jest.advanceTimersByTime(5_000);
    });
    hook.rerender({ ...initial, read: newest });
    act(() => {
      jest.advanceTimersByTime(5_000);
    });
    expect(read).not.toHaveBeenCalled();
    expect(newest).toHaveBeenCalledTimes(1);
  });

  it("skips a round while the previous read runs", async () => {
    const pending = deferred();
    const read = jest.fn().mockReturnValue(pending.promise);
    setup({ read });
    act(() => {
      jest.advanceTimersByTime(2 * INTERVAL);
    });
    expect(read).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.resolve();
    });
    act(() => {
      jest.advanceTimersByTime(INTERVAL);
    });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("skips while a tracked load runs", async () => {
    const { read, hook } = setup();
    const pending = deferred();
    act(() => {
      hook.result.current.track(pending.promise);
    });
    act(() => {
      jest.advanceTimersByTime(2 * INTERVAL);
    });
    expect(read).not.toHaveBeenCalled();
    await act(async () => {
      pending.resolve();
    });
    act(() => {
      jest.advanceTimersByTime(INTERVAL);
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  // A→B→A: the first visit's load for A is still running when the second
  // visit's load for A starts and settles. The key stays busy until the
  // first one settles too.
  it("holds a key's guard until each of its tracked reads has settled", async () => {
    const { read, hook, initial } = setup();
    const first = deferred();
    const second = deferred();
    act(() => {
      hook.result.current.track(first.promise);
    });
    hook.rerender({ ...initial, pollKey: "key-b" });
    hook.rerender(initial);
    act(() => {
      hook.result.current.track(second.promise);
    });
    await act(async () => {
      second.resolve();
    });
    act(() => {
      jest.advanceTimersByTime(INTERVAL);
    });
    expect(read).not.toHaveBeenCalled();

    await act(async () => {
      first.resolve();
    });
    act(() => {
      jest.advanceTimersByTime(INTERVAL);
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("skips rounds while offline", () => {
    const { read } = setup({ isOnline: false });
    act(() => {
      jest.advanceTimersByTime(3 * INTERVAL);
    });
    expect(read).not.toHaveBeenCalled();
  });

  it("reads once at once when the connection comes back", () => {
    const { read, hook, initial } = setup({ isOnline: false });
    hook.rerender({ ...initial, isOnline: true });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("passes 'reconnect' to the read it runs when the connection returns", () => {
    const { read, hook, initial } = setup({ isOnline: false });
    hook.rerender({ ...initial, isOnline: true });
    expect(read).toHaveBeenCalledWith("reconnect");
  });

  it("restarts on a new key and forgets the old key's in-flight read", () => {
    const pending = deferred();
    const read = jest.fn().mockReturnValue(pending.promise);
    const { hook, initial } = setup({ read });
    act(() => {
      jest.advanceTimersByTime(INTERVAL);
    });
    expect(read).toHaveBeenCalledTimes(1);

    hook.rerender({ ...initial, pollKey: "key-b" });
    act(() => {
      jest.advanceTimersByTime(INTERVAL - 1);
    });
    expect(read).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("never reads while disabled", () => {
    const { read, hook, initial } = setup({ isEnabled: false });
    act(() => {
      jest.advanceTimersByTime(3 * INTERVAL);
    });
    hook.rerender({ ...initial, isEnabled: false, isOnline: false });
    hook.rerender({ ...initial, isEnabled: false, isOnline: true });
    expect(read).not.toHaveBeenCalled();
  });

  it("stops on unmount", () => {
    const { read, hook } = setup();
    hook.unmount();
    act(() => {
      jest.advanceTimersByTime(3 * INTERVAL);
    });
    expect(read).not.toHaveBeenCalled();
  });

  it("reports a read that throws and still runs the next round", () => {
    const read = jest
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("boom");
      })
      .mockResolvedValue(undefined);
    setup({ read });
    act(() => {
      jest.advanceTimersByTime(INTERVAL);
    });
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(
      expect.stringContaining("boom"),
    );
    act(() => {
      jest.advanceTimersByTime(INTERVAL);
    });
    expect(read).toHaveBeenCalledTimes(2);
  });
});
