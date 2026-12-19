import { useCallback, useRef } from "react";
import { captureException } from "@sentry/browser";

import { useGetHistory } from "helpers/hooks/useGetHistory";
import { NetworkDetails } from "@shared/constants/stellar";

/**
 * Re-reads an account's History into its cache, which Activity and a token's
 * Activity are built from. A read that fails is reported and leaves the cached
 * History as it is. The function it returns keeps its identity across renders.
 */
export const useRefreshHistory = () => {
  const { fetchData: fetchHistory } = useGetHistory();
  // `useGetHistory` hands out a new `fetchData` on every render, so it is
  // read from here, and effects that depend on the returned function don't
  // start over on every render.
  const fetchHistoryRef = useRef(fetchHistory);
  fetchHistoryRef.current = fetchHistory;

  return useCallback(
    (publicKey: string, networkDetails: NetworkDetails): Promise<void> =>
      // Asked to throw: otherwise a failed read comes back as an empty
      // History, which would replace the cached one.
      fetchHistoryRef
        .current(publicKey, networkDetails, false, { throwOnFailure: true })
        .then(
          () => undefined,
          (error) => {
            captureException(`Error refreshing History on Account - ${error}`);
          },
        ),
    [],
  );
};
