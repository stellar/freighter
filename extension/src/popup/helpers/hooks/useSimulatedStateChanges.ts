import { useEffect, useMemo, useState } from "react";

import {
  simulateStateChanges,
  SIMULATE_STATE_CHANGES_TIMEOUT_MS,
} from "@shared/api/helpers/simulateStateChanges";
import {
  SIMULATION_UNAVAILABLE,
  getDisplayableStateChanges,
  getStateChangeTokens,
  getStateChangesViewState,
} from "@shared/api/helpers/stateChanges";
import {
  CallNotPreviewed,
  SimulatedStateChange,
  SimulatedToken,
  SimulateStateChangesResult,
  SimulateStateChangesStatus,
  StateChangesViewState,
} from "@shared/api/types/state-changes";
import { NetworkDetails } from "@shared/constants/stellar";
import { emitMetric } from "helpers/metrics";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { TimeoutError, withTimeout } from "popup/helpers/withTimeout";

interface UseSimulatedStateChangesParams {
  /** The transaction to simulate. Set this or `authEntryXdr`, not both. */
  transactionXdr?: string;
  /** The auth entry preimage to simulate. */
  authEntryXdr?: string;
  /** The account asked to sign. */
  accountAddress?: string;
  networkDetails: NetworkDetails;
}

export interface SimulatedStateChangesView {
  state: StateChangesViewState;
  isLoading: boolean;
  /** The rows to show. Empty unless `state` is `CHANGES`. */
  changes: SimulatedStateChange[];
  tokens: Map<string, SimulatedToken>;
  /** False when the allowed calls could not be compared with the response. */
  callsCompared: boolean;
  callsNotPreviewed: CallNotPreviewed[];
}

const NO_TOKENS = new Map<string, SimulatedToken>();

/**
 * Simulates what a request would change on the signing account.
 *
 * The request is simulated once and not again while the inputs stay the same.
 * After `SIMULATE_STATE_CHANGES_TIMEOUT_MS` without an answer the result is
 * unavailable, so a slow backend never keeps a user from signing.
 */
export const useSimulatedStateChanges = ({
  transactionXdr,
  authEntryXdr,
  accountAddress,
  networkDetails,
}: UseSimulatedStateChangesParams): SimulatedStateChangesView => {
  const [settled, setSettled] = useState<{
    key: string;
    result: SimulateStateChangesResult;
  } | null>(null);

  const { networkPassphrase } = networkDetails;

  // Two requests at once is a caller error: neither is simulated.
  const hasBothRequests = !!authEntryXdr && !!transactionXdr;
  const xdr = hasBothRequests ? undefined : authEntryXdr || transactionXdr;
  const requestType = authEntryXdr ? "auth_entry" : "transaction";
  const key =
    xdr && accountAddress
      ? [networkPassphrase, accountAddress, requestType, xdr].join(":")
      : null;

  useEffect(() => {
    if (!key || !xdr || !accountAddress) return undefined;

    const controller = new AbortController();
    const startedAt = Date.now();
    let isDone = false;

    const settle = (result: SimulateStateChangesResult, timedOut: boolean) => {
      if (isDone) return;
      isDone = true;
      setSettled({ key, result });

      emitMetric(METRIC_NAMES.stateChangesSimulated, {
        request_type: requestType,
        result: getStateChangesViewState(result, networkPassphrase),
        timed_out: timedOut,
        duration_ms: Date.now() - startedAt,
      });
    };

    withTimeout(
      simulateStateChanges({
        ...(requestType === "auth_entry"
          ? { authEntryXdr: xdr }
          : { transactionXdr: xdr }),
        accountAddress,
        networkDetails,
        signal: controller.signal,
      }),
      SIMULATE_STATE_CHANGES_TIMEOUT_MS,
      "simulateStateChanges",
    )
      .then((result) => settle(result, false))
      .catch((error) => {
        settle(SIMULATION_UNAVAILABLE, error instanceof TimeoutError);
        controller.abort();
      });

    return () => {
      isDone = true;
      controller.abort();
    };
    // The key stands for the request, network included.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return useMemo(() => {
    const empty = {
      changes: [],
      tokens: NO_TOKENS,
      callsCompared: false,
      callsNotPreviewed: [],
    };

    if (!key) {
      return {
        ...empty,
        state: StateChangesViewState.UNAVAILABLE,
        isLoading: false,
      };
    }

    if (settled?.key !== key) {
      return {
        ...empty,
        state: StateChangesViewState.LOADING,
        isLoading: true,
      };
    }

    const { result } = settled;
    const state = getStateChangesViewState(result, networkPassphrase);
    if (
      result.status !== SimulateStateChangesStatus.OK ||
      state === StateChangesViewState.UNAVAILABLE
    ) {
      return { ...empty, state, isLoading: false };
    }

    return {
      state,
      isLoading: false,
      changes: getDisplayableStateChanges(result.response),
      tokens: getStateChangeTokens(result.response, networkPassphrase),
      callsCompared: result.response.calls_compared,
      callsNotPreviewed: result.response.calls_not_previewed,
    };
  }, [key, settled, networkPassphrase]);
};
