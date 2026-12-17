import { captureException } from "@sentry/browser";

import { PASSPHRASE_TO_PRICE_NETWORK } from "@shared/constants/stellar";

import {
  SimulateStateChangesParams,
  SimulateStateChangesResult,
  SimulateStateChangesStatus,
} from "../types/state-changes";
import { fetchBackendV2 } from "./fetchBackendV2";
import { redactErrorBody } from "./redactErrorBody";
import {
  SIMULATION_UNAVAILABLE,
  parseRejectionCode,
  parseStateChangesResponse,
} from "./stateChanges";

/** How long a sign view waits for the simulation before it gives up. */
export const SIMULATE_STATE_CHANGES_TIMEOUT_MS = 3000;

/**
 * The request's own limit. It is longer than the sign view's wait so that
 * the view's timer always fires first and records the timeout.
 */
export const SIMULATE_STATE_CHANGES_REQUEST_TIMEOUT_MS =
  SIMULATE_STATE_CHANGES_TIMEOUT_MS + 2000;

/** How the background words a request it gave up on. */
const TIMED_OUT = "timed out";

const isTimeout = (body: unknown): boolean => {
  const error = (body as { error?: unknown } | null)?.error;

  return typeof error === "string" && error.includes(TIMED_OUT);
};

/**
 * Asks the backend what a transaction, or the call an auth entry allows,
 * would change on one account.
 *
 * It never throws. State changes that cannot be shown come back as a result, so
 * it cannot block signing.
 *
 * The request runs in the background, which `signal` cannot reach: an abort
 * only skips a request not yet sent and drops an answer that arrives late.
 */
export const simulateStateChanges = async (
  params: SimulateStateChangesParams,
): Promise<SimulateStateChangesResult> => {
  const { accountAddress, networkDetails, signal } = params;

  const network = PASSPHRASE_TO_PRICE_NETWORK[networkDetails.networkPassphrase];
  if (!network || signal?.aborted) return SIMULATION_UNAVAILABLE;

  const body = params.authEntryXdr
    ? { auth_entry_xdr: params.authEntryXdr, account_address: accountAddress }
    : {
        transaction_xdr: params.transactionXdr,
        account_address: accountAddress,
      };

  try {
    const { status, body: responseBody } = await fetchBackendV2({
      method: "POST",
      path: `/simulate-state-changes?network=${network}`,
      body: JSON.stringify(body),
      timeoutMs: SIMULATE_STATE_CHANGES_REQUEST_TIMEOUT_MS,
    });
    if (signal?.aborted) return SIMULATION_UNAVAILABLE;

    if (status === 200) {
      const response = parseStateChangesResponse(
        (responseBody as { data?: unknown } | null)?.data,
      );
      if (response) {
        return { status: SimulateStateChangesStatus.OK, response };
      }
    }

    const code = parseRejectionCode(responseBody);
    if (code) {
      return { status: SimulateStateChangesStatus.REJECTED, code };
    }

    // A slow backend is expected now and then, and the timeout is ours.
    if (!isTimeout(responseBody)) {
      captureException(
        `Failed to simulate state changes - ${status}: ${redactErrorBody(responseBody)}`,
      );
    }

    return SIMULATION_UNAVAILABLE;
  } catch (e) {
    if (signal?.aborted) return SIMULATION_UNAVAILABLE;

    const message = e instanceof Error ? e.message : String(e);
    if (!message.includes(TIMED_OUT)) {
      captureException(
        `Failed to reach the backend to simulate state changes - ${message}`,
      );
    }

    return SIMULATION_UNAVAILABLE;
  }
};
