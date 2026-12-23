import {
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { prewarmTopTokens } from "../useSwapTopTokensPrewarm";
import * as Trending from "popup/helpers/trendingAssets";
import * as Cache from "popup/helpers/swapPopularTokensCache";

const tokens = [
  { code: "AQUA", issuer: "GBNZ", domain: null, volume7d: 5 },
] as any;

describe("prewarmTopTokens", () => {
  afterEach(() => vi.restoreAllMocks());

  it("fetches + persists + caches on mainnet when the disk cache is cold", async () => {
    vi.spyOn(Cache, "getPersistedPopularTokens").mockResolvedValue(null);
    const setSpy = vi
      .spyOn(Cache, "setPersistedPopularTokens")
      .mockResolvedValue();
    const fetchSpy = vi
      .spyOn(Trending, "fetchTrendingAssets")
      .mockResolvedValue(tokens);
    const dispatch = vi.fn();

    await prewarmTopTokens({
      networkDetails: MAINNET_NETWORK_DETAILS,
      dispatch: dispatch as any,
    });

    expect(fetchSpy).toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalled();
    expect(setSpy).toHaveBeenCalledWith(
      MAINNET_NETWORK_DETAILS.network,
      tokens,
    );
  });

  it("does nothing on testnet", async () => {
    const fetchSpy = vi.spyOn(Trending, "fetchTrendingAssets");
    const dispatch = vi.fn();

    await prewarmTopTokens({
      networkDetails: TESTNET_NETWORK_DETAILS,
      dispatch: dispatch as any,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("skips the network when the disk cache is already fresh", async () => {
    vi.spyOn(Cache, "getPersistedPopularTokens").mockResolvedValue(tokens);
    const fetchSpy = vi.spyOn(Trending, "fetchTrendingAssets");
    const dispatch = vi.fn();

    await prewarmTopTokens({
      networkDetails: MAINNET_NETWORK_DETAILS,
      dispatch: dispatch as any,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does not persist when the fetch returns nothing", async () => {
    vi.spyOn(Cache, "getPersistedPopularTokens").mockResolvedValue(null);
    const setSpy = vi
      .spyOn(Cache, "setPersistedPopularTokens")
      .mockResolvedValue();
    vi.spyOn(Trending, "fetchTrendingAssets").mockResolvedValue([]);
    const dispatch = vi.fn();

    await prewarmTopTokens({
      networkDetails: MAINNET_NETWORK_DETAILS,
      dispatch: dispatch as any,
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();
  });

  it("swallows fetch errors (best-effort)", async () => {
    vi.spyOn(Cache, "getPersistedPopularTokens").mockResolvedValue(null);
    vi.spyOn(Trending, "fetchTrendingAssets").mockRejectedValue(
      new Error("network down"),
    );
    const dispatch = vi.fn();

    await expect(
      prewarmTopTokens({
        networkDetails: MAINNET_NETWORK_DETAILS,
        dispatch: dispatch as any,
      }),
    ).resolves.toBeUndefined();
    expect(dispatch).not.toHaveBeenCalled();
  });
});
