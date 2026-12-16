import { act, renderHook } from "@testing-library/react";
import { StrKey } from "stellar-sdk";

import {
  simulateStateChanges,
  SIMULATE_STATE_CHANGES_TIMEOUT_MS,
} from "@shared/api/helpers/simulateStateChanges";
import {
  SimulateStateChangesResult,
  SimulateStateChangesStatus,
  SimulationRejectionCode,
  StateChangeVariant,
  StateChangesViewState,
} from "@shared/api/types/state-changes";
import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { emitMetric } from "helpers/metrics";
import { METRIC_NAMES } from "popup/constants/metricsNames";

import { useSimulatedStateChanges } from "../useSimulatedStateChanges";

jest.mock("@shared/api/helpers/simulateStateChanges", () => ({
  SIMULATE_STATE_CHANGES_TIMEOUT_MS: 3000,
  simulateStateChanges: jest.fn(),
}));
jest.mock("helpers/metrics", () => ({ emitMetric: jest.fn() }));

const mockSimulate = simulateStateChanges as jest.Mock;
const mockTrack = emitMetric as jest.Mock;

const ACCOUNT = "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF";
const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 1));

const balanceRow = {
  variant: StateChangeVariant.BALANCE,
  type: "BALANCE",
  reason: "DEBIT",
  account_address: ACCOUNT,
  operation_index: 0,
  token_id: TOKEN,
  amount: "10000000",
};
const unknownRow = { ...balanceRow, variant: StateChangeVariant.UNKNOWN };
const call = { auth_entry_index: 0, path: [0], function: "transfer" };

const ok = (
  stateChanges: unknown[] = [balanceRow, unknownRow],
): SimulateStateChangesResult =>
  ({
    status: SimulateStateChangesStatus.OK,
    response: {
      latest_ledger: 1,
      state_changes: stateChanges,
      tokens: [{ token_id: TOKEN, code: "USDC", decimals: 7 }],
      calls_compared: true,
      calls_not_previewed: [call],
    },
  }) as SimulateStateChangesResult;

