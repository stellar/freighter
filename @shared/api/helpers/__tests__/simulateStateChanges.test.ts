import { captureException } from "@sentry/browser";
import { Keypair, Networks, StrKey } from "stellar-sdk";

import {
  FUTURENET_NETWORK_DETAILS,
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { getNativeContractId } from "@shared/helpers/assetIdentity";

import { fetchBackendV2 } from "../fetchBackendV2";
import {
  simulateStateChanges,
  SIMULATE_STATE_CHANGES_REQUEST_TIMEOUT_MS,
} from "../simulateStateChanges";
import {
  getDisplayableStateChanges,
  getStateChangeTokens,
  getStateChangesViewState,
} from "../stateChanges";
import {
  SimulateStateChangesResult,
  SimulateStateChangesStatus,
  SimulationRejectionCode,
  StateChangeVariant,
  StateChangesViewState,
} from "../../types/state-changes";

jest.mock("../fetchBackendV2");
jest.mock("@sentry/browser", () => ({ captureException: jest.fn() }));

const mockFetch = fetchBackendV2 as jest.Mock;
const ok200 = (body: unknown) => ({ status: 200, body });

const ACCOUNT = Keypair.random().publicKey();
const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 1));

const base = {
  type: "BALANCE",
  reason: "DEBIT",
  account_address: ACCOUNT,
  operation_index: 0,
};

const balanceRow = {
  ...base,
  variant: "BalanceChange",
  token_id: TOKEN,
  amount: "1000000000",
};

const responseBody = (overrides: Record<string, unknown> = {}) => ({
  data: {
    latest_ledger: 123,
    state_changes: [balanceRow],
    tokens: [{ token_id: TOKEN, code: "USDC", decimals: 7 }],
    calls_compared: true,
    calls_not_previewed: [],
    ...overrides,
  },
});

const apiError = (status: number, body?: unknown) => ({ status, body });

const simulateTransaction = () =>
  simulateStateChanges({
    transactionXdr: "AAAA",
    accountAddress: ACCOUNT,
    networkDetails: MAINNET_NETWORK_DETAILS,
  });

