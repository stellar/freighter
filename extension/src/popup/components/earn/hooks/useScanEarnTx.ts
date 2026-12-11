import { EARN_REQUEST_TIMEOUT_MS } from "@shared/constants/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { useScanTx } from "popup/helpers/blockaid";
import { TimeoutError, withTimeout } from "popup/helpers/withTimeout";

// Blockaid's `url` is the originating dApp's URL. An in-wallet Earn
// transaction has no originating dApp, so use the same stub Send and Swap pass.
const SCAN_URL_STUB = "internal";

/**
 * The Blockaid scan of an Earn transaction, the deposit's and the
 * withdrawal's alike. Scan the PREPARED transaction, the one the user signs,
 * not the pre-assembly build. A scan that never answers counts as one that
 * failed: no result, which Review shows as unable to scan.
 */
export const useScanEarnTx = () => {
  const { scanTx } = useScanTx();

  const scanEarnTx = ({
    xdr,
    networkDetails,
    label,
  }: {
    xdr: string;
    networkDetails: NetworkDetails;
    /** Names the scan in a timeout's message. */
    label: string;
  }) =>
    withTimeout(
      scanTx(xdr, SCAN_URL_STUB, networkDetails),
      EARN_REQUEST_TIMEOUT_MS,
      label,
    ).catch((error) => {
      if (error instanceof TimeoutError) {
        return null;
      }
      throw error;
    });

  return { scanEarnTx };
};
