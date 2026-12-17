import BigNumber from "bignumber.js";

import { ApiTokenPrices } from "@shared/api/types";
import { AssetType } from "@shared/api/types/account-balance";
import { PoolPosition } from "@shared/api/types/blend";
import {
  HomeTotalPositionsPart,
  HomeTotalTokensPart,
  formatHomeTotal,
  getAccountRowLabel,
  getHomeTotal,
  getPositionsUsd,
  HomePartStatus,
  HomeTotalLook,
  HomeTotalReason,
} from "popup/helpers/homeTotal";

const XLM = {
  token: { type: "native", code: "XLM" },
  total: new BigNumber("1000"),
} as unknown as AssetType;
const UNPRICED = {
  token: {
    type: "credit_alphanum4",
    code: "JUNK",
    issuer: {
      key: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    },
  },
  total: new BigNumber("5"),
} as unknown as AssetType;

const PRICES: ApiTokenPrices = { native: { currentPrice: "0.79510" } };

const row = (usdValue: number | null) => ({ usdValue }) as never;
const pool = (overrides: Partial<PoolPosition> = {}): PoolPosition => ({
  protocol: "blend",
  id: "POOL1",
  name: "Pool",
  netUsd: 300,
  suppliedUsd: 642.22,
  borrowedUsd: 342.22,
  netApy: null,
  blend: { supply: [row(400), row(242.22)], borrow: [] },
  ...overrides,
});

const loadedTokens: HomeTotalTokensPart = {
  status: HomePartStatus.LOADED,
  balances: [XLM],
  isFunded: true,
  tokenPrices: PRICES,
};
const tokensLoading: HomeTotalTokensPart = {
  status: HomePartStatus.LOADING,
  balances: [],
  isFunded: null,
  tokenPrices: undefined,
};
const tokensFailed: HomeTotalTokensPart = {
  status: HomePartStatus.FAILED,
  balances: [],
  isFunded: null,
  tokenPrices: undefined,
};
const loadedPositions: HomeTotalPositionsPart = {
  status: HomePartStatus.LOADED,
  positions: [pool()],
  isUpdating: false,
};
const positionsLoading: HomeTotalPositionsPart = {
  status: HomePartStatus.LOADING,
  positions: [],
  isUpdating: false,
};
const positionsFailed: HomeTotalPositionsPart = {
  status: HomePartStatus.FAILED,
  positions: [],
  isUpdating: false,
};

const total = (
  overrides: {
    tokens?: HomeTotalTokensPart;
    positions?: HomeTotalPositionsPart;
    hasPriceFeed?: boolean;
    isWaitOver?: boolean;
  } = {},
) =>
  getHomeTotal({
    tokens: loadedTokens,
    positions: loadedPositions,
    hasPriceFeed: true,
    isWaitOver: true,
    ...overrides,
  });

const bn = (value: string) => new BigNumber(value);

