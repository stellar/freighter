import { StrKey } from "stellar-sdk";

import { BlendCatalogPool } from "@shared/api/types/blend";
import { PUBLIC_SACS } from "@shared/api/__tests__/fixtures/sac";
import {
  saveEarnPool,
  saveSelectedAssetApy,
  saveSelectedAssetId,
} from "popup/ducks/earn";
import {
  saveAsset,
  saveDestination,
  saveIsToken,
} from "popup/ducks/transactionSubmission";

import { seedEarnDeposit } from "../seedEarnDeposit";

const POOL_ID = "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

const pool: BlendCatalogPool = {
  id: POOL_ID,
  name: "Fixed v2.1",
  status: "ACTIVE",
  suppliedUsd: 1,
  borrowedUsd: 0,
  interestApy: 0.1,
  netApy: 0.1,
  backstopUsd: 1,
  reserves: [],
};

const seed = (token: Parameters<typeof seedEarnDeposit>[1]["token"]) => {
  const dispatch = jest.fn();
  seedEarnDeposit(dispatch, { pool, token });
  return dispatch.mock.calls.map(([action]) => action);
};

describe("seedEarnDeposit", () => {
  it("sets everything the amount screen reads, in one place", () => {
    expect(
      seed({
        assetId: PUBLIC_SACS.USDC!,
        code: "USDC",
        issuer: USDC_ISSUER,
        apy: 0.1694,
        poolId: POOL_ID,
      }),
    ).toEqual([
      saveEarnPool(pool),
      saveSelectedAssetApy(0.1694),
      saveSelectedAssetId(PUBLIC_SACS.USDC!),
      saveAsset(`USDC:${USDC_ISSUER}`),
      // The pool contract is the destination, which routes the flow down the
      // Soroban path.
      saveDestination(POOL_ID),
      saveIsToken(true),
    ]);
  });

  it("names native XLM by its canonical", () => {
    const actions = seed({
      assetId: PUBLIC_SACS.XLM,
      code: "XLM",
      apy: null,
      poolId: POOL_ID,
    });

    expect(actions).toContainEqual(saveAsset("native"));
    expect(actions).toContainEqual(saveSelectedAssetApy(null));
  });

  it("names a contract token by its own contract", () => {
    const contract = StrKey.encodeContract(Buffer.alloc(32, 7));

    expect(
      seed({
        assetId: contract,
        code: "FOO",
        issuer: contract,
        apy: 0.05,
        poolId: POOL_ID,
      }),
    ).toContainEqual(saveAsset(`FOO:${contract}`));
  });
});
