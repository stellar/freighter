import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { MAINNET_NETWORK_DETAILS, NETWORKS } from "@shared/constants/stellar";

import {
  getPoolPositionSummary,
  sortPositionsByValue,
} from "../poolPositionSummary";

const supply = (over: Record<string, unknown> = {}) => ({
  assetId: "CUSDC",
  symbol: "USDC",
  name: null,
  decimals: 7,
  suppliedTokens: "0",
  collateralTokens: "0",
  totalTokens: "0",
  usdValue: 500.12,
  apy: 0.1694,
  emissionsApr: 0,
  interestEarned: "0",
  interestEarnedUsd: 0.12,
  claimableBlnd: "0",
  claimableUsd: null,
  priceUsd: 1,
  ...over,
});

const position = (rows: unknown[], over: Record<string, unknown> = {}) =>
  ({
    protocol: "blend",
    id: "CAJJ",
    name: "Fixed Pool v2",
    netUsd: 1284.32,
    suppliedUsd: 1284.32,
    borrowedUsd: 0,
    netApy: 0.1023,
    blend: { supply: rows, borrow: [] },
    ...over,
  }) as never;

describe("getPoolPositionSummary", () => {
  it("sums interest across every supplied asset", () => {
    const result = getPoolPositionSummary(
      position([
        supply({ interestEarnedUsd: 0.12 }),
        supply({ interestEarnedUsd: 31.63 }),
      ]),
    );

    expect(result.interestUsd).toBeCloseTo(31.75);
    expect(result.totalUsd).toBe(1284.32);
    expect(result.apy).toBeCloseTo(0.1023);
  });

  it("measures the gain against principal, not the current total", () => {
    // 1284.32 - 31.75 = 1252.57 principal; 31.75 / 1252.57 = 2.5348%.
    // Dividing by the total would give 2.47%.
    const result = getPoolPositionSummary(
      position([supply({ interestEarnedUsd: 31.75 })]),
    );

    expect(result.gainPercent).toBeCloseTo(0.02535, 5);
  });

  it("treats one unpriced row as making the whole interest total unknown", () => {
    const result = getPoolPositionSummary(
      position([
        supply({ interestEarnedUsd: 0.12 }),
        supply({ interestEarnedUsd: null }),
      ]),
    );

    expect(result.interestUsd).toBeNull();
    expect(result.gainPercent).toBeNull();
  });

  it("keeps an unpriced pool total from producing a gain", () => {
    // totalUsd comes from suppliedUsd (falling back to netUsd), so both
    // must be null to exercise the unpriced-total path.
    const result = getPoolPositionSummary(
      position([supply()], { suppliedUsd: null, netUsd: null }),
    );

    expect(result.totalUsd).toBeNull();
    expect(result.gainPercent).toBeNull();
  });

  it("returns null rather than Infinity when principal is zero", () => {
    // A position that is entirely accrued interest: total equals interest, so
    // principal is 0 and the ratio is undefined.
    const result = getPoolPositionSummary(
      position([supply({ interestEarnedUsd: 50 })], {
        suppliedUsd: 50,
        netUsd: 50,
      }),
    );

    expect(result.gainPercent).toBeNull();
  });

  it("reports zero interest as a real zero, not unknown", () => {
    const result = getPoolPositionSummary(
      position([supply({ interestEarnedUsd: 0 })]),
    );

    expect(result.interestUsd).toBe(0);
    expect(result.gainPercent).toBe(0);
  });

  it("reports zero interest for a position whose detail is present but empty", () => {
    // Distinct from the no-detail case below: here we KNOW there is nothing
    // supplied, so the interest really is zero rather than unknown.
    const result = getPoolPositionSummary(position([]));

    expect(result.interestUsd).toBe(0);
  });

  it("totals the supplied side, not net-of-borrow, when the pool carries a borrow", () => {
    // The screen that shows this total lists supplied assets directly
    // beneath it -- $1,000 USDC supplied, $400 borrowed in the same pool
    // nets to $600, which would disagree with a list that reads $1,000.
    const result = getPoolPositionSummary(
      position([supply({ usdValue: 1000, interestEarnedUsd: 0 })], {
        netUsd: 600,
        suppliedUsd: 1000,
        borrowedUsd: 400,
      }),
    );

    expect(result.totalUsd).toBe(1000);
  });

  it("falls back to netUsd only when suppliedUsd itself is unpriced", () => {
    const result = getPoolPositionSummary(
      position([supply()], { netUsd: 1284.32, suppliedUsd: null }),
    );

    expect(result.totalUsd).toBe(1284.32);
  });

  it("handles a position carrying no blend detail", () => {
    const result = getPoolPositionSummary({
      protocol: "blend",
      id: "CAJJ",
      name: null,
      netUsd: null,
      suppliedUsd: null,
      borrowedUsd: null,
      netApy: null,
    } as never);

    expect(result).toEqual({
      totalUsd: null,
      interestUsd: null,
      gainPercent: null,
      apy: null,
    });
  });
});

describe("sortPositionsByValue", () => {
  const FIXED_POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
  const pool = (id: string, suppliedUsd: number | null, totalTokens = "0") =>
    position([supply({ totalTokens, usdValue: suppliedUsd })], {
      id,
      suppliedUsd,
      netUsd: suppliedUsd,
    });
  const ids = (positions: unknown[]) =>
    (positions as { id: string }[]).map((p) => p.id);

  it("lists Earn's pool first, then the others by USD value, then the unpriced ones by amount", () => {
    const sorted = sortPositionsByValue(
      [
        pool("C_SMALL_UNPRICED", null, "50000000"),
        pool("C_LARGE", 2000),
        pool(FIXED_POOL_ID, 10),
        pool("C_LARGE_UNPRICED", null, "3000000000"),
        pool("C_MID", 50),
      ],
      MAINNET_NETWORK_DETAILS,
    );

    expect(ids(sorted)).toEqual([
      FIXED_POOL_ID,
      "C_LARGE",
      "C_MID",
      "C_LARGE_UNPRICED",
      "C_SMALL_UNPRICED",
    ]);
  });

  it("keeps Earn's pool first when it has no price", () => {
    const sorted = sortPositionsByValue(
      [pool("C_LARGE", 2000), pool(FIXED_POOL_ID, null)],
      MAINNET_NETWORK_DETAILS,
    );

    expect(ids(sorted)).toEqual([FIXED_POOL_ID, "C_LARGE"]);
  });
});
