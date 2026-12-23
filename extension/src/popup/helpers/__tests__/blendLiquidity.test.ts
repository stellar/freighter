import type { Mock } from "vitest";
import { captureException } from "@sentry/browser";
import {
  Address,
  Asset,
  Keypair,
  Networks,
  TransactionBuilder,
} from "stellar-sdk";

import {
  BLEND_FIXED_POOL_IDS,
  EARN_REQUEST_TIMEOUT_MS,
} from "@shared/constants/blend";
import { MAINNET_NETWORK_DETAILS, NETWORKS } from "@shared/constants/stellar";
import { stellarSdkServer } from "@shared/api/helpers/stellarSdkServer";
import { simulateTransaction } from "@shared/api/internal";

import {
  BlendReserveData,
  getReserveLiquidity,
  getWithdrawableTokens,
  getWithdrawLiquidityState,
  parseRawTokens,
  parseReserveRetval,
  readBlendReserveLiquidity,
} from "../blendLiquidity";

vi.mock("@sentry/browser", () => ({ captureException: vi.fn() }));
vi.mock("@shared/api/helpers/stellarSdkServer", () => ({
  stellarSdkServer: vi.fn(),
}));
vi.mock("@shared/api/internal", async () => ({
  ...(await vi.importActual<typeof import("@shared/api/internal")>(
    "@shared/api/internal",
  )),
  simulateTransaction: vi.fn(),
}));

const PUBLIC_KEY = Keypair.random().publicKey();
const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
const ASSET_ID = Asset.native().contractId(Networks.PUBLIC);

const i128 = (value: string) => ({ i128: value });
const entry = (name: string, val: unknown) => ({
  key: { symbol: name },
  val,
});

const makeRetval = (fields: Record<string, unknown> = {}) => ({
  map: [
    entry("asset", { address: ASSET_ID }),
    entry("config", { map: [] }),
    entry("data", {
      map: [
        entry("b_rate", i128("1001234567890")),
        entry("b_supply", i128("1212116215587")),
        entry("backstop_credit", i128("73587751")),
        entry("d_rate", i128("1019283817805")),
        entry("d_supply", i128("964115437773")),
        entry("ir_mod", i128("4887238")),
        entry("last_time", { u64: "1796937765" }),
      ].map((item) =>
        item.key.symbol in fields
          ? { ...item, val: fields[item.key.symbol] }
          : item,
      ),
    }),
    entry("scalar", i128("10000000")),
  ],
});

describe("getReserveLiquidity", () => {
  const reserve = (overrides: Partial<BlendReserveData>): BlendReserveData => ({
    bRate: BigInt("1000000000000"),
    bSupply: BigInt(1_000_000_000),
    dRate: BigInt("1000000000000"),
    dSupply: BigInt(0),
    ...overrides,
  });

  // The formula as it was: what a withdrawal in this ledger could take.
  describe("what the pool can pay", () => {
    it("pays out every supplied unit when nothing is borrowed", () => {
      expect(getReserveLiquidity(reserve({})).payable).toBe(
        BigInt(1_000_000_000),
      );
    });

    it("nets out the debt with Blend's utilization rounding and 2 units of slack", () => {
      // ceil(8e15 / 9_999_999) = 800_000_081
      expect(
        getReserveLiquidity(reserve({ dSupply: BigInt(800_000_000) })).payable,
      ).toBe(BigInt(199_999_917));
    });

    it("floors the supply, ceils the debt, and never goes below 0", () => {
      expect(
        getReserveLiquidity({
          bRate: BigInt("1100000000001"),
          bSupply: BigInt(3),
          dRate: BigInt("1000000000001"),
          dSupply: BigInt(1),
        }).payable,
      ).toBe(BigInt(0));
    });
  });

  // Interest lowers what the pool can pay every ledger, so the app offers a
  // margin of what is owed less.
  describe("what the app offers", () => {
    it("is everything the pool can pay when nothing is borrowed", () => {
      expect(getReserveLiquidity(reserve({}))).toEqual({
        available: BigInt(1_000_000_000),
        payable: BigInt(1_000_000_000),
      });
    });

    it("is what the pool can pay less 10 ppm of what is owed", () => {
      // 800,000,000 owed: 8,000 less.
      expect(
        getReserveLiquidity(reserve({ dSupply: BigInt(800_000_000) })),
      ).toEqual({
        available: BigInt(199_991_917),
        payable: BigInt(199_999_917),
      });
    });

    it("rounds the margin up", () => {
      // 100,001 owed: 2 less.
      expect(
        getReserveLiquidity(
          reserve({ bSupply: BigInt(1_000_000), dSupply: BigInt(100_001) }),
        ),
      ).toEqual({ available: BigInt(899_994), payable: BigInt(899_996) });
    });

    // Fixed v2.1's USDC on 2026-12-08: 112,857 supplied, 91,102 borrowed.
    it("offers 0.91102 USDC less on Fixed v2.1's USDC", () => {
      expect(
        getReserveLiquidity(
          reserve({
            bSupply: BigInt("1128570000000"),
            dSupply: BigInt("911020000000"),
          }),
        ),
      ).toEqual({
        available: BigInt("217540798695"),
        payable: BigInt("217549908895"),
      });
    });

    it("is 0 when the margin is more than the pool can pay", () => {
      // 46 payable, and 10,000,000 owed: 100 less.
      expect(
        getReserveLiquidity(
          reserve({
            bSupply: BigInt(10_000_050),
            dSupply: BigInt(10_000_000),
          }),
        ),
      ).toEqual({ available: BigInt(0), payable: BigInt(46) });
    });
  });
});

