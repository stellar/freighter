import { TimeoutError, withTimeout } from "../withTimeout";

describe("withTimeout", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("settles as the promise does when it beats the timer", async () => {
    await expect(
      withTimeout(Promise.resolve("done"), 100, "read"),
    ).resolves.toBe("done");
    await expect(
      withTimeout(Promise.reject(new Error("boom")), 100, "read"),
    ).rejects.toThrow("boom");
    // Neither left its timer running.
    expect(jest.getTimerCount()).toBe(0);
  });

  it("rejects with a TimeoutError naming the work when the timer wins", async () => {
    const result = withTimeout(
      new Promise(() => undefined),
      100,
      "Earn transaction read",
    );
    jest.advanceTimersByTime(100);

    await expect(result).rejects.toBeInstanceOf(TimeoutError);
    await expect(result).rejects.toThrow(
      "Earn transaction read timed out after 100ms",
    );
  });

  it("waits the whole time before giving up", async () => {
    const onSettled = jest.fn();
    withTimeout(new Promise(() => undefined), 100, "read").catch(onSettled);

    await jest.advanceTimersByTimeAsync(99);
    expect(onSettled).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(onSettled).toHaveBeenCalled();
  });
});