const deferred = () => {
  let resolve: (result: SimulateStateChangesResult) => void = () => {};
  const promise = new Promise<SimulateStateChangesResult>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const flush = () => act(async () => {});

const defaultProps = {
  transactionXdr: "AAAA" as string | undefined,
  authEntryXdr: undefined as string | undefined,
  accountAddress: ACCOUNT as string | undefined,
  networkDetails: MAINNET_NETWORK_DETAILS,
};

const render = (props: Partial<typeof defaultProps> = {}) =>
  renderHook(
    (hookProps: typeof defaultProps) => useSimulatedStateChanges(hookProps),
    {
      initialProps: { ...defaultProps, ...props },
    },
  );

describe("useSimulatedStateChanges", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  it("is loading until the result is in, then shows the rows", async () => {
    const pending = deferred();
    mockSimulate.mockReturnValue(pending.promise);

    const { result } = render();

    expect(result.current.state).toBe(StateChangesViewState.LOADING);
    expect(result.current.isLoading).toBe(true);
    expect(result.current.changes).toEqual([]);

    pending.resolve(ok());
    await flush();

    expect(result.current.state).toBe(StateChangesViewState.CHANGES);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.changes).toEqual([balanceRow]);
    expect(result.current.tokens.get(TOKEN)?.code).toBe("USDC");
    expect(result.current.callsCompared).toBe(true);
    expect(result.current.callsNotPreviewed).toEqual([call]);
  });

  it("sends a transaction with the account and network", async () => {
    mockSimulate.mockResolvedValue(ok());

    render();
    await flush();

    expect(mockSimulate).toHaveBeenCalledWith({
      transactionXdr: "AAAA",
      accountAddress: ACCOUNT,
      networkDetails: MAINNET_NETWORK_DETAILS,
      signal: expect.any(AbortSignal),
    });
  });

  it("simulates nothing when given both a transaction and an auth entry", async () => {
    mockSimulate.mockResolvedValue(ok());

    const { result } = render({ transactionXdr: "AAAA", authEntryXdr: "BBBB" });
    await flush();

    expect(mockSimulate).not.toHaveBeenCalled();
    expect(result.current.state).toBe(StateChangesViewState.UNAVAILABLE);
  });

  it("sends an auth entry as an auth entry", async () => {
    mockSimulate.mockResolvedValue(ok());

    render({ transactionXdr: undefined, authEntryXdr: "BBBB" });
    await flush();

    expect(mockSimulate.mock.calls[0][0]).toMatchObject({
      authEntryXdr: "BBBB",
    });
    expect(mockSimulate.mock.calls[0][0].transactionXdr).toBeUndefined();
    expect(mockTrack.mock.calls[0][1].request_type).toBe("auth_entry");
  });

  it.each([
    ["no rows", ok([unknownRow]), StateChangesViewState.NO_ROWS],
    [
      "a failed simulation",
      {
        status: SimulateStateChangesStatus.REJECTED,
        code: SimulationRejectionCode.SIMULATION_FAILED,
      },
      StateChangesViewState.MAY_FAIL,
    ],
    [
      "no answer",
      { status: SimulateStateChangesStatus.UNAVAILABLE },
      StateChangesViewState.UNAVAILABLE,
    ],
  ])("has no rows to show with %s", async (_name, simulated, state) => {
    mockSimulate.mockResolvedValue(simulated);

    const { result } = render();
    await flush();

    expect(result.current.state).toBe(state);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.changes).toEqual([]);
  });

  it("shows no rows when a token has no metadata", async () => {
    const result = ok();
    if (result.status === SimulateStateChangesStatus.OK) {
      result.response.tokens = [];
    }
    mockSimulate.mockResolvedValue(result);

    const hook = render();
    await flush();

    expect(hook.result.current.state).toBe(StateChangesViewState.UNAVAILABLE);
    expect(hook.result.current.changes).toEqual([]);
    expect(hook.result.current.callsNotPreviewed).toEqual([]);
  });

  it("is unavailable after the timeout and ignores a late answer", async () => {
    const pending = deferred();
    mockSimulate.mockReturnValue(pending.promise);

    const { result } = render();
    act(() => {
      jest.advanceTimersByTime(SIMULATE_STATE_CHANGES_TIMEOUT_MS - 1);
    });
    expect(result.current.isLoading).toBe(true);

    // The timeout settles a tick after its timer fires.
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current.state).toBe(StateChangesViewState.UNAVAILABLE);
    expect(result.current.isLoading).toBe(false);
    expect(mockSimulate.mock.calls[0][0].signal.aborted).toBe(true);

    pending.resolve(ok());
    await flush();

    expect(result.current.state).toBe(StateChangesViewState.UNAVAILABLE);
    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith(METRIC_NAMES.stateChangesSimulated, {
      request_type: "transaction",
      result: StateChangesViewState.UNAVAILABLE,
      timed_out: true,
      duration_ms: SIMULATE_STATE_CHANGES_TIMEOUT_MS,
    });
  });

  it("is unavailable when the call rejects", async () => {
    mockSimulate.mockRejectedValue(new Error("boom"));

    const { result } = render();
    await flush();

    expect(result.current.state).toBe(StateChangesViewState.UNAVAILABLE);
  });

  it("tracks the outcome once", async () => {
    mockSimulate.mockResolvedValue(ok());

    const { rerender } = render();
    await flush();
    rerender({ ...defaultProps });
    await flush();

    expect(mockSimulate).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith(METRIC_NAMES.stateChangesSimulated, {
      request_type: "transaction",
      result: StateChangesViewState.CHANGES,
      timed_out: false,
      duration_ms: 0,
    });
  });

  it("simulates again, from loading, when the request changes", async () => {
    mockSimulate.mockResolvedValue(ok());

    const { result, rerender } = render();
    await flush();
    expect(result.current.state).toBe(StateChangesViewState.CHANGES);

    const pending = deferred();
    mockSimulate.mockReturnValue(pending.promise);
    rerender({ ...defaultProps, transactionXdr: "CCCC" });

    expect(result.current.state).toBe(StateChangesViewState.LOADING);
    expect(result.current.changes).toEqual([]);
    expect(mockSimulate.mock.calls[0][0].signal.aborted).toBe(true);
    expect(mockSimulate).toHaveBeenCalledTimes(2);
  });

  it("aborts and stays quiet when it unmounts", async () => {
    const pending = deferred();
    mockSimulate.mockReturnValue(pending.promise);

    const { unmount } = render();
    unmount();
    pending.resolve(ok());
    await flush();
    act(() => {
      jest.advanceTimersByTime(SIMULATE_STATE_CHANGES_TIMEOUT_MS);
    });

    expect(mockSimulate.mock.calls[0][0].signal.aborted).toBe(true);
    expect(mockTrack).not.toHaveBeenCalled();
  });

  it.each([
    ["no request", { transactionXdr: undefined }],
    ["no account", { accountAddress: undefined }],
  ])("is unavailable, without a call, with %s", (_name, props) => {
    const { result } = render(props);

    expect(result.current.state).toBe(StateChangesViewState.UNAVAILABLE);
    expect(result.current.isLoading).toBe(false);
    expect(mockSimulate).not.toHaveBeenCalled();
  });
});
