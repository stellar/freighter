import { TimeoutError, withTimeout } from "../withTimeout";

describe("withTimeout", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("settles as the promise does when it beats the timer", async () => {
    await expect(
      withTimeout(Promise.resolve("done"), 100, "read"),
    ).resolves.toBe("done");
    await expect(
      withTimeout(Promise.reject(new Error("boom")), 100, "read"),
    ).rejects.toThrow("boom");
    // Neither left its timer running.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects with a TimeoutError naming the work when the timer wins", async () => {
    const result = withTimeout(
      new Promise(() => undefined),
      100,
      "Earn transaction read",
    );
    vi.advanceTimersByTime(100);

    await expect(result).rejects.toBeInstanceOf(TimeoutError);
    await expect(result).rejects.toThrow(
      "Earn transaction read timed out after 100ms",
    );
  });

  it("waits the whole time before giving up", async () => {
    const onSettled = vi.fn();
    withTimeout(new Promise(() => undefined), 100, "read").catch(onSettled);

    await vi.advanceTimersByTimeAsync(99);
    expect(onSettled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onSettled).toHaveBeenCalled();
  });
});