describe("getHomeTotal: spec §5.4", () => {
  const unpricedPool = pool({ suppliedUsd: null, netUsd: null });
  const noPositions: HomeTotalPositionsPart = {
    ...loadedPositions,
    positions: [],
  };
  const notOffered: HomeTotalPositionsPart = {
    status: HomePartStatus.NOT_OFFERED,
    positions: [],
    isUpdating: false,
  };
  const unpricedTokens: HomeTotalTokensPart = {
    ...loadedTokens,
    tokenPrices: null,
  };
  const goodTotal = {
    look: "complete",
    totalUsd: bn("1437.32"),
    reasons: [],
  };

  it("Nothing in yet", () => {
    expect(
      total({ tokens: tokensLoading, positions: positionsLoading }),
    ).toEqual({ look: "loading", totalUsd: null, reasons: [] });
  });

  it("One in, other loading, within the wait", () => {
    expect(total({ positions: positionsLoading, isWaitOver: false })).toEqual({
      look: "loading",
      totalUsd: null,
      reasons: [],
    });
  });

  it("One in, other loading, past the wait", () => {
    expect(total({ positions: positionsLoading })).toEqual({
      look: "partialLoading",
      totalUsd: bn("795.1"),
      reasons: [HomeTotalReason.POSITIONS_LOADING],
    });
  });

  it("… mirror: positions in, tokens loading, past the wait", () => {
    expect(total({ tokens: tokensLoading })).toEqual({
      look: "partialLoading",
      totalUsd: bn("642.22"),
      reasons: [HomeTotalReason.TOKENS_LOADING],
    });
  });

  it("Everything in and priced", () => {
    const result = total();
    expect(result).toEqual(goodTotal);
    expect(formatHomeTotal(result)).toBe("$1,437.32");
  });

  it("Refreshing (poll, pull to refresh, return to Home)", () => {
    // Parts stay loaded while a refresh runs.
    expect(total()).toEqual(goodTotal);
  });

  it("Positions failed, nothing ever loaded", () => {
    expect(total({ positions: positionsFailed })).toEqual({
      look: "partial",
      totalUsd: bn("795.1"),
      reasons: [HomeTotalReason.POSITIONS_FAILED],
    });
  });

  it("… tokens not countable", () => {
    expect(
      total({ positions: positionsFailed, tokens: unpricedTokens }),
    ).toEqual({
      look: "unknown",
      totalUsd: null,
      reasons: [
        HomeTotalReason.POSITIONS_FAILED,
        HomeTotalReason.PRICES_FAILED,
      ],
    });
  });

  it("Positions refresh failed after a good load", () => {
    // The store keeps the positions loaded.
    expect(total()).toEqual(goodTotal);
  });

  it("Some or all positions unpriced", () => {
    expect(
      total({
        positions: {
          ...loadedPositions,
          positions: [pool(), { ...unpricedPool, id: "POOL2" }],
        },
      }),
    ).toEqual({
      look: "partial",
      totalUsd: bn("1437.32"),
      reasons: [HomeTotalReason.POSITIONS_UNPRICED],
    });
  });

  it("… a supply row unpriced, pool priced", () => {
    expect(
      total({
        positions: {
          ...loadedPositions,
          positions: [
            pool({ blend: { supply: [row(400), row(null)], borrow: [] } }),
          ],
        },
      }),
    ).toEqual({
      look: "partial",
      totalUsd: bn("1437.32"),
      reasons: [HomeTotalReason.POSITIONS_UNPRICED],
    });
  });

  it("… all pools unpriced", () => {
    expect(
      total({
        positions: {
          ...loadedPositions,
          positions: [unpricedPool, { ...unpricedPool, id: "POOL2" }],
        },
      }),
    ).toEqual({
      look: "partial",
      totalUsd: bn("795.1"),
      reasons: [HomeTotalReason.POSITIONS_UNPRICED],
    });
  });

  it("Token prices failed entirely", () => {
    expect(total({ tokens: unpricedTokens })).toEqual({
      look: "partial",
      totalUsd: bn("642.22"),
      reasons: [HomeTotalReason.PRICES_FAILED],
    });
  });

  it("… no priced positions", () => {
    expect(
      total({
        tokens: unpricedTokens,
        positions: { ...loadedPositions, positions: [unpricedPool] },
      }),
    ).toEqual({
      look: "unknown",
      totalUsd: null,
      reasons: [
        HomeTotalReason.POSITIONS_UNPRICED,
        HomeTotalReason.PRICES_FAILED,
      ],
    });
  });

  it("Tokens failed, nothing ever loaded", () => {
    expect(total({ tokens: tokensFailed })).toEqual({
      look: "partial",
      totalUsd: bn("642.22"),
      reasons: [HomeTotalReason.TOKENS_FAILED],
    });
  });

  it("… no positions", () => {
    expect(total({ tokens: tokensFailed, positions: noPositions })).toEqual({
      look: "unknown",
      totalUsd: null,
      reasons: [HomeTotalReason.TOKENS_FAILED],
    });
  });

  it("Token or price refresh failed after a good load", () => {
    // The last good tokens are kept.
    expect(total()).toEqual(goodTotal);
  });

  it("Tokens and positions both failed", () => {
    expect(total({ tokens: tokensFailed, positions: positionsFailed })).toEqual(
      {
        look: "unknown",
        totalUsd: null,
        reasons: [
          HomeTotalReason.POSITIONS_FAILED,
          HomeTotalReason.TOKENS_FAILED,
        ],
      },
    );
  });

  it("… prices instead of tokens", () => {
    // Positions failed and prices failed: both unknown reasons, no figure.
    expect(
      total({ tokens: unpricedTokens, positions: positionsFailed }),
    ).toEqual({
      look: "unknown",
      totalUsd: null,
      reasons: [
        HomeTotalReason.POSITIONS_FAILED,
        HomeTotalReason.PRICES_FAILED,
      ],
    });
  });

  it("Positions updating after deposit/withdraw", () => {
    expect(
      total({
        positions: { ...loadedPositions, isUpdating: true },
        isWaitOver: false,
      }),
    ).toEqual({
      look: "partialLoading",
      totalUsd: bn("1437.32"),
      reasons: [HomeTotalReason.POSITIONS_UPDATING],
    });
  });

  it("A token with no price at all", () => {
    expect(
      total({ tokens: { ...loadedTokens, balances: [XLM, UNPRICED] } }),
    ).toEqual(goodTotal);
  });

  it("Horizon or Soroban outage", () => {
    // Balances still carry the last good copy; an error flag alongside it
    // does not change the part's status.
    const withError = {
      ...loadedTokens,
      error: { horizon: true, soroban: false },
    } as HomeTotalTokensPart;
    expect(total({ tokens: withError })).toEqual(goodTotal);
  });

  it("Offline", () => {
    // No reason: the notice explains it.
    expect(total()).toEqual(goodTotal);
  });

  it("Positions turned on mid-session", () => {
    expect(total({ positions: positionsLoading, isWaitOver: true })).toEqual({
      look: "partialLoading",
      totalUsd: bn("795.1"),
      reasons: [HomeTotalReason.POSITIONS_LOADING],
    });
  });

  it("Positions turned off mid-session", () => {
    expect(total({ positions: notOffered })).toEqual({
      look: "complete",
      totalUsd: bn("795.1"),
      reasons: [],
    });
  });

  it("Testnet / Futurenet / custom, no price feed", () => {
    [loadedPositions, positionsLoading, positionsFailed].forEach(
      (positions) => {
        const result = total({ hasPriceFeed: false, positions });
        expect(result.look).toBe("complete");
        expect(result.reasons).toEqual([]);
        expect(formatHomeTotal(result)).toBe("$0.00");
      },
    );
  });

  it("… tokens failed there", () => {
    expect(total({ hasPriceFeed: false, tokens: tokensFailed })).toEqual({
      look: "unknown",
      totalUsd: null,
      reasons: [HomeTotalReason.TOKENS_FAILED],
    });
  });

  it("… tokens loading there", () => {
    expect(total({ hasPriceFeed: false, tokens: tokensLoading })).toEqual({
      look: "loading",
      totalUsd: null,
      reasons: [],
    });
  });

  it("Positions not offered", () => {
    expect(total({ positions: notOffered, isWaitOver: false })).toEqual({
      look: "complete",
      totalUsd: bn("795.1"),
      reasons: [],
    });
    expect(total({ tokens: tokensLoading, positions: notOffered })).toEqual({
      look: "loading",
      totalUsd: null,
      reasons: [],
    });
  });

  it("Account not funded", () => {
    const result = total({
      tokens: { ...loadedTokens, isFunded: false },
      positions: positionsLoading,
    });
    expect(result.look).toBe("complete");
    expect(result.reasons).toEqual([]);
    expect(formatHomeTotal(result)).toBe("$0.00");
  });

  it("An account with no positions", () => {
    expect(total({ positions: noPositions })).toEqual({
      look: "complete",
      totalUsd: bn("795.1"),
      reasons: [],
    });
  });
});

