import { NetworkDetails } from "@shared/constants/stellar";

import { LedgerKeyAccounts } from "../types";
import { fetchBackendV2 } from "./fetchBackendV2";

const SEQUENCE_PATTERN = /^\d+$/;

/**
 * An account's current sequence number, from backend-v2's
 * `/ledger-key/accounts`, which reads the account's ledger entry from RPC on
 * each request (no cache).
 *
 * Unlike `getLedgerKeyAccounts`, which reports failures to Sentry and returns
 * `{}`, this throws: a backend failure or a missing account fails whatever is
 * being built. It reads `seq_num`, a base-10 string. `sequence_number` is a
 * JSON number the backend leaves at 0, and mainnet sequences are past what a
 * JS number holds exactly.
 */
export const getAccountSequence = async ({
  publicKey,
  networkDetails,
}: {
  publicKey: string;
  networkDetails: NetworkDetails;
}): Promise<string> => {
  const { status, body } = await fetchBackendV2({
    method: "POST",
    path: `/ledger-key/accounts?network=${networkDetails.network}`,
    body: JSON.stringify({ public_keys: [publicKey] }),
  });

  if (status !== 200) {
    throw new Error(`Failed to load the account - ${status}`);
  }

  const sequence = (body as { data?: Partial<LedgerKeyAccounts> } | null)?.data
    ?.ledger_key_accounts?.[publicKey]?.seq_num;
  if (typeof sequence !== "string" || !SEQUENCE_PATTERN.test(sequence)) {
    // The public key stays out of the message, which may reach Sentry.
    throw new Error("The account's sequence is missing from the backend reply");
  }
  return sequence;
};
