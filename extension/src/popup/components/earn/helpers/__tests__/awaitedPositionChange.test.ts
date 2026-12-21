import { AccountPositions } from "@shared/api/types/blend";
import { PUBLIC_SACS } from "@shared/api/__tests__/fixtures/sac";
import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { hasPositionChangeLanded } from "popup/components/earn/helpers/awaitedPositionChange";
import {
  AwaitedPositionChange,
  initialState,
  reducer,
  resetEarn,
  saveAwaitedPositionChange,
} from "popup/ducks/earn";

type DepositChange = Extract<AwaitedPositionChange, { kind: "deposit" }>;
type WithdrawalChange = Extract<AwaitedPositionChange, { kind: "withdraw" }>;

const AWAITED: DepositChange = {
  kind: "deposit",
  publicKey: "GABC",
  network: "PUBLIC",
  poolId: "CPOOL",
  assetId: "CUSDC",
  // 100 held before, 50 deposited.
  minTokens: "125",
  expiresAt: 0,
};

const WITHDRAWAL: WithdrawalChange = {
  kind: "withdraw",
  publicKey: "GABC",
  network: "PUBLIC",
  poolId: "CPOOL",
  assetId: "CUSDC",
  // 100 held before, 50 withdrawn.
  maxTokens: "75",
  expiresAt: 0,
};

const positions = (
  totalTokens: string,
  {
    poolId = "CPOOL",
    assetId = "CUSDC",
    name = null as string | null,
    decimals = 7 as number | null,
  } = {},
): AccountPositions => ({
  address: "GABC",
  totalValueUsd: null,
  netApy: null,
  backstop: [],
  positions: [
    {
      protocol: "blend",
      id: poolId,
      name: null,
      netUsd: null,
      suppliedUsd: null,
      borrowedUsd: null,
      netApy: null,
      blend: {
        supply: [
          {
            assetId,
            symbol: null,
            name,
            decimals,
            suppliedTokens: "0",
            collateralTokens: totalTokens,
            totalTokens,
            usdValue: null,
            apy: null,
            emissionsApr: null,
            interestEarned: "0",
            interestEarnedUsd: null,
            claimableBlnd: "0",
            claimableUsd: null,
            priceUsd: null,
          },
        ],
        borrow: [],
      },
    },
  ],
});

describe("hasPositionChangeLanded", () => {
  it("is true once the reserve holds the deposit", () => {
    expect(
      hasPositionChangeLanded(
        positions("1500000000"),
        AWAITED,
        MAINNET_NETWORK_DETAILS,
      ),
    ).toBe(true);
  });

  // Interest alone nudges the amount up on every read; it must not pass for
  // the deposit.
  it("is false while only interest has accrued", () => {
    expect(
      hasPositionChangeLanded(
        positions("1000012345"),
        AWAITED,
        MAINNET_NETWORK_DETAILS,
      ),
    ).toBe(false);
  });

  it("is false while the reserve is not there at all", () => {
    expect(
      hasPositionChangeLanded(
        positions("1500000000", { assetId: "CXLM" }),
        AWAITED,
        MAINNET_NETWORK_DETAILS,
      ),
    ).toBe(false);
    expect(
      hasPositionChangeLanded(
        positions("1500000000", { poolId: "COTHER" }),
        AWAITED,
        MAINNET_NETWORK_DETAILS,
      ),
    ).toBe(false);
  });

  it("reads a SAC with no reported scale as 7 decimals", () => {
    const usdc = PUBLIC_SACS.USDC!;
    expect(
      hasPositionChangeLanded(
        positions("1500000000", {
          assetId: usdc,
          name: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
          decimals: null,
        }),
        { ...AWAITED, assetId: usdc },
        MAINNET_NETWORK_DETAILS,
      ),
    ).toBe(true);
  });

  it("keeps waiting when the balance before the deposit is unknown", () => {
    // A bar from 0 would pass on the old balance alone; without one, the wait
    // runs to its timeout, each read still updating Positions.
    expect(
      hasPositionChangeLanded(
        positions("1500000000"),
        { ...AWAITED, minTokens: null },
        MAINNET_NETWORK_DETAILS,
      ),
    ).toBe(false);
  });

  it("keeps waiting for a Soroban-only token of unknown scale", () => {
    // Unmeasurable, so the wait runs to its timeout; each read still lands.
    expect(
      hasPositionChangeLanded(
        positions("1500000000", { decimals: null }),
        AWAITED,
        MAINNET_NETWORK_DETAILS,
      ),
    ).toBe(false);
  });

  describe("for a withdrawal", () => {
    it.each([
      ["at", "750000000"],
      ["below", "500000000"],
    ])("is true once the row holds %s the bar", (_, totalTokens) => {
      expect(
        hasPositionChangeLanded(
          positions(totalTokens),
          WITHDRAWAL,
          MAINNET_NETWORK_DETAILS,
        ),
      ).toBe(true);
    });

    // Withdrawing everything empties the row, and the pool too when it was
    // the account's only token there.
    it("is true once the token's row is gone", () => {
      expect(
        hasPositionChangeLanded(
          positions("1000000000", { assetId: "CXLM" }),
          WITHDRAWAL,
          MAINNET_NETWORK_DETAILS,
        ),
      ).toBe(true);
    });

    it("is true once the pool is gone", () => {
      expect(
        hasPositionChangeLanded(
          positions("1000000000", { poolId: "COTHER" }),
          WITHDRAWAL,
          MAINNET_NETWORK_DETAILS,
        ),
      ).toBe(true);
      expect(
        hasPositionChangeLanded(
          { ...positions("0"), positions: [] },
          WITHDRAWAL,
          MAINNET_NETWORK_DETAILS,
        ),
      ).toBe(true);
    });

    it("is false while the row holds more than the bar", () => {
      // The balance before it, plus the interest it earned meanwhile.
      expect(
        hasPositionChangeLanded(
          positions("1000012345"),
          WITHDRAWAL,
          MAINNET_NETWORK_DETAILS,
        ),
      ).toBe(false);
    });

    it("keeps waiting for a Soroban-only token of unknown scale", () => {
      expect(
        hasPositionChangeLanded(
          positions("500000000", { decimals: null }),
          WITHDRAWAL,
          MAINNET_NETWORK_DETAILS,
        ),
      ).toBe(false);
    });

    // A pool with no detail holds something unknown, not nothing: it can't
    // say the row is gone.
    it("keeps waiting while the pool comes with no detail", () => {
      const read = positions("1000000000");
      expect(
        hasPositionChangeLanded(
          {
            ...read,
            positions: [{ ...read.positions[0], blend: undefined }],
          },
          WITHDRAWAL,
          MAINNET_NETWORK_DETAILS,
        ),
      ).toBe(false);
    });
  });
});

describe("the earn reset", () => {
  // The flow resets as it closes, which is when Home starts waiting.
  it("keeps the awaited change for Home", () => {
    const state = reducer(initialState, saveAwaitedPositionChange(AWAITED));
    expect(reducer(state, resetEarn()).awaitedPositionChange).toEqual(AWAITED);
  });
});
