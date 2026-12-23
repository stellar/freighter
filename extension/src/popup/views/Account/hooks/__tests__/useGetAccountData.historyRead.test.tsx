import type { Mock } from "vitest";
import React from "react";
import { Provider } from "react-redux";
import { act, renderHook } from "@testing-library/react";
import { captureException } from "@sentry/browser";

import { MAINNET_NETWORK_DETAILS, NETWORKS } from "@shared/constants/stellar";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { AccountPositions } from "@shared/api/types/blend";
import { HorizonOperation } from "@shared/api/types";
import * as BlendHelpers from "@shared/api/helpers/blend";
import * as ApiInternal from "@shared/api/internal";
import { reducer as cacheReducer } from "popup/ducks/cache";
import {
  makeDummyStore,
  TEST_PUBLIC_KEY,
  TEST_REMOTE_CONFIG,
} from "popup/__testHelpers__";
import { AppDataType } from "helpers/hooks/useGetAppData";
import * as GetAppDataHooks from "helpers/hooks/useGetAppData";
import * as GetBalancesHooks from "helpers/hooks/useGetBalances";
import * as GetCollectiblesHooks from "helpers/hooks/useGetCollectibles";
import * as GetPositionsHooks from "helpers/hooks/useGetPositions";
import * as GetTokenPricesHooks from "helpers/hooks/useGetTokenPrices";

import { useGetAccountData } from "../useGetAccountData";

// The token screen's History re-read through the real History hook and
// client, with only the network stubbed. useGetAccountData.test mocks the
// History hook, so it can't see what the client makes of a failed read.

vi.mock("@sentry/browser", async () => ({
  ...(await vi.importActual<typeof import("@sentry/browser")>(
    "@sentry/browser",
  )),
  captureException: vi.fn(),
}));

const NO_POSITIONS: AccountPositions = {
  address: TEST_PUBLIC_KEY,
  totalValueUsd: null,
  netApy: null,
  positions: [],
  backstop: [],
};

const operation = (id: string, createdAt: string) =>
  ({ id, created_at: createdAt, type: "payment" }) as HorizonOperation;

const CACHED = operation("1", "2026-10-01T00:00:00Z");

const storeWithHistory = () =>
  makeDummyStore({
    remoteConfig: { ...TEST_REMOTE_CONFIG, positions_enabled: true },
    cache: {
      ...cacheReducer(undefined, { type: "init" }),
      historyData: { [NETWORKS.PUBLIC]: { [TEST_PUBLIC_KEY]: [CACHED] } },
    },
  });

const cachedHistory = (store: ReturnType<typeof makeDummyStore>) =>
  (store.getState() as any).cache.historyData[NETWORKS.PUBLIC][TEST_PUBLIC_KEY];

/** Home loaded, then a token's position screen opened. */
const openTokenScreen = async (store: ReturnType<typeof makeDummyStore>) => {
  const { result } = renderHook(
    () => useGetAccountData({ showHidden: false, includeIcons: false }),
    {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      ),
    },
  );
  await act(async () => {
    await result.current.fetchData({ useAppDataCache: false });
  });
  await act(async () => {
    await result.current.refreshPositionData();
  });
};

describe("useGetAccountData: the token screen's History re-read", () => {
  beforeEach(() => {
    vi.spyOn(GetAppDataHooks, "useGetAppData").mockReturnValue({
      state: {} as any,
      fetchData: () =>
        Promise.resolve({
          type: AppDataType.RESOLVED,
          account: {
            publicKey: TEST_PUBLIC_KEY,
            applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          },
          settings: { networkDetails: MAINNET_NETWORK_DETAILS, allowList: {} },
        }) as any,
    } as any);
    vi.spyOn(GetBalancesHooks, "useGetBalances").mockReturnValue({
      state: {} as any,
      fetchData: () =>
        Promise.resolve({ balances: [], isFunded: true, subentryCount: 1 }),
    } as any);
    vi.spyOn(GetCollectiblesHooks, "useGetCollectibles").mockReturnValue({
      state: {} as any,
      fetchData: () => Promise.resolve({ collections: [] }),
    } as any);
    vi.spyOn(GetPositionsHooks, "useGetPositions").mockReturnValue({
      state: {} as any,
      fetchData: () => Promise.resolve(NO_POSITIONS),
    } as any);
    vi.spyOn(GetTokenPricesHooks, "useGetTokenPrices").mockReturnValue({
      state: {} as any,
      fetchData: () => Promise.resolve({ tokenPrices: {} }),
    } as any);
    vi.spyOn(BlendHelpers, "getBlendPools").mockResolvedValue([]);
    vi.spyOn(BlendHelpers, "getBlendEarnOptions").mockResolvedValue([]);
    vi.spyOn(ApiInternal, "loadBackendSettings").mockResolvedValue({
      isSorobanPublicEnabled: true,
      isRpcHealthy: true,
      userNotification: { enabled: false, message: "" },
    } as any);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (captureException as Mock).mockClear();
  });

  it("keeps the History it has, and reports, when the read fails", async () => {
    const store = storeWithHistory();
    vi.spyOn(global, "fetch").mockRejectedValue(
      new TypeError("Failed to fetch"),
    );

    await openTokenScreen(store);

    expect(cachedHistory(store)).toEqual([CACHED]);
    expect(captureException).toHaveBeenCalledWith(
      expect.stringContaining("Error refreshing History on Account"),
    );
  });

  it("saves the fresh History, newest first, when the read succeeds", async () => {
    const store = storeWithHistory();
    const newer = operation("2", "2026-10-02T00:00:00Z");
    vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([CACHED, newer]),
    } as unknown as Response);

    await openTokenScreen(store);

    expect(cachedHistory(store)).toEqual([newer, CACHED]);
    expect(captureException).not.toHaveBeenCalledWith(
      expect.stringContaining("activity"),
    );
  });
});
