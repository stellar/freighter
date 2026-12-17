import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { PUBLIC_SACS } from "@shared/api/__tests__/fixtures/sac";
import { getPositionSummary } from "../positionSummary";

const networkDetails = MAINNET_NETWORK_DETAILS;
const USDC_SAC = PUBLIC_SACS.USDC!;
const XLM_SAC = PUBLIC_SACS.XLM;

const usdcSupply = {
  assetId: USDC_SAC,
  symbol: "USDC",
  name: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  decimals: 7,
  suppliedTokens: "0",
  collateralTokens: "5001223000",
  totalTokens: "5001223000",
  usdValue: 500.12,
  apy: 0.1694,
  emissionsApr: 0,
  interestEarned: "1234000",
  interestEarnedUsd: 0.12,
  claimableBlnd: "0",
  claimableUsd: null,
  priceUsd: 1,
};

const xlmSupply = {
  ...usdcSupply,
  assetId: XLM_SAC,
  symbol: null,
  name: null,
  totalTokens: "1200400000",
  collateralTokens: "1200400000",
  usdValue: 120.04,
  apy: 0.121,
  interestEarned: "400000",
  interestEarnedUsd: 0.04,
};

const position = (supply: unknown[]) =>
  ({
    protocol: "blend",
    id: "CAJJ",
    name: "Fixed Pool v2",
    netUsd: 620.16,
    suppliedUsd: 620.16,
    borrowedUsd: 0,
    netApy: 0.16,
    blend: { supply, borrow: [] },
  }) as never;