describe("parseRawTokens", () => {
  it("reads a non-negative integer string", () => {
    expect(parseRawTokens("500")).toBe(BigInt(500));
  });

  it.each(["", "-1", "1.5", "1e3", 5, undefined])(
    "returns null for %s",
    (v) => {
      expect(parseRawTokens(v)).toBeNull();
    },
  );
});

describe("parseReserveRetval", () => {
  it("reads the reserve's data", () => {
    expect(parseReserveRetval(makeRetval())).toEqual({
      bRate: BigInt("1001234567890"),
      bSupply: BigInt("1212116215587"),
      dRate: BigInt("1019283817805"),
      dSupply: BigInt("964115437773"),
    });
  });

  it("returns null when there is no data entry", () => {
    const retval = makeRetval();
    retval.map = retval.map.filter((item) => item.key.symbol !== "data");
    expect(parseReserveRetval(retval)).toBeNull();
  });

  it.each(["b_rate", "b_supply", "d_rate", "d_supply"])(
    "returns null when %s is missing",
    (field) => {
      const retval = makeRetval();
      const data = retval.map.find((item) => item.key.symbol === "data")!
        .val as { map: Array<{ key: { symbol: string } }> };
      data.map = data.map.filter((item) => item.key.symbol !== field);
      expect(parseReserveRetval(retval)).toBeNull();
    },
  );

  it.each([
    ["1e3", i128("1e3")],
    ["-5", i128("-5")],
    ["a number", { i128: 5 }],
    ["hi/lo", { i128: { hi: "0", lo: "5" } }],
  ])("returns null for a b_rate of %s", (_label, val) => {
    expect(parseReserveRetval(makeRetval({ b_rate: val }))).toBeNull();
  });

  it.each([null, "map", [], undefined])("returns null for %s", (retval) => {
    expect(parseReserveRetval(retval)).toBeNull();
  });
});