describe("getHomeTotal: beyond the table", () => {
  it("Tokens failed, positions loading, past the wait", () => {
    expect(
      total({ tokens: tokensFailed, positions: positionsLoading }),
    ).toEqual({
      look: "partialLoading",
      totalUsd: null,
      reasons: [
        HomeTotalReason.POSITIONS_LOADING,
        HomeTotalReason.TOKENS_FAILED,
      ],
    });
  });

  it("Unknown total, then positions updating", () => {
    expect(
      total({
        tokens: tokensFailed,
        positions: { ...loadedPositions, positions: [], isUpdating: true },
        isWaitOver: false,
      }),
    ).toEqual({
      look: "partialLoading",
      totalUsd: null,
      reasons: [
        HomeTotalReason.POSITIONS_UPDATING,
        HomeTotalReason.TOKENS_FAILED,
      ],
    });
  });

  it("keeps the reasons in sheet order", () => {
    expect(Object.values(HomeTotalReason)).toEqual([
      HomeTotalReason.POSITIONS_LOADING,
      HomeTotalReason.POSITIONS_UPDATING,
      HomeTotalReason.TOKENS_LOADING,
      HomeTotalReason.POSITIONS_FAILED,
      HomeTotalReason.POSITIONS_UNPRICED,
      HomeTotalReason.PRICES_FAILED,
      HomeTotalReason.TOKENS_FAILED,
    ]);
    expect(
      total({
        positions: {
          ...loadedPositions,
          isUpdating: true,
          positions: [pool({ suppliedUsd: null, netUsd: null })],
        },
        tokens: { ...loadedTokens, tokenPrices: null },
      }).reasons,
    ).toEqual([
      HomeTotalReason.POSITIONS_UPDATING,
      HomeTotalReason.POSITIONS_UNPRICED,
      HomeTotalReason.PRICES_FAILED,
    ]);
    expect(
      total({
        tokens: tokensLoading,
        positions: {
          ...loadedPositions,
          isUpdating: true,
          positions: [pool({ suppliedUsd: null, netUsd: null })],
        },
      }).reasons,
    ).toEqual([
      HomeTotalReason.POSITIONS_UPDATING,
      HomeTotalReason.TOKENS_LOADING,
      HomeTotalReason.POSITIONS_UNPRICED,
    ]);
    expect(
      total({ tokens: tokensFailed, positions: positionsLoading }).reasons,
    ).toEqual([
      HomeTotalReason.POSITIONS_LOADING,
      HomeTotalReason.TOKENS_FAILED,
    ]);
  });

  it("counts supplied, not net", () => {
    const result = total({
      tokens: { ...loadedTokens, isFunded: true, balances: [] },
      positions: {
        ...loadedPositions,
        positions: [pool({ suppliedUsd: 1000, netUsd: 500 })],
      },
    });
    expect(result.totalUsd).toEqual(bn("1000"));
  });

  it("counts positions in hidden tokens", () => {
    // The position's token is not among the visible balances (hidden).
    const hiddenTokenPool = pool({
      blend: {
        supply: [{ assetId: "HIDDEN_TOKEN", usdValue: 642.22 } as never],
        borrow: [],
      },
    });
    expect(
      total({
        positions: { ...loadedPositions, positions: [hiddenTokenPool] },
      }).totalUsd,
    ).toEqual(bn("1437.32"));
  });
});

