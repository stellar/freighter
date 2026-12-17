import BigNumber from "bignumber.js";

import { ApiTokenPrices } from "@shared/api/types";
import { AssetType } from "@shared/api/types/account-balance";
import { PoolPosition } from "@shared/api/types/blend";
import {
  HOME_TOTAL_REASONS,
  HomeTotalPositionsPart,
  HomeTotalTokensPart,
  formatHomeTotal,
  getHomeTotal,
  getPositionsUsd,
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
  status: "loaded",
  balances: [XLM],
  isFunded: true,
  tokenPrices: PRICES,
};
const tokensLoading: HomeTotalTokensPart = {
  status: "loading",
  balances: [],
  isFunded: null,
  tokenPrices: undefined,
};
const tokensFailed: HomeTotalTokensPart = {
  status: "failed",
  balances: [],
  isFunded: null,
  tokenPrices: undefined,
};
const loadedPositions: HomeTotalPositionsPart = {
  status: "loaded",
  positions: [pool()],
  isUpdating: false,
};
const positionsLoading: HomeTotalPositionsPart = {
  status: "loading",
  positions: [],
  isUpdating: false,
};
const positionsFailed: HomeTotalPositionsPart = {
  status: "failed",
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
    expect(total({ tokens: tokensLoading, isWaitOver: false })).toEqual({
      look: "loading",
      totalUsd: null,
      reasons: [],
    });
  });

  it("One in, other loading, past the wait", () => {
    expect(total({ positions: positionsLoading })).toEqual({
      look: "partialLoading",
      totalUsd: bn("795.1"),
      reasons: ["positions_loading"],
    });
    expect(total({ tokens: tokensLoading })).toEqual({
      look: "partialLoading",
      totalUsd: bn("642.22"),
      reasons: ["tokens_loading"],
    });
  });

  it("Everything in and priced", () => {
    const result = total();
    expect(result.look).toBe("complete");
    expect(result.reasons).toEqual([]);
    expect(formatHomeTotal(result)).toBe("$1,437.32");
  });

  it("Positions failed, nothing ever loaded", () => {
    expect(total({ positions: positionsFailed })).toEqual({
      look: "partial",
      totalUsd: bn("795.1"),
      reasons: ["positions_failed"],
    });
    expect(
      total({
        positions: positionsFailed,
        tokens: { ...loadedTokens, tokenPrices: null },
      }),
    ).toEqual({
      look: "unknown",
      totalUsd: null,
      reasons: ["positions_failed", "prices_failed"],
    });
  });

  it("Some or all positions unpriced", () => {
    expect(
      total({
        positions: {
          ...loadedPositions,
          positions: [pool({ suppliedUsd: null, netUsd: null })],
        },
      }),
    ).toEqual({
      look: "partial",
      totalUsd: bn("795.1"),
      reasons: ["positions_unpriced"],
    });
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
      reasons: ["positions_unpriced"],
    });
  });

  it("Token prices failed entirely", () => {
    expect(total({ tokens: { ...loadedTokens, tokenPrices: null } })).toEqual({
      look: "partial",
      totalUsd: bn("642.22"),
      reasons: ["prices_failed"],
    });
    expect(
      total({
        tokens: { ...loadedTokens, tokenPrices: null },
        positions: { ...loadedPositions, positions: [] },
      }),
    ).toEqual({ look: "unknown", totalUsd: null, reasons: ["prices_failed"] });
  });

  it("Tokens failed, nothing ever loaded", () => {
    expect(total({ tokens: tokensFailed })).toEqual({
      look: "partial",
      totalUsd: bn("642.22"),
      reasons: ["tokens_failed"],
    });
    expect(
      total({
        tokens: tokensFailed,
        positions: {
          ...loadedPositions,
          positions: [pool({ suppliedUsd: null, netUsd: null })],
        },
      }),
    ).toEqual({
      look: "unknown",
      totalUsd: null,
      reasons: ["positions_unpriced", "tokens_failed"],
    });
    expect(
      total({
        tokens: tokensFailed,
        positions: { ...loadedPositions, positions: [] },
      }),
    ).toEqual({ look: "unknown", totalUsd: null, reasons: ["tokens_failed"] });
  });

  it("Tokens and positions both failed", () => {
    expect(total({ tokens: tokensFailed, positions: positionsFailed })).toEqual(
      {
        look: "unknown",
        totalUsd: null,
        reasons: ["positions_failed", "tokens_failed"],
      },
    );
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
      reasons: ["positions_updating"],
    });
  });

  it("A token with no price at all", () => {
    expect(
      total({ tokens: { ...loadedTokens, balances: [XLM, UNPRICED] } }),
    ).toEqual({ look: "complete", totalUsd: bn("1437.32"), reasons: [] });
  });

  it("Positions turned on mid-session", () => {
    expect(total({ positions: positionsLoading, isWaitOver: true })).toEqual({
      look: "partialLoading",
      totalUsd: bn("795.1"),
      reasons: ["positions_loading"],
    });
  });

  it("Positions turned off mid-session", () => {
    expect(
      total({
        positions: { ...loadedPositions, status: "notOffered" },
        isWaitOver: false,
      }),
    ).toEqual({ look: "complete", totalUsd: bn("795.1"), reasons: [] });
  });

  it("Positions not offered", () => {
    expect(
      total({
        positions: { status: "notOffered", positions: [], isUpdating: false },
        isWaitOver: false,
      }),
    ).toEqual({ look: "complete", totalUsd: bn("795.1"), reasons: [] });
    expect(
      total({
        tokens: tokensLoading,
        positions: { status: "notOffered", positions: [], isUpdating: false },
      }),
    ).toEqual({ look: "loading", totalUsd: null, reasons: [] });
  });

  it("Testnet / Futurenet / custom, no price feed", () => {
    const result = total({ hasPriceFeed: false });
    expect(result.look).toBe("complete");
    expect(result.reasons).toEqual([]);
    expect(formatHomeTotal(result)).toBe("$0.00");
    expect(total({ hasPriceFeed: false, tokens: tokensFailed })).toEqual({
      look: "unknown",
      totalUsd: null,
      reasons: ["tokens_failed"],
    });
    expect(total({ hasPriceFeed: false, tokens: tokensLoading })).toEqual({
      look: "loading",
      totalUsd: null,
      reasons: [],
    });
  });

  it("Account not funded", () => {
    const result = total({ tokens: { ...loadedTokens, isFunded: false } });
    expect(result.look).toBe("complete");
    expect(result.reasons).toEqual([]);
    expect(formatHomeTotal(result)).toBe("$0.00");
  });

  it("Refreshing", () => {
    expect(total().look).toBe("complete");
    expect(total().reasons).toEqual([]);
  });

  it("Positions refresh failed after a good load", () => {
    expect(total()).toEqual({
      look: "complete",
      totalUsd: bn("1437.32"),
      reasons: [],
    });
  });

  it("Token or price refresh failed after a good load", () => {
    expect(total()).toEqual({
      look: "complete",
      totalUsd: bn("1437.32"),
      reasons: [],
    });
  });

  it("Horizon or Soroban outage", () => {
    // Balances still carry the last good copy; an error flag alongside it
    // does not change the part's status.
    const withError = {
      ...loadedTokens,
      error: { horizon: true, soroban: false },
    } as HomeTotalTokensPart;
    expect(total({ tokens: withError })).toEqual({
      look: "complete",
      totalUsd: bn("1437.32"),
      reasons: [],
    });
  });

  it("Offline", () => {
    expect(total()).toEqual({
      look: "complete",
      totalUsd: bn("1437.32"),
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
      reasons: ["positions_loading", "tokens_failed"],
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
      reasons: ["positions_updating", "tokens_failed"],
    });
  });

  it("keeps the reasons in sheet order", () => {
    expect(HOME_TOTAL_REASONS).toEqual([
      "positions_loading",
      "positions_updating",
      "tokens_loading",
      "positions_failed",
      "positions_unpriced",
      "prices_failed",
      "tokens_failed",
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
    ).toEqual(["positions_updating", "positions_unpriced", "prices_failed"]);
    expect(
      total({
        tokens: tokensLoading,
        positions: {
          ...loadedPositions,
          isUpdating: true,
          positions: [pool({ suppliedUsd: null, netUsd: null })],
        },
      }).reasons,
    ).toEqual(["positions_updating", "tokens_loading", "positions_unpriced"]);
    expect(
      total({ tokens: tokensFailed, positions: positionsLoading }).reasons,
    ).toEqual(["positions_loading", "tokens_failed"]);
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
      formatHomeTotal({ look: "unknown", totalUsd: null, reasons: [] }),
    ).toBe("$--");
  });
});