describe("withdraw liquidity state", () => {
  const TOTAL = BigInt(5_000_000_000);

  it.each([null, undefined])("is normal when available is %s", (available) => {
    expect(getWithdrawLiquidityState(TOTAL, available)).toBe("normal");
    expect(getWithdrawableTokens(TOTAL, available)).toBe(TOTAL);
  });

  it("is normal above the position, capped at the position", () => {
    expect(getWithdrawLiquidityState(TOTAL, BigInt(6_000_000_000))).toBe(
      "normal",
    );
    expect(getWithdrawableTokens(TOTAL, BigInt(6_000_000_000))).toBe(TOTAL);
  });

  it("is normal when available equals the position", () => {
    expect(getWithdrawLiquidityState(TOTAL, TOTAL)).toBe("normal");
    expect(getWithdrawableTokens(TOTAL, TOTAL)).toBe(TOTAL);
  });

  it("is limited below the position", () => {
    const available = BigInt(2_800_000_000);
    expect(getWithdrawLiquidityState(TOTAL, available)).toBe("limited");
    expect(getWithdrawableTokens(TOTAL, available)).toBe(available);
  });

  it("is unavailable at zero", () => {
    expect(getWithdrawLiquidityState(TOTAL, BigInt(0))).toBe("unavailable");
    expect(getWithdrawableTokens(TOTAL, BigInt(0))).toBe(BigInt(0));
  });
});

describe("readBlendReserveLiquidity", () => {
  const read = () =>
    readBlendReserveLiquidity({
      poolId: POOL_ID,
      assetId: ASSET_ID,
      publicKey: PUBLIC_KEY,
      networkDetails: MAINNET_NETWORK_DETAILS,
    });

  const reply = (retval: unknown) => ({
    ok: true,
    response: { simulationResponse: { result: { retval } } },
  });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("simulates one get_reserve call on the pool from the user's account, without Horizon", async () => {
    (simulateTransaction as Mock).mockResolvedValue(reply(makeRetval()));

    await read();

    expect(stellarSdkServer).not.toHaveBeenCalled();
    const { xdr, networkDetails } = (simulateTransaction as Mock).mock
      .calls[0][0];
    expect(networkDetails).toBe(MAINNET_NETWORK_DETAILS);
    const tx = TransactionBuilder.fromXDR(xdr, Networks.PUBLIC);
    expect(tx).toHaveProperty("source", PUBLIC_KEY);
    expect(tx).toHaveProperty("sequence", "1");
    expect(tx.operations).toHaveLength(1);
    const op = tx.operations[0] as unknown as {
      type: string;
      func: {
        value: {
          contractAddress: unknown;
          functionName: { toString: () => string };
          args: unknown[];
        };
      };
    };
    expect(op.type).toBe("invokeHostFunction");
    const call = op.func.value;
    expect(
      Address.fromScAddress(call.contractAddress as never).toString(),
    ).toBe(POOL_ID);
    expect(call.functionName.toString()).toBe("get_reserve");
    expect(call.args).toHaveLength(1);
    expect(Address.fromScVal(call.args[0] as never).toString()).toBe(ASSET_ID);
  });

  it("returns what the pool can pay and what the app offers of it", async () => {
    (simulateTransaction as Mock).mockResolvedValue(reply(makeRetval()));

    // The reserve owes 982,707,264,219: the offer is 9,827,073 less.
    await expect(read()).resolves.toEqual({
      available: BigInt("230895465780"),
      payable: BigInt("230905292853"),
    });
  });

  it("is null, and silent, when the backend refuses", async () => {
    (simulateTransaction as Mock).mockResolvedValue({
      ok: false,
      response: "Error: x - boom",
    });

    await expect(read()).resolves.toBeNull();
    expect(captureException).not.toHaveBeenCalled();
  });

  it("is null, and silent, when the request rejects", async () => {
    (simulateTransaction as Mock).mockRejectedValue(new Error("offline"));

    await expect(read()).resolves.toBeNull();
    expect(captureException).not.toHaveBeenCalled();
  });

  it("is null, and silent, when the request times out", async () => {
    (simulateTransaction as Mock).mockReturnValue(
      new Promise<never>(() => undefined),
    );

    const result = read();
    vi.advanceTimersByTime(EARN_REQUEST_TIMEOUT_MS);

    await expect(result).resolves.toBeNull();
    expect(captureException).not.toHaveBeenCalled();
  });

  it("is null, and reported once, for a reply of the wrong shape", async () => {
    (simulateTransaction as Mock).mockResolvedValue(
      reply({ map: [entry("asset", { address: ASSET_ID })] }),
    );

    await expect(read()).resolves.toBeNull();
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(
      new Error("Unexpected get_reserve result shape"),
    );
  });
});