describe("getPositionsUsd", () => {
  it("sums priced pools and flags unpriced ones", () => {
    expect(getPositionsUsd([pool()])).toEqual({
      totalUsd: bn("642.22"),
      hasPricedPool: true,
      isFullyPriced: true,
    });
    expect(
      getPositionsUsd([pool(), pool({ suppliedUsd: null, netUsd: null })]),
    ).toEqual({
      totalUsd: bn("642.22"),
      hasPricedPool: true,
      isFullyPriced: false,
    });
    expect(getPositionsUsd([])).toEqual({
      totalUsd: bn("0"),
      hasPricedPool: false,
      isFullyPriced: true,
    });
  });
});

describe("formatHomeTotal", () => {
  it("shows $-- for an unknown total", () => {
    expect(
      formatHomeTotal({
        look: HomeTotalLook.UNKNOWN,
        totalUsd: null,
        reasons: [],
      }),
    ).toBe("$--");
  });
});

describe("getAccountRowLabel", () => {
  it("is null while the total is loading (the row shimmers)", () => {
    expect(
      getAccountRowLabel({
        look: HomeTotalLook.LOADING,
        totalUsd: null,
        reasons: [],
      }),
    ).toBeNull();
  });

  it("is null while a partial total has no figure yet", () => {
    expect(
      getAccountRowLabel({
        look: HomeTotalLook.PARTIAL_LOADING,
        totalUsd: null,
        reasons: [HomeTotalReason.POSITIONS_LOADING],
      }),
    ).toBeNull();
  });

  it("is -- for an unknown total", () => {
    expect(
      getAccountRowLabel({
        look: HomeTotalLook.UNKNOWN,
        totalUsd: null,
        reasons: [HomeTotalReason.TOKENS_FAILED],
      }),
    ).toBe("--");
  });

  it("is the figure, plain, for a partial total", () => {
    expect(
      getAccountRowLabel({
        look: HomeTotalLook.PARTIAL,
        totalUsd: new BigNumber("795.1"),
        reasons: [HomeTotalReason.POSITIONS_FAILED],
      }),
    ).toBe("$795.10");
  });

  it("is the figure, plain, for a partial total still loading", () => {
    expect(
      getAccountRowLabel({
        look: HomeTotalLook.PARTIAL_LOADING,
        totalUsd: new BigNumber("795.1"),
        reasons: [HomeTotalReason.POSITIONS_LOADING],
      }),
    ).toBe("$795.10");
  });

  it("is the formatted figure for a complete total", () => {
    expect(
      getAccountRowLabel({
        look: HomeTotalLook.COMPLETE,
        totalUsd: new BigNumber("1437.32"),
        reasons: [],
      }),
    ).toBe("$1,437.32");
  });
});
