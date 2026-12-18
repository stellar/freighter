import {
  AwaitedPositionChange,
  awaitedPositionChangeSelector,
  EarnWithdrawSeed,
  earnWithdrawSeedSelector,
  initialState,
  reducer,
  resetEarn,
  saveAwaitedPositionChange,
  saveEarnWithdraw,
} from "../earn";

const SEED: EarnWithdrawSeed = {
  publicKey: "GABC",
  network: "PUBLIC",
  poolId: "CPOOL",
  poolName: "Fixed Pool v2",
  assetId: "CUSDC",
  code: "USDC",
  issuer: "GISSUER",
  decimals: 7,
  collateralTokens: "10000000000",
  suppliedTokens: "5001223000",
  totalTokens: "15001223000",
  priceUsd: 1,
};

// All of SEED withdrawn: its own Done resets the flow while Home waits.
const AWAITED: AwaitedPositionChange = {
  kind: "withdraw",
  publicKey: "GABC",
  network: "PUBLIC",
  poolId: "CPOOL",
  assetId: "CUSDC",
  maxTokens: "750.06115",
  expiresAt: 0,
};

describe("the earn duck's withdrawal", () => {
  it("starts with no withdrawal", () => {
    expect(earnWithdrawSeedSelector({ earn: initialState })).toBeNull();
  });

  it("keeps the withdrawal a position row opened", () => {
    const state = reducer(initialState, saveEarnWithdraw(SEED));

    expect(earnWithdrawSeedSelector({ earn: state })).toEqual(SEED);
  });

  it("drops the withdrawal on a reset, and keeps the change Home awaits", () => {
    const seeded = reducer(
      reducer(initialState, saveAwaitedPositionChange(AWAITED)),
      saveEarnWithdraw(SEED),
    );

    const state = reducer(seeded, resetEarn());

    expect(earnWithdrawSeedSelector({ earn: state })).toBeNull();
    expect(awaitedPositionChangeSelector({ earn: state })).toEqual(AWAITED);
  });
});
