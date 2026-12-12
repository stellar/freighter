import React from "react";
import { Provider } from "react-redux";
import { act, renderHook, waitFor } from "@testing-library/react";

import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import {
  liquidityRead,
  makeDummyStore,
  TEST_PUBLIC_KEY,
} from "popup/__testHelpers__";
import {
  readBlendReserveLiquidity,
  WithdrawLiquidityRead,
} from "popup/helpers/blendLiquidity";
import { setDevLiquidityMode } from "popup/helpers/devLiquiditySwitch";
import {
  useWithdrawLiquidity,
  WithdrawLiquidityToken,
} from "popup/components/earn/hooks/useWithdrawLiquidity";

jest.mock("popup/helpers/blendLiquidity", () => ({
  ...jest.requireActual("popup/helpers/blendLiquidity"),
  readBlendReserveLiquidity: jest.fn(),
}));

const mockRead = readBlendReserveLiquidity as jest.MockedFunction<
  typeof readBlendReserveLiquidity
>;

const POOL_ID = "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD";
const OTHER_POOL_ID =
  "CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS";
const USDC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const XLM = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";

const usdc = (totalTokens = "5001223000"): WithdrawLiquidityToken => ({
  assetId: USDC,
  totalTokens,
});
const xlm: WithdrawLiquidityToken = { assetId: XLM, totalTokens: "1200000000" };

interface Params {
  poolId: string | null;
  tokens: WithdrawLiquidityToken[];
  isEnabled: boolean;
}