describe("simulateStateChanges", () => {
  beforeEach(() => jest.clearAllMocks());

  it("posts a transaction with the network and a timeout", async () => {
    mockFetch.mockResolvedValue(ok200(responseBody()));

    await simulateTransaction();

    expect(mockFetch).toHaveBeenCalledWith({
      method: "POST",
      path: "/simulate-state-changes?network=PUBLIC",
      body: JSON.stringify({
        transaction_xdr: "AAAA",
        account_address: ACCOUNT,
      }),
      timeoutMs: SIMULATE_STATE_CHANGES_REQUEST_TIMEOUT_MS,
    });
  });

  it("posts an auth entry as auth_entry_xdr", async () => {
    mockFetch.mockResolvedValue(ok200(responseBody()));

    await simulateStateChanges({
      authEntryXdr: "BBBB",
      accountAddress: ACCOUNT,
      networkDetails: TESTNET_NETWORK_DETAILS,
    });

    const request = mockFetch.mock.calls[0][0];
    expect(JSON.parse(request.body)).toEqual({
      auth_entry_xdr: "BBBB",
      account_address: ACCOUNT,
    });
    expect(request.path).toBe("/simulate-state-changes?network=TESTNET");
  });

  it("returns the response", async () => {
    mockFetch.mockResolvedValue(ok200(responseBody()));

    const result = await simulateTransaction();

    expect(result).toEqual({
      status: SimulateStateChangesStatus.OK,
      response: {
        latest_ledger: 123,
        state_changes: [balanceRow],
        tokens: [{ token_id: TOKEN, code: "USDC", decimals: 7 }],
        calls_compared: true,
        calls_not_previewed: [],
      },
    });
  });

  it("keeps the calls not previewed", async () => {
    const call = {
      auth_entry_index: 0,
      contract_id: TOKEN,
      function: "transfer",
      path: [0],
      effect: {
        type: "TRANSFER",
        token_id: TOKEN,
        from: ACCOUNT,
        to: ACCOUNT,
        amount: "10",
      },
    };
    mockFetch.mockResolvedValue(
      ok200(responseBody({ calls_not_previewed: [call] })),
    );

    const result = await simulateTransaction();

    expect(result).toMatchObject({
      status: SimulateStateChangesStatus.OK,
      response: { calls_not_previewed: [call] },
    });
  });

  it("is unavailable when the response has no latest ledger", async () => {
    mockFetch.mockResolvedValue(
      ok200(responseBody({ latest_ledger: undefined })),
    );

    const result = await simulateTransaction();

    expect(result.status).toBe(SimulateStateChangesStatus.UNAVAILABLE);
  });

  it("does not call the backend on an unsupported network", async () => {
    const result = await simulateStateChanges({
      transactionXdr: "AAAA",
      accountAddress: ACCOUNT,
      networkDetails: FUTURENET_NETWORK_DETAILS,
    });

    expect(result).toEqual({ status: SimulateStateChangesStatus.UNAVAILABLE });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each(Object.values(SimulationRejectionCode))(
    "returns the rejection code %s",
    async (code) => {
      mockFetch.mockResolvedValue(
        apiError(422, { message: "no", statusCode: 422, extras: { code } }),
      );

      expect(await simulateTransaction()).toEqual({
        status: SimulateStateChangesStatus.REJECTED,
        code,
      });
    },
  );

  it.each([
    ["an unknown rejection code", apiError(422, { extras: { code: "NEW" } })],
    ["an error without a code", apiError(500, { message: "boom" })],
    ["no answer from the background", apiError(500, { error: "boom" })],
  ])("is unavailable on %s", async (_name, answer) => {
    mockFetch.mockResolvedValue(answer);

    expect(await simulateTransaction()).toEqual({
      status: SimulateStateChangesStatus.UNAVAILABLE,
    });
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it("is unavailable when the call throws", async () => {
    mockFetch.mockRejectedValue(new Error("boom"));

    expect(await simulateTransaction()).toEqual({
      status: SimulateStateChangesStatus.UNAVAILABLE,
    });
  });

  it("does not report a timeout that the call throws", async () => {
    mockFetch.mockRejectedValue(
      new Error("POST /simulate-state-changes timed out after 3000ms"),
    );

    expect(await simulateTransaction()).toEqual({
      status: SimulateStateChangesStatus.UNAVAILABLE,
    });
    expect(captureException).not.toHaveBeenCalled();
  });

  it.each([
    ["no data", {}],
    ["rows that are not a list", responseBody({ state_changes: {} })],
    ["a row that is not an object", responseBody({ state_changes: ["x"] })],
    ["no calls_compared", responseBody({ calls_compared: undefined })],
    ["calls that are not a list", responseBody({ calls_not_previewed: null })],
    [
      "a call without a path",
      responseBody({ calls_not_previewed: [{ function: "transfer" }] }),
    ],
    [
      "a call with a contract id that is not text",
      responseBody({ calls_not_previewed: [{ path: [], contract_id: 1 }] }),
    ],
    [
      "a call effect without a type",
      responseBody({
        calls_not_previewed: [{ path: [0], effect: { amount: "1" } }],
      }),
    ],
    [
      "a call effect with an amount that is not text",
      responseBody({
        calls_not_previewed: [
          { path: [0], effect: { type: "TRANSFER", amount: 1 } },
        ],
      }),
    ],
  ])("is unavailable on a response with %s", async (_name, body) => {
    mockFetch.mockResolvedValue(ok200(body));

    expect(await simulateTransaction()).toEqual({
      status: SimulateStateChangesStatus.UNAVAILABLE,
    });
  });

  it("sends nothing for a request that is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    const result = await simulateStateChanges({
      transactionXdr: "AAAA",
      accountAddress: ACCOUNT,
      networkDetails: MAINNET_NETWORK_DETAILS,
      signal: controller.signal,
    });

    expect(result).toEqual({ status: SimulateStateChangesStatus.UNAVAILABLE });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("drops an answer that arrives after the abort, without reporting", async () => {
    const controller = new AbortController();
    mockFetch.mockImplementation(async () => {
      controller.abort();

      return ok200(responseBody());
    });

    const result = await simulateStateChanges({
      transactionXdr: "AAAA",
      accountAddress: ACCOUNT,
      networkDetails: MAINNET_NETWORK_DETAILS,
      signal: controller.signal,
    });

    expect(result).toEqual({ status: SimulateStateChangesStatus.UNAVAILABLE });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("does not report an error that arrives after the abort", async () => {
    const controller = new AbortController();
    mockFetch.mockImplementation(async () => {
      controller.abort();
      throw new Error("The message port closed");
    });

    const result = await simulateStateChanges({
      transactionXdr: "AAAA",
      accountAddress: ACCOUNT,
      networkDetails: MAINNET_NETWORK_DETAILS,
      signal: controller.signal,
    });

    expect(result).toEqual({ status: SimulateStateChangesStatus.UNAVAILABLE });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("does not report a timeout", async () => {
    mockFetch.mockResolvedValue(
      apiError(500, {
        error: "POST /simulate-state-changes timed out after 3000ms",
      }),
    );

    expect(await simulateTransaction()).toEqual({
      status: SimulateStateChangesStatus.UNAVAILABLE,
    });
    expect(captureException).not.toHaveBeenCalled();
  });

  it.each([
    ["a variant it does not know", { ...base, variant: "ReserveChange" }],
    ["no variant", { ...base }],
    ["a missing field", { ...base, variant: "BalanceChange", amount: "1" }],
    ["a field of the wrong type", { ...balanceRow, amount: 1000000000 }],
    ["a prototype key as its variant", { ...base, variant: "constructor" }],
  ])("turns a row with %s into an Unknown row", async (_name, row) => {
    mockFetch.mockResolvedValue(
      ok200(responseBody({ state_changes: [row, balanceRow] })),
    );

    const result = await simulateTransaction();

    expect(result.status).toBe(SimulateStateChangesStatus.OK);
    if (result.status !== SimulateStateChangesStatus.OK) return;
    expect(result.response.state_changes).toEqual([
      { ...base, variant: StateChangeVariant.UNKNOWN },
      balanceRow,
    ]);
  });

  it("drops a token without usable decimals", async () => {
    mockFetch.mockResolvedValue(
      ok200(
        responseBody({
          tokens: [
            { token_id: TOKEN, decimals: "7" },
            { token_id: TOKEN, decimals: -1 },
            { token_id: TOKEN, decimals: 71 },
            { token_id: TOKEN, decimals: 4294967295 },
            { token_id: TOKEN, decimals: 7, symbol: 5 },
            { token_id: TOKEN, decimals: 70 },
          ],
        }),
      ),
    );

    const result = await simulateTransaction();

    if (result.status !== SimulateStateChangesStatus.OK) {
      throw new Error("expected a response");
    }
    expect(result.response.tokens).toEqual([
      { token_id: TOKEN, decimals: 7 },
      { token_id: TOKEN, decimals: 70 },
    ]);
  });
});

describe("getStateChangesViewState", () => {
  const ok = (
    stateChanges: unknown[],
    tokens: unknown[] = [{ token_id: TOKEN, decimals: 7 }],
  ): SimulateStateChangesResult =>
    ({
      status: SimulateStateChangesStatus.OK,
      response: {
        latest_ledger: 1,
        state_changes: stateChanges,
        tokens,
        calls_compared: true,
        calls_not_previewed: [],
      },
    }) as SimulateStateChangesResult;

  const unknownRow = { ...base, variant: StateChangeVariant.UNKNOWN };
  const createdRow = {
    ...base,
    variant: StateChangeVariant.ACCOUNT_CREATED,
    creator_address: ACCOUNT,
  };

  it("is changes when a row can be shown", () => {
    expect(
      getStateChangesViewState(ok([unknownRow, balanceRow]), Networks.PUBLIC),
    ).toBe(StateChangesViewState.CHANGES);
  });

  it.each([
    ["no rows", []],
    ["only rows that have no design", [unknownRow, createdRow]],
  ])("is noRows with %s", (_name, rows) => {
    expect(getStateChangesViewState(ok(rows), Networks.PUBLIC)).toBe(
      StateChangesViewState.NO_ROWS,
    );
  });

  const MAY_FAIL_CODES = [
    SimulationRejectionCode.SIMULATION_FAILED,
    SimulationRejectionCode.AUTH_ENTRY_INSUFFICIENT,
  ];

  it.each(MAY_FAIL_CODES)("is mayFail on %s", (code) => {
    expect(
      getStateChangesViewState(
        { status: SimulateStateChangesStatus.REJECTED, code },
        Networks.PUBLIC,
      ),
    ).toBe(StateChangesViewState.MAY_FAIL);
  });

  it.each(
    Object.values(SimulationRejectionCode).filter(
      (code) => !MAY_FAIL_CODES.includes(code),
    ),
  )("is unavailable on %s", (code) => {
    expect(
      getStateChangesViewState(
        { status: SimulateStateChangesStatus.REJECTED, code },
        Networks.PUBLIC,
      ),
    ).toBe(StateChangesViewState.UNAVAILABLE);
  });

  it("is unavailable when there is no answer", () => {
    expect(
      getStateChangesViewState(
        { status: SimulateStateChangesStatus.UNAVAILABLE },
        Networks.PUBLIC,
      ),
    ).toBe(StateChangesViewState.UNAVAILABLE);
  });

  const trustlineRow = {
    ...base,
    variant: StateChangeVariant.TRUSTLINE_REMOVED,
    token_id: TOKEN,
  };

  it.each([
    ["a balance row", balanceRow],
    ["a trustline row", trustlineRow],
  ])("is unavailable when %s has no token metadata", (_name, row) => {
    expect(getStateChangesViewState(ok([row], []), Networks.PUBLIC)).toBe(
      StateChangesViewState.UNAVAILABLE,
    );
  });

  it("ignores missing metadata for a row it does not show", () => {
    const hidden = { ...balanceRow, variant: StateChangeVariant.UNKNOWN };

    expect(getStateChangesViewState(ok([hidden], []), Networks.PUBLIC)).toBe(
      StateChangesViewState.NO_ROWS,
    );
  });

  it.each([Networks.PUBLIC, Networks.TESTNET])(
    "resolves XLM on %s without metadata from the backend",
    (network) => {
      const native = { contract: getNativeContractId(network) };
      const result = ok([{ ...balanceRow, token_id: native.contract }], []);
      if (result.status !== SimulateStateChangesStatus.OK) {
        throw new Error("expected a response");
      }

      expect(getStateChangesViewState(result, network)).toBe(
        StateChangesViewState.CHANGES,
      );
      expect(
        getStateChangeTokens(result.response, network).get(native.contract),
      ).toEqual({ token_id: native.contract, code: "XLM", decimals: 7 });
    },
  );

  it("prefers the backend's metadata for a token", () => {
    const result = ok([balanceRow], [{ token_id: TOKEN, decimals: 6 }]);
    if (result.status !== SimulateStateChangesStatus.OK) {
      throw new Error("expected a response");
    }

    expect(
      getStateChangeTokens(result.response, Networks.PUBLIC).get(TOKEN)
        ?.decimals,
    ).toBe(6);
  });

  it("keeps the backend's order for the rows it shows", () => {
    const result = ok([balanceRow, unknownRow, createdRow, balanceRow]);
    if (result.status !== SimulateStateChangesStatus.OK) {
      throw new Error("expected a response");
    }

    expect(getDisplayableStateChanges(result.response)).toEqual([
      balanceRow,
      balanceRow,
    ]);
  });
});
