import React from "react";
import { Provider } from "react-redux";
import { renderHook, act, waitFor } from "@testing-library/react";

import {
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { ROUTES } from "popup/constants/routes";
import { makeDummyStore, TEST_PUBLIC_KEY } from "popup/__testHelpers__";

import * as GetAppDataHooks from "helpers/hooks/useGetAppData";
import * as ApiInternal from "@shared/api/internal";

import { useGetAccountData } from "../useGetAccountData";

const OTHER_PUBLIC_KEY =
  "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2";

const ALLOW_LIST = {
  [MAINNET_NETWORK_DETAILS.networkName]: {
    [TEST_PUBLIC_KEY]: ["https://dapp.example"],
  },
};

const resolvedAppData = (publicKey = TEST_PUBLIC_KEY) => ({
  type: AppDataType.RESOLVED,
  account: {
    publicKey,
    applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
  },
  settings: {
    networkDetails: MAINNET_NETWORK_DETAILS,
    allowList: ALLOW_LIST,
  },
});

const BACKEND_SETTINGS = {
  isSorobanPublicEnabled: true,
  isRpcHealthy: true,
  userNotification: { enabled: true, message: "Note this" },
};

/** A promise the test settles when it chooses. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((onResolve) => {
    resolve = onResolve;
  });
  return { promise, resolve };
}

const mockFetchAppData = jest.fn();
let calls: string[];

const renderShell = (store = makeDummyStore({})) =>
  renderHook(() => useGetAccountData(), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    ),
  });

describe("useGetAccountData", () => {
  let balancesSpy: jest.SpyInstance;
  let backendSettingsSpy: jest.SpyInstance;
  let makeActiveSpy: jest.SpyInstance;

  beforeEach(() => {
    calls = [];
    mockFetchAppData.mockReset().mockImplementation(() => {
      calls.push("fetchAppData");
      return Promise.resolve(resolvedAppData());
    });
    jest.spyOn(GetAppDataHooks, "useGetAppData").mockReturnValue({
      state: {} as any,
      fetchData: mockFetchAppData,
    } as any);
    balancesSpy = jest.spyOn(ApiInternal, "getAccountBalances");
    backendSettingsSpy = jest
      .spyOn(ApiInternal, "loadBackendSettings")
      .mockImplementation(() => {
        calls.push("loadBackendSettings");
        return Promise.resolve(BACKEND_SETTINGS);
      });
    makeActiveSpy = jest
      .spyOn(ApiInternal, "makeAccountActive")
      .mockImplementation(({ publicKey }) => {
        calls.push(`makeAccountActive:${publicKey}`);
        return Promise.resolve({
          publicKey,
          hasPrivateKey: true,
          bipPath: "bip-path",
        });
      });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("resolves the shell without waiting for balances", async () => {
    const { result } = renderShell();

    await act(async () => {
      await result.current.fetchData({ useAppDataCache: false });
    });

    expect(result.current.state).toEqual({
      state: RequestState.SUCCESS,
      error: null,
      data: {
        type: AppDataType.RESOLVED,
        publicKey: TEST_PUBLIC_KEY,
        networkDetails: MAINNET_NETWORK_DETAILS,
        allowList: ALLOW_LIST,
        applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
        useCache: true,
      },
    });
    expect(mockFetchAppData).toHaveBeenCalledWith(false, false);
    expect(balancesSpy).not.toHaveBeenCalled();
  });

  it("re-routes as today", async () => {
    const reRoute = {
      type: AppDataType.REROUTE,
      routeTarget: ROUTES.unlockAccount,
      shouldOpenTab: false,
    };
    mockFetchAppData.mockResolvedValue(reRoute);
    const { result } = renderShell();

    let returned: unknown;
    await act(async () => {
      returned = await result.current.fetchData({ useAppDataCache: false });
    });

    expect(returned).toEqual(reRoute);
    expect(result.current.state.state).toBe(RequestState.SUCCESS);
    expect(result.current.state.data).toEqual(reRoute);
    expect(backendSettingsSpy).not.toHaveBeenCalled();
  });

  it("activates the account before reading app data on a switch, and marks the switch uncached", async () => {
    const store = makeDummyStore({
      auth: {
        publicKey: TEST_PUBLIC_KEY,
        allAccounts: [],
        applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
      },
    });
    const { result } = renderShell(store);
    await act(async () => {
      await result.current.fetchData({ useAppDataCache: false });
    });
    calls = [];
    const switchAppData = deferred<unknown>();
    mockFetchAppData.mockImplementation(() => {
      calls.push("fetchAppData");
      return switchAppData.promise;
    });

    let switched!: Promise<unknown>;
    act(() => {
      switched = result.current.fetchData({
        useAppDataCache: false,
        updatedAppData: { publicKey: OTHER_PUBLIC_KEY },
        shouldForceBalancesRefresh: true,
      });
    });
    // Home keeps the shell on screen, marked uncached before the account
    // changes in Redux.
    expect(result.current.state.state).toBe(RequestState.SUCCESS);
    expect((result.current.state.data as any).useCache).toBe(false);

    await waitFor(() => expect(calls).toContain("fetchAppData"));
    expect(store.getState().auth.publicKey).toBe(OTHER_PUBLIC_KEY);
    expect(result.current.state.state).toBe(RequestState.SUCCESS);

    await act(async () => {
      switchAppData.resolve(resolvedAppData(OTHER_PUBLIC_KEY));
      await switched;
    });

    expect(calls.slice(0, 2)).toEqual([
      `makeAccountActive:${OTHER_PUBLIC_KEY}`,
      "fetchAppData",
    ]);
    expect(result.current.state.data).toEqual(
      expect.objectContaining({
        publicKey: OTHER_PUBLIC_KEY,
        useCache: false,
      }),
    );
  });

  it("keeps the shell on screen when a switch fails", async () => {
    const { result } = renderShell();
    await act(async () => {
      await result.current.fetchData({ useAppDataCache: false });
    });
    makeActiveSpy.mockRejectedValue("locked");

    let returned: unknown;
    await act(async () => {
      returned = await result.current.fetchData({
        useAppDataCache: false,
        updatedAppData: { publicKey: OTHER_PUBLIC_KEY },
        shouldForceBalancesRefresh: true,
      });
    });

    expect(returned).toBeInstanceOf(Error);
    expect(result.current.state.state).toBe(RequestState.SUCCESS);
    expect(result.current.state.data).toEqual(
      expect.objectContaining({ publicKey: TEST_PUBLIC_KEY }),
    );
    expect(mockFetchAppData).toHaveBeenCalledTimes(1);
  });

  it("saves backend settings after the shell", async () => {
    const store = makeDummyStore({});
    const backendSettings = deferred<typeof BACKEND_SETTINGS>();
    backendSettingsSpy.mockImplementation(() => {
      calls.push("loadBackendSettings");
      return backendSettings.promise;
    });
    const { result } = renderShell(store);

    await act(async () => {
      await result.current.fetchData({ useAppDataCache: false });
    });

    // The shell is on screen while the backend settings are still on their
    // way.
    expect(result.current.state.state).toBe(RequestState.SUCCESS);
    expect(calls).toEqual(["fetchAppData", "loadBackendSettings"]);

    await act(async () => {
      backendSettings.resolve(BACKEND_SETTINGS);
    });

    expect(store.getState().settings.userNotification).toEqual(
      BACKEND_SETTINGS.userNotification,
    );
  });

  it("keeps the shell's cache choice when the app data is read again", async () => {
    mockFetchAppData.mockResolvedValue({
      ...resolvedAppData(),
      settings: {
        networkDetails: TESTNET_NETWORK_DETAILS,
        allowList: {},
      },
    });
    const { result } = renderShell();
    await act(async () => {
      await result.current.fetchData({ useAppDataCache: false });
    });

    await act(async () => {
      await result.current.refreshAppData();
    });

    expect(result.current.state.data).toEqual(
      expect.objectContaining({
        networkDetails: TESTNET_NETWORK_DETAILS,
        allowList: {},
        useCache: true,
      }),
    );
    expect(mockFetchAppData).toHaveBeenLastCalledWith(false);
  });
});