const renderLiquidity = (initialProps: Params) => {
  const store = makeDummyStore({
    auth: { publicKey: TEST_PUBLIC_KEY },
    settings: { networkDetails: MAINNET_NETWORK_DETAILS },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  );
  return renderHook((props: Params) => useWithdrawLiquidity(props), {
    initialProps,
    wrapper,
  });
};

/** A read that answers when the test says so. */
const deferredRead = () => {
  let answer: (value: WithdrawLiquidityRead | null) => void = () => {};
  const promise = new Promise<WithdrawLiquidityRead | null>((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
};

/** Lets every read that has answered reach the hook's state. */
const flush = () =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });

describe("useWithdrawLiquidity", () => {
  beforeEach(() => {
    mockRead.mockReset();
  });

  it("reads each token once when it opens, in parallel", async () => {
    const usdcRead = deferredRead();
    const xlmRead = deferredRead();
    mockRead.mockImplementation(({ assetId }) =>
      assetId === USDC ? usdcRead.promise : xlmRead.promise,
    );

    const { result } = renderLiquidity({
      poolId: POOL_ID,
      tokens: [usdc(), xlm],
      isEnabled: true,
    });

    // Both reads are out before either answers.
    expect(mockRead).toHaveBeenCalledTimes(2);
    expect(mockRead).toHaveBeenCalledWith({
      poolId: POOL_ID,
      assetId: USDC,
      publicKey: TEST_PUBLIC_KEY,
      networkDetails: MAINNET_NETWORK_DETAILS,
    });
    expect(mockRead).toHaveBeenCalledWith(
      expect.objectContaining({ poolId: POOL_ID, assetId: XLM }),
    );
    expect(result.current.isReading).toBe(true);
    expect(result.current.availableByAssetId).toEqual({});

    // Each value lands as its read answers; reading lasts until the last.
    await act(async () => {
      xlmRead.answer(liquidityRead(BigInt(7)));
    });
    await waitFor(() =>
      expect(result.current.availableByAssetId).toEqual({ [XLM]: BigInt(7) }),
    );
    expect(result.current.isReading).toBe(true);

    await act(async () => {
      usdcRead.answer(liquidityRead(BigInt(5)));
    });
    await waitFor(() => expect(result.current.isReading).toBe(false));
    expect(result.current.availableByAssetId).toEqual({
      [USDC]: BigInt(5),
      [XLM]: BigInt(7),
    });
    expect(mockRead).toHaveBeenCalledTimes(2);
  });

  // Interest lowers what the pool can pay every ledger: the screens size
  // everything by what the read offers, a margin below it.
  it("keeps what each read offers, never what the pool can pay", async () => {
    mockRead.mockImplementation(async ({ assetId }) =>
      assetId === USDC
        ? liquidityRead(BigInt(5), BigInt(15))
        : liquidityRead(BigInt(7), BigInt(17)),
    );

    const { result } = renderLiquidity({
      poolId: POOL_ID,
      tokens: [usdc(), xlm],
      isEnabled: true,
    });
    await waitFor(() => expect(result.current.isReading).toBe(false));

    expect(result.current.availableByAssetId).toEqual({
      [USDC]: BigInt(5),
      [XLM]: BigInt(7),
    });
  });

  it("reads nothing while disabled, or without a pool", async () => {
    mockRead.mockResolvedValue(liquidityRead(BigInt(5)));

    const { result, rerender } = renderLiquidity({
      poolId: POOL_ID,
      tokens: [usdc()],
      isEnabled: false,
    });
    await flush();
    expect(result.current.isReading).toBe(false);
    expect(result.current.availableByAssetId).toEqual({});

    rerender({ poolId: null, tokens: [usdc()], isEnabled: true });
    await flush();
    expect(result.current.isReading).toBe(false);
    expect(result.current.availableByAssetId).toEqual({});

    expect(mockRead).not.toHaveBeenCalled();
  });

  it("doesn't read again when only the totals change; reads again for a new token or pool", async () => {
    mockRead.mockResolvedValue(liquidityRead(BigInt(5)));

    const { result, rerender } = renderLiquidity({
      poolId: POOL_ID,
      tokens: [usdc()],
      isEnabled: true,
    });
    await waitFor(() => expect(result.current.isReading).toBe(false));
    expect(mockRead).toHaveBeenCalledTimes(1);

    // Positions refresh every 30 seconds with new totals: no new read.
    rerender({
      poolId: POOL_ID,
      tokens: [usdc("6000000000")],
      isEnabled: true,
    });
    await flush();
    expect(mockRead).toHaveBeenCalledTimes(1);
    expect(result.current.isReading).toBe(false);

    // A token joins: every token is read again.
    rerender({
      poolId: POOL_ID,
      tokens: [usdc("6000000000"), xlm],
      isEnabled: true,
    });
    await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(result.current.isReading).toBe(false));

    // The same tokens in another order are the same tokens.
    rerender({
      poolId: POOL_ID,
      tokens: [xlm, usdc("6000000000")],
      isEnabled: true,
    });
    await flush();
    expect(mockRead).toHaveBeenCalledTimes(3);

    // Another pool reads its own.
    rerender({
      poolId: OTHER_POOL_ID,
      tokens: [xlm, usdc("6000000000")],
      isEnabled: true,
    });
    await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(5));
    expect(mockRead).toHaveBeenLastCalledWith(
      expect.objectContaining({ poolId: OTHER_POOL_ID }),
    );
  });

  it("`setAvailable` replaces a token's value without a read", async () => {
    mockRead.mockResolvedValue(liquidityRead(BigInt(5)));

    const { result } = renderLiquidity({
      poolId: POOL_ID,
      tokens: [usdc()],
      isEnabled: true,
    });
    await waitFor(() =>
      expect(result.current.availableByAssetId).toEqual({ [USDC]: BigInt(5) }),
    );

    act(() => {
      result.current.setAvailable(USDC, BigInt(2));
    });

    expect(result.current.availableByAssetId).toEqual({ [USDC]: BigInt(2) });
    expect(mockRead).toHaveBeenCalledTimes(1);
  });

  it("keeps a token's value when a later read fails", async () => {
    mockRead
      .mockResolvedValueOnce(liquidityRead(BigInt(5)))
      .mockResolvedValue(null);

    const { result, rerender } = renderLiquidity({
      poolId: POOL_ID,
      tokens: [usdc()],
      isEnabled: true,
    });
    await waitFor(() =>
      expect(result.current.availableByAssetId).toEqual({ [USDC]: BigInt(5) }),
    );

    // A token joins, so USDC is read again, and that read fails.
    rerender({ poolId: POOL_ID, tokens: [usdc(), xlm], isEnabled: true });
    await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(result.current.isReading).toBe(false));

    expect(result.current.availableByAssetId).toEqual({
      [USDC]: BigInt(5),
      [XLM]: null,
    });
  });

  it("reports null when the first read fails", async () => {
    mockRead.mockResolvedValue(null);

    const { result } = renderLiquidity({
      poolId: POOL_ID,
      tokens: [usdc()],
      isEnabled: true,
    });
    await waitFor(() => expect(result.current.isReading).toBe(false));

    expect(result.current.availableByAssetId).toEqual({ [USDC]: null });
  });

  // A result for the pool the screen has left must not land on the pool it
  // shows now. The same guard drops results that land after unmount, which
  // React ignores without a trace, so no test can tell that case apart.
  it("drops a pool's results that land after it moved to another", async () => {
    const firstRead = deferredRead();
    const secondRead = deferredRead();
    mockRead
      .mockReturnValueOnce(firstRead.promise)
      .mockReturnValueOnce(secondRead.promise);

    const { result, rerender } = renderLiquidity({
      poolId: POOL_ID,
      tokens: [usdc()],
      isEnabled: true,
    });
    rerender({ poolId: OTHER_POOL_ID, tokens: [usdc()], isEnabled: true });
    expect(result.current.availableByAssetId).toEqual({});

    await act(async () => {
      secondRead.answer(liquidityRead(BigInt(7)));
    });
    await waitFor(() => expect(result.current.isReading).toBe(false));

    await act(async () => {
      firstRead.answer(liquidityRead(BigInt(3)));
    });
    await flush();

    expect(result.current.availableByAssetId).toEqual({ [USDC]: BigInt(7) });
    expect(result.current.isReading).toBe(false);
  });

  // Dev builds only: the Debug page's switch shapes each read as it lands.
  describe("with the dev liquidity switch", () => {
    afterEach(() => {
      setDevLiquidityMode("off");
    });

    it("shows half of each position under limited, against a read with plenty or a failed one", async () => {
      setDevLiquidityMode("limited");
      mockRead.mockImplementation(async ({ assetId }) =>
        assetId === USDC ? liquidityRead(BigInt("1000000000000")) : null,
      );

      const { result } = renderLiquidity({
        poolId: POOL_ID,
        tokens: [usdc(), xlm],
        isEnabled: true,
      });
      await waitFor(() => expect(result.current.isReading).toBe(false));

      // Half of 500.1223 USDC and of 120 XLM.
      expect(result.current.availableByAssetId).toEqual({
        [USDC]: BigInt("2500611500"),
        [XLM]: BigInt("600000000"),
      });
    });

    it("leaves the screen's read alone under drops_at_review", async () => {
      setDevLiquidityMode("drops_at_review");
      mockRead.mockResolvedValue(liquidityRead(BigInt(5), BigInt(15)));

      const { result } = renderLiquidity({
        poolId: POOL_ID,
        tokens: [usdc()],
        isEnabled: true,
      });
      await waitFor(() => expect(result.current.isReading).toBe(false));

      expect(result.current.availableByAssetId).toEqual({ [USDC]: BigInt(5) });
    });
  });
});
