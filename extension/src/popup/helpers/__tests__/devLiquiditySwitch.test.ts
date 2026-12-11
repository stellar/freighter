import type { WithdrawLiquidityRead } from "popup/helpers/blendLiquidity";

import {
  applyDevLiquidity,
  DevLiquidityMode,
  isDevWithdrawSimulationRefused,
  setDevLiquidityMode,
} from "../devLiquiditySwitch";

// A 500 USDC position, a 300 USDC withdrawal.
const TOTAL = BigInt("5000000000");
const AMOUNT = BigInt("3000000000");
// A real read: what the app offers (400 USDC), a margin below what the pool
// can pay.
const READ: WithdrawLiquidityRead = {
  available: BigInt("4000000000"),
  payable: BigInt("4000040000"),
};

/** A switch value: offered and payable alike, with no margin. */
const both = (raw: string): WithdrawLiquidityRead => ({
  available: BigInt(raw),
  payable: BigInt(raw),
});

const atStage = (
  stage: "screen" | "submit",
  read: WithdrawLiquidityRead | null,
) =>
  stage === "screen"
    ? applyDevLiquidity({ stage, read, total: TOTAL })
    : applyDevLiquidity({ stage, read, total: TOTAL, amount: AMOUNT });

/** A copy of the switch as a build with this `isDev` loads it. */
const loadSwitch = (isDev: boolean) => {
  let devSwitch!: typeof import("../devLiquiditySwitch");
  jest.isolateModules(() => {
    jest.doMock("@shared/helpers/dev", () => ({ isDev }));
    devSwitch = require("../devLiquiditySwitch");
  });
  return devSwitch;
};

describe("devLiquiditySwitch", () => {
  afterEach(() => {
    setDevLiquidityMode("off");
  });

  it("starts off", () => {
    const { getDevLiquidityMode } = loadSwitch(true);

    expect(getDevLiquidityMode()).toBe("off");
  });

  // Every mode at both stages, against a read and a failed one. The submit
  // stage is any read that knows the amount: the Review tap's, the re-read
  // after #1207, and the read after a failed Confirm.
  it.each<
    [
      DevLiquidityMode,
      "screen" | "submit",
      string,
      WithdrawLiquidityRead | null,
      WithdrawLiquidityRead | null,
    ]
  >([
    ["off", "screen", "a read", READ, READ],
    ["off", "screen", "a failed read", null, null],
    ["off", "submit", "a read", READ, READ],
    ["off", "submit", "a failed read", null, null],
    // Half the position.
    ["limited", "screen", "a read", READ, both("2500000000")],
    ["limited", "screen", "a failed read", null, both("2500000000")],
    ["limited", "submit", "a read", READ, both("2500000000")],
    ["limited", "submit", "a failed read", null, both("2500000000")],
    ["zero", "screen", "a read", READ, both("0")],
    ["zero", "screen", "a failed read", null, both("0")],
    ["zero", "submit", "a read", READ, both("0")],
    ["zero", "submit", "a failed read", null, both("0")],
    // Half the amount, once a read knows it.
    ["drops_at_review", "screen", "a read", READ, READ],
    ["drops_at_review", "screen", "a failed read", null, null],
    ["drops_at_review", "submit", "a read", READ, both("1500000000")],
    ["drops_at_review", "submit", "a failed read", null, both("1500000000")],
    // Unknown, once a read knows the amount.
    ["refused_at_review", "screen", "a read", READ, READ],
    ["refused_at_review", "screen", "a failed read", null, null],
    ["refused_at_review", "submit", "a read", READ, null],
    ["refused_at_review", "submit", "a failed read", null, null],
  ])(
    "%s, at the %s stage, shapes %s",
    (mode, stage, _label, read, expected) => {
      setDevLiquidityMode(mode);

      expect(atStage(stage, read)).toEqual(expected);
    },
  );

  it("rounds half the position and half the amount down", () => {
    setDevLiquidityMode("limited");
    expect(
      applyDevLiquidity({
        stage: "screen",
        read: READ,
        total: BigInt("5000000001"),
      }),
    ).toEqual(both("2500000000"));

    setDevLiquidityMode("drops_at_review");
    expect(
      applyDevLiquidity({
        stage: "submit",
        read: READ,
        total: TOTAL,
        amount: BigInt("3000000001"),
      }),
    ).toEqual(both("1500000000"));
  });

  it.each<[DevLiquidityMode, boolean]>([
    ["off", false],
    ["limited", false],
    ["zero", false],
    ["drops_at_review", false],
    ["refused_at_review", true],
  ])("%s refuses the withdraw simulation: %s", (mode, isRefused) => {
    setDevLiquidityMode(mode);

    expect(isDevWithdrawSimulationRefused()).toBe(isRefused);
  });

  describe("in a production build", () => {
    it.each<DevLiquidityMode>([
      "limited",
      "zero",
      "drops_at_review",
      "refused_at_review",
    ])("ignores %s: every read is the real one", (mode) => {
      const production = loadSwitch(false);

      production.setDevLiquidityMode(mode);

      expect(production.getDevLiquidityMode()).toBe("off");
      expect(production.isDevWithdrawSimulationRefused()).toBe(false);
      expect(
        production.applyDevLiquidity({
          stage: "screen",
          read: READ,
          total: TOTAL,
        }),
      ).toEqual(READ);
      expect(
        production.applyDevLiquidity({
          stage: "submit",
          read: READ,
          total: TOTAL,
          amount: AMOUNT,
        }),
      ).toEqual(READ);
      expect(
        production.applyDevLiquidity({
          stage: "submit",
          read: null,
          total: TOTAL,
          amount: AMOUNT,
        }),
      ).toBeNull();
    });
  });
});
