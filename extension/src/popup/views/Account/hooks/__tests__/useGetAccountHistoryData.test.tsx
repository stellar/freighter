import React from "react";
import { Provider } from "react-redux";
import { renderHook, act } from "@testing-library/react";

import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { makeDummyStore, TEST_PUBLIC_KEY } from "popup/__testHelpers__";

import { useGetAccountHistoryData } from "../useGetAccountHistoryData";

const OTHER_PUBLIC_KEY =
  "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2";

const mockFetchAppData = jest.fn();
const mockFetchHistory = jest.fn();

jest.mock("helpers/hooks/useGetAppData", () => ({
  ...jest.requireActual("helpers/hooks/useGetAppData"),
  useGetAppData: () => ({ state: {}, fetchData: mockFetchAppData }),
}));
jest.mock("helpers/hooks/useGetHistory", () => ({
  useGetHistory: () => ({ fetchData: mockFetchHistory }),
}));
jest.mock("helpers/hooks/useTokenDetails", () => ({
  useTokenDetails: () => ({ fetchData: jest.fn() }),
}));
// The operations come back keyed by the account they were read for.
jest.mock("popup/helpers/account", () => ({
  ...jest.requireActual("popup/helpers/account"),
  sortOperationsByAsset: ({ publicKey }: { publicKey: string }) =>
    Promise.resolve({ [publicKey]: [] }),
}));

const appDataFor = (publicKey: string) => ({
  type: AppDataType.RESOLVED,
  account: { publicKey },
  settings: { networkDetails: MAINNET_NETWORK_DETAILS },
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((onResolve) => {
    resolve = onResolve;
  });
  return { promise, resolve };
}

type ResolvedData = { operationsByAsset: Record<string, unknown> };

const balances = { balances: [], icons: {} } as any;

describe("useGetAccountHistoryData", () => {
  it("keeps the active account's operations when an earlier account's read lands late", async () => {
    const store = makeDummyStore({});
    const { result } = renderHook(() => useGetAccountHistoryData(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      ),
    });
    const historyA = deferred<unknown[]>();
    const historyB = deferred<unknown[]>();
    mockFetchAppData
      .mockResolvedValueOnce(appDataFor(TEST_PUBLIC_KEY))
      .mockResolvedValueOnce(appDataFor(OTHER_PUBLIC_KEY));
    mockFetchHistory
      .mockReturnValueOnce(historyA.promise)
      .mockReturnValueOnce(historyB.promise);

    let readA!: Promise<unknown>;
    let readB!: Promise<unknown>;
    act(() => {
      readA = result.current.fetchData({ balances });
    });
    act(() => {
      readB = result.current.fetchData({ balances });
    });
    await act(async () => {
      historyB.resolve([]);
      await readB;
    });
    expect(result.current.state.state).toBe(RequestState.SUCCESS);
    expect(
      Object.keys(
        (result.current.state.data as ResolvedData).operationsByAsset,
      ),
    ).toEqual([OTHER_PUBLIC_KEY]);

    await act(async () => {
      historyA.resolve([]);
      await readA;
    });
    expect(
      Object.keys(
        (result.current.state.data as ResolvedData).operationsByAsset,
      ),
    ).toEqual([OTHER_PUBLIC_KEY]);
  });
});
