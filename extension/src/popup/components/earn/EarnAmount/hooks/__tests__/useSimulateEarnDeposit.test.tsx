import React from "react";
import { act, renderHook } from "@testing-library/react";

import { EARN_REQUEST_TIMEOUT_MS } from "@shared/constants/blend";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { RequestState } from "constants/request";
import { SimulateTxData } from "types/transactions";
import { Wrapper } from "popup/__testHelpers__";
import { buildAndSimulateBlendDeposit } from "popup/helpers/blendDeposit";
import { useScanTx } from "popup/helpers/blockaid";

import { useSimulateEarnDeposit } from "../useSimulateEarnDeposit";

jest.mock("popup/helpers/blendDeposit", () => ({
  buildAndSimulateBlendDeposit: jest.fn(),
}));
jest.mock("popup/helpers/blockaid", () => ({
  useScanTx: jest.fn(),
}));

const PARAMS = {
  publicKey: "G123",
  poolId: "CPOOL",
  assetId: "CASSET",
  amount: "10",
  decimals: 7,
  networkDetails: TESTNET_NETWORK_DETAILS,
  transactionFee: "0.00001",
  transactionTimeout: 180,
};

const renderSimulate = () =>
  renderHook(() => useSimulateEarnDeposit(), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <Wrapper state={{}} routes={["/"]}>
        {children}
      </Wrapper>
    ),
  });

describe("useSimulateEarnDeposit", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    (buildAndSimulateBlendDeposit as jest.Mock).mockResolvedValue({
      preparedTransaction: "PREPARED",
      // The envelope's resource fee, 15% above the simulation's.
      resourceFee: "1150",
      simulationResponse: { minResourceFee: "1000" },
    });
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it("reports the envelope's resource fee, the one signed, not the simulation's", async () => {
    (useScanTx as jest.Mock).mockReturnValue({
      scanTx: jest.fn().mockResolvedValue(null),
    });
    const { result } = renderSimulate();

    let payload: SimulateTxData | undefined;
    await act(async () => {
      payload = await result.current.simulate(PARAMS);
    });

    expect(payload?.resourceFee).toBe("0.000115");
    expect(payload?.inclusionFee).toBe("0.00001");
  });

  it("keeps a scan that answers in time", async () => {
    const scan = { simulation: { status: "Success" } };
    (useScanTx as jest.Mock).mockReturnValue({
      scanTx: jest.fn().mockResolvedValue(scan),
    });
    const { result } = renderSimulate();

    let payload: SimulateTxData | undefined;
    await act(async () => {
      payload = await result.current.simulate(PARAMS);
    });

    expect(payload?.scanResult).toBe(scan);
  });

  // A Blockaid scan that never answers would otherwise hold the amount screen
  // on its loading state forever.
  it("goes on without a scan that never answers, as an unscanned deposit", async () => {
    (useScanTx as jest.Mock).mockReturnValue({
      scanTx: jest.fn(() => new Promise(() => undefined)),
    });
    const { result } = renderSimulate();

    let payload: SimulateTxData | undefined;
    await act(async () => {
      const pending = result.current.simulate(PARAMS);
      await jest.advanceTimersByTimeAsync(EARN_REQUEST_TIMEOUT_MS);
      payload = await pending;
    });

    expect(payload?.transactionXdr).toBe("PREPARED");
    expect(payload?.scanResult).toBeNull();
    expect(result.current.state.state).toBe(RequestState.SUCCESS);
  });
});
