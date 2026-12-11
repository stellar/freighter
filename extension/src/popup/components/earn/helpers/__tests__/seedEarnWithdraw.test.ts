import { StrKey } from "stellar-sdk";

import { PoolPosition } from "@shared/api/types/blend";
import { PUBLIC_SACS } from "@shared/api/__tests__/fixtures/sac";
import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import {
  EarnWithdrawSeed,
  resetEarn,
  saveEarnWithdraw,
} from "popup/ducks/earn";
import { resetSubmission } from "popup/ducks/transactionSubmission";

import { toPositionTokenRows } from "../positionRows";
import {
  canSeedEarnWithdraw,
  seedEarnWithdraw,
  toEarnWithdrawSeed,
} from "../seedEarnWithdraw";

const networkDetails = MAINNET_NETWORK_DETAILS;
const PUBLIC_KEY = "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF";
const POOL_ID = "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD";
const USDC_SAC = PUBLIC_SACS.USDC!;
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
// A Soroban-only token: no classic asset backs it, so its scale is the
// payload's alone.
const SOROBAN_TOKEN = StrKey.encodeContract(Buffer.alloc(32, 7));

const supplyRow = (over: Record<string, unknown> = {}) => ({
  assetId: USDC_SAC,
  symbol: "USDC",
  name: `USDC:${USDC_ISSUER}`,
  decimals: 7,
  // Raw units: 1,000 USDC of collateral and 500.1223 USDC supplied.
  collateralTokens: "10000000000",
  suppliedTokens: "5001223000",
  totalTokens: "15001223000",
  usdValue: 1500.12,
  apy: 0.1694,
  emissionsApr: 0,
  interestEarned: "0",
  interestEarnedUsd: 0,
  claimableBlnd: "0",
  claimableUsd: null,
  priceUsd: 0.9998,
  ...over,
});

const poolPosition = (supply: unknown[]) =>
  ({
    protocol: "blend",
    id: POOL_ID,
    name: "Fixed Pool v2",
    netUsd: 1500.12,
    suppliedUsd: 1500.12,
    borrowedUsd: 0,
    netApy: 0.1694,
    blend: { supply, borrow: [] },
  }) as unknown as PoolPosition;

// The row as the token screen gets it, built from the same position.
const rowOf = (position: PoolPosition) =>
  toPositionTokenRows({ position, networkDetails })[0];

const seedOf = (position: PoolPosition, row = rowOf(position)) =>
  toEarnWithdrawSeed({ row, position, publicKey: PUBLIC_KEY, networkDetails });

describe("toEarnWithdrawSeed", () => {
  it("takes the token, its buckets and its price from the position", () => {
    expect(seedOf(poolPosition([supplyRow()]))).toEqual({
      publicKey: PUBLIC_KEY,
      network: networkDetails.network,
      poolId: POOL_ID,
      poolName: "Fixed Pool v2",
      assetId: USDC_SAC,
      code: "USDC",
      issuer: USDC_ISSUER,
      decimals: 7,
      collateralTokens: "10000000000",
      suppliedTokens: "5001223000",
      totalTokens: "15001223000",
      priceUsd: 0.9998,
    });
  });

  it("counts the whole total as collateral when the row gives neither bucket", () => {
    const seed = seedOf(
      poolPosition([
        supplyRow({ collateralTokens: undefined, suppliedTokens: undefined }),
      ]),
    );

    expect(seed).toEqual(
      expect.objectContaining({
        collateralTokens: "15001223000",
        suppliedTokens: "0",
        totalTokens: "15001223000",
      }),
    );
  });

  it("counts a malformed bucket as absent", () => {
    const seed = seedOf(poolPosition([supplyRow({ collateralTokens: "1.5" })]));

    expect(seed).toEqual(
      expect.objectContaining({
        collateralTokens: "0",
        suppliedTokens: "5001223000",
        totalTokens: "15001223000",
      }),
    );
  });

  it("keeps an unpriced token's price unknown", () => {
    const seed = seedOf(poolPosition([supplyRow({ priceUsd: null })]));

    expect(seed?.priceUsd).toBeNull();
  });

  it("has no withdrawal for a token whose decimals are unknown", () => {
    const position = poolPosition([
      supplyRow({
        assetId: SOROBAN_TOKEN,
        symbol: "TKN",
        name: null,
        decimals: null,
      }),
    ]);

    expect(seedOf(position)).toBeNull();
  });

  it("has no withdrawal when the total isn't a raw amount", () => {
    expect(
      seedOf(poolPosition([supplyRow({ totalTokens: "1.5" })])),
    ).toBeNull();
  });

  it("has no withdrawal when the position doesn't hold the row's token", () => {
    const row = rowOf(poolPosition([supplyRow()]));
    const position = poolPosition([
      supplyRow({ assetId: PUBLIC_SACS.XLM, symbol: null, name: null }),
    ]);

    expect(seedOf(position, row)).toBeNull();
  });
});

describe("canSeedEarnWithdraw", () => {
  // Withdraw is enabled by this, and the seed opens the flow: a Withdraw
  // that's enabled must always produce one.
  it.each([
    ["a token with both buckets", poolPosition([supplyRow()]), true],
    [
      "a token with no buckets",
      poolPosition([
        supplyRow({ collateralTokens: undefined, suppliedTokens: undefined }),
      ]),
      true,
    ],
    [
      "a token with unknown decimals",
      poolPosition([
        supplyRow({
          assetId: SOROBAN_TOKEN,
          symbol: "TKN",
          name: null,
          decimals: null,
        }),
      ]),
      false,
    ],
    [
      "a total that isn't raw",
      poolPosition([supplyRow({ totalTokens: "1.5" })]),
      false,
    ],
  ])("agrees with the seed for %s", (_label, position, isConvertible) => {
    const row = rowOf(position);

    expect(canSeedEarnWithdraw({ row, position })).toBe(isConvertible);
    expect(seedOf(position, row) !== null).toBe(isConvertible);
  });

  it("is false when the position doesn't hold the row's token", () => {
    const row = rowOf(poolPosition([supplyRow()]));
    const position = poolPosition([]);

    expect(canSeedEarnWithdraw({ row, position })).toBe(false);
  });
});

describe("seedEarnWithdraw", () => {
  const SEED: EarnWithdrawSeed = {
    publicKey: PUBLIC_KEY,
    network: networkDetails.network,
    poolId: POOL_ID,
    poolName: "Fixed Pool v2",
    assetId: USDC_SAC,
    code: "USDC",
    issuer: USDC_ISSUER,
    decimals: 7,
    collateralTokens: "10000000000",
    suppliedTokens: "5001223000",
    totalTokens: "15001223000",
    priceUsd: 0.9998,
  };

  it("starts from a fresh submission and a fresh Earn, then keeps the withdrawal", () => {
    const dispatch = jest.fn();

    seedEarnWithdraw(dispatch, SEED);

    expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
      resetSubmission(),
      resetEarn(),
      saveEarnWithdraw(SEED),
    ]);
  });
});
