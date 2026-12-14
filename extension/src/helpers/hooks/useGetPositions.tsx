import { useCallback, useMemo, useReducer } from "react";
import { useDispatch, useStore } from "react-redux";
import { captureException } from "@sentry/browser";

import {
  emptyAccountPositions,
  getBlendPositions,
} from "@shared/api/helpers/blend";
import { AccountPositions } from "@shared/api/types/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { State } from "constants/request";
import { initialState, isCacheValid, reducer } from "helpers/request";
import { AppDispatch, AppState } from "popup/App";
import { positionsSelector, savePositions } from "popup/ducks/cache";
import { waitForPositionsAvailable } from "popup/components/earn/helpers/positionsAvailability";

export interface FetchPositionsParams {
  publicKey: string;
  networkDetails: NetworkDetails;
  /**
   * Per-call override for the hook-level `useCache` option, falling back to it
   * when omitted. Home passes false on every read: its load shows the cached
   * copy itself (`getCachedPositions`) while a fresh read runs, and its
   * refreshes always want a network hit.
   */
  useCache?: boolean;
}

/**
 * This account's positions from the cache, while the copy is inside the cache
 * window (`isCacheValid`, 3 minutes); null otherwise.
 */
export const getCachedPositions = (
  state: AppState,
  {
    publicKey,
    networkDetails,
  }: { publicKey: string; networkDetails: NetworkDetails },
): AccountPositions | null => {
  const entry = positionsSelector(state)[networkDetails.network]?.[publicKey];
  return entry && isCacheValid(entry) ? entry : null;
};

function useGetPositions({ useCache = true }: { useCache?: boolean } = {}) {
  const [state, dispatch] = useReducer(
    reducer<AccountPositions, Error>,
    initialState,
  );
  const reduxDispatch = useDispatch<AppDispatch>();
  const store = useStore<AppState>();

  const fetchData = useCallback(
    async ({
      publicKey,
      networkDetails,
      useCache: useCacheOverride,
    }: FetchPositionsParams): Promise<AccountPositions> => {
      dispatch({ type: "FETCH_DATA_START" });

      const shouldUseCache = useCacheOverride ?? useCache;

      // Earn only exists where we have an allowlisted pool, and the backend
      // 400s on any network outside PUBLIC/TESTNET. Resolve locally rather
      // than spending a request to be told so.
      //
      // Likewise while `positions_enabled` is off: the tab is hidden, and the
      // production backend may not serve positions yet. Read from the store at
      // call time, once the flags settle, so the 30-second refresh follows a
      // flag that changes mid-session.
      if (!(await waitForPositionsAvailable(store, networkDetails))) {
        const empty = emptyAccountPositions(publicKey);
        dispatch({ type: "FETCH_DATA_SUCCESS", payload: empty });
        return empty;
      }

      // Read the cache at call time rather than subscribing to it with
      // `useSelector`. `savePositions` always replaces `positionsData` with a
      // new object (Immer, on every write, for any network/publicKey), so a
      // subscription would give `fetchData` a new identity on every positions
      // write anywhere in the app — defeating the memoization below. Matches
      // `useGetCollectibles`, which reads its cache the same way.
      const entry = getCachedPositions(store.getState(), {
        publicKey,
        networkDetails,
      });
      if (shouldUseCache && entry) {
        dispatch({ type: "FETCH_DATA_SUCCESS", payload: entry });
        return entry;
      }

      try {
        const positions = await getBlendPositions({
          publicKey,
          networkDetails,
        });
        reduxDispatch(savePositions({ publicKey, networkDetails, positions }));
        dispatch({ type: "FETCH_DATA_SUCCESS", payload: positions });
        return positions;
      } catch (error) {
        const errorObj =
          error instanceof Error ? error : new Error(String(error));
        captureException(`Error fetching Blend positions - ${errorObj}`);
        dispatch({ type: "FETCH_DATA_ERROR", payload: errorObj });
        throw errorObj;
      }
    },
    // `store` is a stable reference from useStore, so listing it satisfies
    // exhaustive-deps without re-running the check.
    [useCache, reduxDispatch, store],
  );

  return useMemo(() => ({ state, fetchData }), [state, fetchData]);
}

export { useGetPositions };
export type UseGetPositionsReturn = {
  state: State<AccountPositions, Error>;
  fetchData: (params: FetchPositionsParams) => Promise<AccountPositions>;
};
