import type { Mock } from "vitest";
import {
  getIsRpcHealthy,
  removeAllowListDomain,
  setAllowListDomain,
  verifySorobanRpcUrls,
} from "../account";
import {
  ALLOWLIST_ID,
  NETWORK_ID,
  NETWORKS_LIST_ID,
} from "constants/localStorageTypes";
import {
  DEFAULT_NETWORKS,
  FUTURENET_NETWORK_DETAILS,
  NETWORKS,
  NetworkDetails,
  SOROBAN_RPC_URLS,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { CUSTOM_NETWORK } from "@shared/helpers/stellar";
import type { DataStorageAccess } from "background/helpers/dataStorageAccess";
import { callBackendV2 } from "background/helpers/callBackendV2";

vi.mock("background/helpers/callBackendV2");

vi.mock("@shared/helpers/stellar", async () => {
  const actual = await vi.importActual<
    typeof import("@shared/helpers/stellar")
  >("@shared/helpers/stellar");
  return {
    ...actual,
    isCustomNetwork: vi.fn(),
  };
});

vi.mock("@sentry/browser", () => ({
  captureException: vi.fn(),
}));

describe("getIsRpcHealthy", async () => {
  const mockedCallBackendV2 = callBackendV2 as Mock;
  const mockIsCustomNetwork = (await import("@shared/helpers/stellar"))
    .isCustomNetwork as Mock;
  const mockCaptureException = (await import("@sentry/browser"))
    .captureException as Mock;

  const localStore: DataStorageAccess = {
    getItem: vi.fn(),
    setItem: vi.fn(),
    removeItem: vi.fn(),
    clear: vi.fn(),
  } as unknown as DataStorageAccess;

  const sessionStore = {} as any;

  beforeEach(() => {
    vi.resetAllMocks();
    (localStore.getItem as Mock).mockImplementation(async (key) => {
      if (key === NETWORK_ID) {
        return {
          ...DEFAULT_NETWORKS[1],
          network: "testnet",
          networkName: "Testnet",
        };
      }
      return undefined;
    });
  });

  it("returns true without calling callBackendV2 for custom networks", async () => {
    mockIsCustomNetwork.mockReturnValue(true);

    const result = await getIsRpcHealthy({ localStore, sessionStore });

    expect(result).toBe(true);
    expect(mockedCallBackendV2).not.toHaveBeenCalled();
  });

  it("routes rpc-health through callBackendV2 and returns true when healthy", async () => {
    mockIsCustomNetwork.mockReturnValue(false);
    mockedCallBackendV2.mockResolvedValue({
      status: 200,
      body: { status: "healthy" },
    });

    const result = await getIsRpcHealthy({ localStore, sessionStore });

    expect(mockedCallBackendV2).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "GET",
        path: expect.stringContaining("/rpc-health?network="),
        sessionStore,
        localStore,
        // rpc-health is never auth-gated — it must skip the JWT/keypair.
        skipAuth: true,
      }),
    );
    expect(result).toBe(true);
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it("returns false and captures when callBackendV2 returns non-200", async () => {
    mockIsCustomNetwork.mockReturnValue(false);
    mockedCallBackendV2.mockResolvedValue({
      status: 503,
      body: null,
    });

    const result = await getIsRpcHealthy({ localStore, sessionStore });

    expect(result).toBe(false);
    expect(mockCaptureException).toHaveBeenCalledWith(
      "Failed to load rpc health for Soroban",
    );
    expect(mockCaptureException).toHaveBeenCalledWith(
      "Soroban RPC is not healthy - unhealthy",
    );
  });

  it("returns false and captures when rpc health body indicates unhealthy", async () => {
    mockIsCustomNetwork.mockReturnValue(false);
    mockedCallBackendV2.mockResolvedValue({
      status: 200,
      body: { status: "unhealthy" },
    });

    const result = await getIsRpcHealthy({ localStore, sessionStore });

    expect(result).toBe(false);
    expect(mockCaptureException).toHaveBeenCalledWith(
      "Soroban RPC is not healthy - unhealthy",
    );
  });
});

