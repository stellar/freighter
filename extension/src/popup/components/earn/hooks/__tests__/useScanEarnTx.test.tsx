import { renderHook } from "@testing-library/react";
import { captureException } from "@sentry/browser";
import { Networks } from "stellar-sdk";

import { INDEXER_URL } from "@shared/constants/mercury";
import {
  FUTURENET_NETWORK_DETAILS,
  MAINNET_NETWORK_DETAILS,
  NetworkDetails,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { emitMetric } from "helpers/metrics";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { fetchJson } from "popup/helpers/fetch";

import { useScanEarnTx } from "../useScanEarnTx";

jest.mock("popup/helpers/fetch", () => ({
  ...jest.requireActual("popup/helpers/fetch"),
  fetchJson: jest.fn(),
}));
jest.mock("@sentry/browser", () => ({
  ...jest.requireActual("@sentry/browser"),
  captureException: jest.fn(),
}));
jest.mock("helpers/metrics", () => ({
  ...jest.requireActual("helpers/metrics"),
  emitMetric: jest.fn(),
}));

const scanEarnTx = (networkDetails: NetworkDetails) => {
  const { result } = renderHook(() => useScanEarnTx());
  return result.current.scanEarnTx({
    xdr: "PREPARED",
    networkDetails,
    label: "Earn deposit scan",
  });
};

// Deposit's and Withdraw's simulate hooks both scan through this hook.
describe("useScanEarnTx", () => {
  beforeEach(() => jest.clearAllMocks());

  // Blockaid scans mainnet only, as for Send and Swap: elsewhere there is no
  // scan to fail, so nothing is asked for or reported, and Review goes on
  // without a verdict.
  it.each([
    ["testnet", TESTNET_NETWORK_DETAILS],
    ["futurenet", FUTURENET_NETWORK_DETAILS],
  ])(
    "asks Blockaid nothing on %s, and reports nothing",
    async (_label, networkDetails) => {
      await expect(scanEarnTx(networkDetails)).resolves.toBeNull();

      expect(fetchJson).not.toHaveBeenCalled();
      expect(captureException).not.toHaveBeenCalled();
      expect(emitMetric).not.toHaveBeenCalled();
    },
  );

  it("scans the prepared transaction on mainnet", async () => {
    const scan = { validation: { result_type: "Benign" } };
    (fetchJson as jest.Mock).mockResolvedValue({ data: scan, error: null });

    await expect(scanEarnTx(MAINNET_NETWORK_DETAILS)).resolves.toBe(scan);

    expect(fetchJson).toHaveBeenCalledTimes(1);
    expect(fetchJson).toHaveBeenCalledWith(`${INDEXER_URL}/scan-tx`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "internal",
        tx_xdr: "PREPARED",
        network: "PUBLIC",
      }),
    });
    expect(emitMetric).toHaveBeenCalledWith(
      METRIC_NAMES.blockaidScanCompleted,
      { scan_target: "transaction", result: "safe" },
    );
  });

  // Mainnet is decided by passphrase, never by the network's name.
  it("scans on a custom network that uses the mainnet passphrase", async () => {
    (fetchJson as jest.Mock).mockResolvedValue({
      data: { validation: { result_type: "Benign" } },
      error: null,
    });

    await scanEarnTx({
      network: "CUSTOM",
      networkName: "My node",
      networkUrl: "https://horizon.example.org",
      networkPassphrase: Networks.PUBLIC,
    });

    expect(fetchJson).toHaveBeenCalledWith(
      `${INDEXER_URL}/scan-tx`,
      expect.anything(),
    );
  });

  it("asks Blockaid nothing on a network named PUBLIC that isn't mainnet", async () => {
    await expect(
      scanEarnTx({
        ...MAINNET_NETWORK_DETAILS,
        networkPassphrase: Networks.TESTNET,
      }),
    ).resolves.toBeNull();

    expect(fetchJson).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();
  });

  it("still reports a mainnet scan that fails", async () => {
    const failure = new Error("Failed to fetch");
    (fetchJson as jest.Mock).mockRejectedValue(failure);

    await expect(scanEarnTx(MAINNET_NETWORK_DETAILS)).resolves.toBeNull();

    expect(captureException).toHaveBeenCalledWith(failure);
    expect(emitMetric).toHaveBeenCalledWith(METRIC_NAMES.blockaidScanFailed, {
      scan_target: "transaction",
      reason_code: "Failed to fetch",
    });
  });
});
