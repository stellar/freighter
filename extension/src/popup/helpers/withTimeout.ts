/** What `withTimeout` rejects with once its time runs out. */
export class TimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} timed out after ${ms}ms`);
    this.name = "TimeoutError";
  }
}

/**
 * Settles as `promise` does, or rejects with a `TimeoutError` if `ms` pass
 * first, so a caller waiting on a request that never answers stops waiting.
 *
 * It doesn't cancel the work: for a request that takes no AbortSignal
 * (stellar-sdk's Horizon calls, for one), it only stops the wait, and a late
 * result or failure is dropped.
 */
export const withTimeout = <T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(label, ms)), ms);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};