describe("allowlist updates", () => {
  const PUBLIC_KEY = "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF";
  const networkDetails = { ...DEFAULT_NETWORKS[1], networkName: "Testnet" };

  // Yields between each read and write, so concurrent updates interleave
  // unless they're serialized.
  const makeSlowStore = (allowList: Record<string, unknown>) => {
    const data: Record<string, unknown> = { [ALLOWLIST_ID]: allowList };
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

    return {
      data,
      store: {
        getItem: async (key: string) => {
          await tick();
          return data[key];
        },
        setItem: async (key: string, value: unknown) => {
          await tick();
          data[key] = value;
        },
      } as unknown as DataStorageAccess,
    };
  };

  it("applies concurrent removals without losing either", async () => {
    const { data, store } = makeSlowStore({
      Testnet: { [PUBLIC_KEY]: ["a.com", "b.com", "c.com"] },
    });

    await Promise.all([
      removeAllowListDomain({
        publicKey: PUBLIC_KEY,
        networkName: "Testnet",
        domain: "a.com",
        localStore: store,
      }),
      removeAllowListDomain({
        publicKey: PUBLIC_KEY,
        networkName: "Testnet",
        domain: "b.com",
        localStore: store,
      }),
    ]);

    expect(data[ALLOWLIST_ID]).toEqual({
      Testnet: { [PUBLIC_KEY]: ["c.com"] },
    });
  });

  it("applies a concurrent removal and grant without losing either", async () => {
    const { data, store } = makeSlowStore({
      Testnet: { [PUBLIC_KEY]: ["a.com"] },
    });

    await Promise.all([
      removeAllowListDomain({
        publicKey: PUBLIC_KEY,
        networkName: "Testnet",
        domain: "a.com",
        localStore: store,
      }),
      setAllowListDomain({
        publicKey: PUBLIC_KEY,
        networkDetails,
        domain: "b.com",
        localStore: store,
      }),
    ]);

    expect(data[ALLOWLIST_ID]).toEqual({
      Testnet: { [PUBLIC_KEY]: ["b.com"] },
    });
  });

  it("runs the next update after a failed one", async () => {
    const { data, store } = makeSlowStore({
      Testnet: { [PUBLIC_KEY]: ["a.com"] },
    });
    const failingStore = {
      ...store,
      getItem: () => Promise.reject(new Error("storage failure")),
    } as unknown as DataStorageAccess;

    const failed = removeAllowListDomain({
      publicKey: PUBLIC_KEY,
      networkName: "Testnet",
      domain: "a.com",
      localStore: failingStore,
    });
    const succeeded = removeAllowListDomain({
      publicKey: PUBLIC_KEY,
      networkName: "Testnet",
      domain: "a.com",
      localStore: store,
    });

    await expect(failed).rejects.toThrow("storage failure");
    await succeeded;
    expect(data[ALLOWLIST_ID]).toEqual({ Testnet: { [PUBLIC_KEY]: [] } });
  });
});

describe("verifySorobanRpcUrls", () => {
  const customNetwork: NetworkDetails = {
    network: CUSTOM_NETWORK,
    networkName: "My custom network",
    networkUrl: "https://horizon.example.com",
    networkPassphrase: "Custom Network ; 2026",
    sorobanRpcUrl: "",
  };

  const makeLocalStore = (initial: Record<string, unknown>) => {
    const data: Record<string, unknown> = { ...initial };
    return {
      data,
      store: {
        getItem: vi.fn(async (key: string) => data[key]),
        setItem: vi.fn(async (key: string, value: unknown) => {
          data[key] = value;
        }),
        removeItem: vi.fn(),
        clear: vi.fn(),
      } as unknown as DataStorageAccess,
    };
  };

  it("leaves a blank custom network blank and fills a built-in network with its own RPC URL", async () => {
    const { data, store } = makeLocalStore({
      [NETWORK_ID]: TESTNET_NETWORK_DETAILS,
      [NETWORKS_LIST_ID]: [
        { ...FUTURENET_NETWORK_DETAILS, sorobanRpcUrl: undefined },
        { ...customNetwork },
      ],
    });

    await verifySorobanRpcUrls({ localStore: store });

    const list = data[NETWORKS_LIST_ID] as NetworkDetails[];
    expect(list[0].sorobanRpcUrl).toBe(SOROBAN_RPC_URLS[NETWORKS.FUTURENET]);
    expect(list[1].sorobanRpcUrl).toBe("");
    expect(list[1].sorobanRpcUrl).not.toBe(SOROBAN_RPC_URLS[NETWORKS.TESTNET]);
  });

  it("does not write the networks list when nothing changed", async () => {
    const { store } = makeLocalStore({
      [NETWORK_ID]: TESTNET_NETWORK_DETAILS,
      [NETWORKS_LIST_ID]: [...DEFAULT_NETWORKS, { ...customNetwork }],
    });

    await verifySorobanRpcUrls({ localStore: store });

    expect(store.setItem).not.toHaveBeenCalledWith(
      NETWORKS_LIST_ID,
      expect.anything(),
    );
  });
});
