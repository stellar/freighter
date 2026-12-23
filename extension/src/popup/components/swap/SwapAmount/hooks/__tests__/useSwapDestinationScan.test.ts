import type { Mock } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";

// Keep the real verdict logic (getAssetSecurityLevel / isBlockaidEnabled) so we
// exercise the actual UNABLE_TO_SCAN mapping; stub only the network scan.
vi.mock("popup/helpers/blockaid", async () => ({
  ...(await vi.importActual<typeof import("popup/helpers/blockaid")>(
    "popup/helpers/blockaid",
  )),
  scanAssetBulk: vi.fn(),
}));
// The hook reads the picker's in-session scan cache from this module.
vi.mock("popup/components/swap/SwapAsset/hooks/useSwapTokenLookup", () => ({
  getCachedAssetScan: vi.fn(),
}));

import { scanAssetBulk } from "popup/helpers/blockaid";
import { getCachedAssetScan } from "popup/components/swap/SwapAsset/hooks/useSwapTokenLookup";
import {
  DestinationTokenDetails,
  saveDestinationTokenDetails,
} from "popup/ducks/transactionSubmission";
import { SecurityLevel } from "popup/constants/blockaid";
import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { AppDispatch } from "popup/App";
import { useSwapDestinationScan } from "../useSwapDestinationScan";

const details = {
  tokenCode: "EVIL",
  issuer: "GEVIL",
  requiresTrustline: true,
  decimals: 7,
  securityLevel: undefined,
} as DestinationTokenDetails;
const id = "EVIL-GEVIL";

const renderScan = (dispatch: Mock) =>
  renderHook(() =>
    useSwapDestinationScan({
      destinationTokenDetails: details,
      networkDetails: MAINNET_NETWORK_DETAILS,
      dispatch: dispatch as unknown as AppDispatch,
    }),
  );

describe("useSwapDestinationScan", () => {
  afterEach(() => vi.clearAllMocks());

  it("resolves a failed recovery scan to UNABLE_TO_SCAN (no fail-open)", async () => {
    (getCachedAssetScan as Mock).mockReturnValue(undefined);
    (scanAssetBulk as Mock).mockResolvedValue(null);
    const dispatch = vi.fn();

    renderScan(dispatch);

    await waitFor(() => expect(dispatch).toHaveBeenCalled());
    expect(dispatch).toHaveBeenCalledWith(
      saveDestinationTokenDetails({
        ...details,
        securityLevel: SecurityLevel.UNABLE_TO_SCAN,
      }),
    );
  });

  it("resolves a flagged recovery scan to MALICIOUS", async () => {
    (getCachedAssetScan as Mock).mockReturnValue(undefined);
    (scanAssetBulk as Mock).mockResolvedValue({
      results: { [id]: { result_type: "Malicious" } },
    });
    const dispatch = vi.fn();

    renderScan(dispatch);

    await waitFor(() => expect(dispatch).toHaveBeenCalled());
    expect(dispatch).toHaveBeenCalledWith(
      saveDestinationTokenDetails({
        ...details,
        securityLevel: SecurityLevel.MALICIOUS,
      }),
    );
  });

  it("does not write a verdict for a superseded scan (unmounted mid-flight)", async () => {
    (getCachedAssetScan as Mock).mockReturnValue(undefined);
    let resolveScan: (value: unknown) => void = () => {};
    (scanAssetBulk as Mock).mockReturnValue(
      new Promise((resolve) => {
        resolveScan = resolve;
      }),
    );
    const dispatch = vi.fn();

    const { unmount } = renderScan(dispatch);
    unmount();

    await act(async () => {
      resolveScan({ results: { [id]: { result_type: "Malicious" } } });
    });

    expect(dispatch).not.toHaveBeenCalled();
  });
});