describe("getPositionSummary", () => {
  const summary = (
    focusedAssetId: string,
    supply: unknown[] = [usdcSupply, xlmSupply],
  ) =>
    getPositionSummary({
      position: position(supply),
      focusedAssetId,
      networkDetails,
    });

  it("scopes every figure to the focused asset", () => {
    const result = summary(USDC_SAC);

    expect(result.currentBalanceUsd).toBe(500.12);
    expect(result.apy).toBeCloseTo(0.1694);
    expect(result.deposits).toHaveLength(1);
    expect(result.earnings).toHaveLength(1);
    expect(result.deposits[0].code).toBe("USDC");
  });

  it("scopes to the other asset when that row was tapped", () => {
    const result = summary(XLM_SAC);

    expect(result.currentBalanceUsd).toBe(120.04);
    expect(result.deposits[0].code).toBe("XLM");
  });

  it("reports deposits as principal, so balance equals deposits plus earnings", () => {
    // total_tokens carries accrued interest; counting it in BOTH cards would
    // double-count the same $0.12.
    const result = summary(USDC_SAC);

    expect(result.deposits[0].usd).toBeCloseTo(500.0);
    expect(result.deposits[0].tokens).toBe("499.9989");
    expect(result.earnings[0].usd).toBeCloseTo(0.12);
    expect(result.earnings[0].tokens).toBe("0.1234");
  });

  it("keeps deposit usd null when interest usd is unknown, instead of crediting the whole balance as principal", () => {
    // interestEarnedUsd is nullable independently of usdValue. Defaulting it
    // to 0 here would show the full balance as principal on the Deposits
    // card while the Earnings card shows "--" for that same asset — two
    // displayed numbers that no longer sum to the displayed Current Balance.
    const result = summary(USDC_SAC, [
      { ...usdcSupply, interestEarnedUsd: null },
    ]);

    expect(result.deposits[0].usd).toBeNull();
    expect(result.earnings[0].usd).toBeNull();
  });

  it("keeps deposit usd and projections null when the balance itself is unknown", () => {
    const result = summary(USDC_SAC, [{ ...usdcSupply, usdValue: null }]);

    expect(result.deposits[0].usd).toBeNull();
    expect(result.estYearlyUsd).toBeNull();
    expect(result.estMonthlyUsd).toBeNull();
  });

  it("projects once from the scoped balance and rate", () => {
    const result = summary(USDC_SAC);

    // 500.12 x 0.1694, and a twelfth of it.
    expect(result.estYearlyUsd).toBe("84.72");
    expect(result.estMonthlyUsd).toBe("7.06");
  });

  it("projects on the whole balance, interest included, not on principal", () => {
    // Blend accrues interest into the supplied balance, so earned interest
    // earns too: $1,020 at 10% is $102 a year, not the $100 principal earns.
    const result = summary(USDC_SAC, [
      { ...usdcSupply, usdValue: 1020, interestEarnedUsd: 20, apy: 0.1 },
    ]);

    expect(result.deposits[0].usd).toBeCloseTo(1000);
    expect(result.estYearlyUsd).toBe("102.00");
    expect(result.estMonthlyUsd).toBe("8.50");
  });

  it("still projects when only the interest is unpriced", () => {
    const result = summary(USDC_SAC, [
      { ...usdcSupply, interestEarnedUsd: null },
    ]);

    expect(result.deposits[0].usd).toBeNull();
    expect(result.estYearlyUsd).toBe("84.72");
  });

  it("keeps projections null when the rate is unavailable", () => {
    const result = summary(USDC_SAC, [{ ...usdcSupply, apy: null }]);

    expect(result.apy).toBeNull();
    expect(result.estYearlyUsd).toBeNull();
    expect(result.estMonthlyUsd).toBeNull();
  });

  it("resolves to an empty scope when the focused asset matches nothing, instead of the first row", () => {
    // A mismatch means the pool holds none of THAT token. Falling back to
    // another supplied row would show a different token's figures under this
    // token's headers.
    const result = summary("UNRELATED_ASSET_ID_NOT_IN_SUPPLY");

    expect(result.currentBalanceUsd).toBeNull();
    expect(result.apy).toBeNull();
    expect(result.deposits).toEqual([]);
    expect(result.earnings).toEqual([]);
    expect(result.estMonthlyUsd).toBeNull();
    expect(result.estYearlyUsd).toBeNull();
  });

  describe("principal out of range", () => {
    it("reports no principal reading for a pre-#856 fully-exited row, rather than a negative figure", () => {
      // Legacy data: positions indexed before wallet-backend#856 keep their
      // old lifetime interest_earned, so a fully-exited one can still carry
      // it and total_tokens - interest_earned goes negative. Since #856 a
      // fully-exited row reports 0, and backend-v2 drops zero-balance rows.
      const result = summary(USDC_SAC, [
        { ...usdcSupply, totalTokens: "0", collateralTokens: "0", usdValue: 0 },
      ]);

      expect(result.deposits[0].tokens).toBe("0");
      expect(result.deposits[0].usd).toBeNull();
      // Untouched by the guard: earnings still reports the payload's
      // interest, and the header balance still reads the real (zero) total.
      expect(result.earnings[0].usd).toBeCloseTo(0.12);
      expect(result.currentBalanceUsd).toBe(0);
    });

    it("reports no principal reading for a pre-#856 over-withdrawn row, rather than a negative figure", () => {
      // Pre-#856 payload: supply 1,000 USDC, accrue 50, withdraw 1,020 ->
      // total_tokens = 30, interest_earned = 50. Since #856 the same sequence
      // reports about 1.43 (30 - 1,000 * 30 / 1,050).
      const result = summary(USDC_SAC, [
        {
          ...usdcSupply,
          totalTokens: "300000000",
          interestEarned: "500000000",
          usdValue: 30,
          interestEarnedUsd: 50,
        },
      ]);

      expect(result.deposits[0].tokens).toBe("0");
      expect(result.deposits[0].usd).toBeNull();
      expect(result.earnings[0].usd).toBe(50);
      expect(result.currentBalanceUsd).toBe(30);
    });

    it("reads a token of unknown scale as unknown, not as 0, when out of range", () => {
      // A Soroban-only token the payload gives no decimals for: its amounts
      // read "--" everywhere, this placeholder included.
      const result = summary("CSOROBANONLY", [
        {
          ...usdcSupply,
          assetId: "CSOROBANONLY",
          name: "Foo Token",
          symbol: "FOO",
          decimals: null,
          totalTokens: "300000000",
          interestEarned: "500000000",
        },
      ]);

      expect(result.deposits[0].decimals).toBeNull();
      expect(result.deposits[0].tokens).toBeNull();
      expect(result.deposits[0].usd).toBeNull();
    });

    it("treats an exact match as a real zero principal, not an out-of-range guard", () => {
      // Off-by-one guard: interestEarned === totalTokens is a genuinely (not
      // negatively) exhausted principal -- the comparison is strictly
      // greater-than, so this must NOT trip the same guard as interest that
      // exceeds the balance. usdValue/interestEarnedUsd are untouched here, so
      // a real (non-null) usd figure proves the guard did not fire.
      const result = summary(USDC_SAC, [
        { ...usdcSupply, totalTokens: "1234000", interestEarned: "1234000" },
      ]);

      expect(result.deposits[0].tokens).toBe("0");
      expect(result.deposits[0].usd).not.toBeNull();
    });
  });
});
