import { useReducer, useRef } from "react";

import { NetworkDetails } from "@shared/constants/stellar";
import { ApiTokenPrices } from "@shared/api/types";
import { initialState, isError, reducer } from "helpers/request";
import { isMainnet } from "helpers/stellar";
import {
  AppDataType,
  NeedsReRoute,
  useGetAppData,
} from "helpers/hooks/useGetAppData";
import { AccountBalances, useGetBalances } from "helpers/hooks/useGetBalances";
import { useGetTokenPrices } from "helpers/hooks/useGetTokenPrices";

export interface ResolvedEarnAmount {
  type: AppDataType.RESOLVED;
  publicKey: string;
  networkDetails: NetworkDetails;
  balances: AccountBalances;
  tokenPrices: ApiTokenPrices;
}

export type EarnAmountData = NeedsReRoute | ResolvedEarnAmount;

/**
 * Balances and prices for the deposit amount screen.
 *
 * Deliberately does NOT refetch the earn catalog — the chosen asset, its rate
 * and the pool were captured when the token was picked and live in redux.
 * Refetching would let the rate shift under a user mid-entry.
 *
 * Loads again after a swap, and the screen may be the one showing then, with
 * the review sheet open over it. So, as the picker's list does, a refresh
 * keeps the loaded balances on screen until the new ones land, and keeps them
 * if it fails. Only a first load shows the spinner or the error.
 *
 * `loadCachedThenFresh` opens a screen on the balances Home last loaded, so it
 * draws at once, then fetches fresh ones behind them.
 */
export function useGetEarnAmountData() {
  const [state, dispatch] = useReducer(
    reducer<EarnAmountData, unknown>,
    initialState,
  );
  const { fetchData: fetchAppData } = useGetAppData();
  // Hidden tokens included: Earn's picker lists a token hidden on Home at its
  // balance, as mobile's does, so the deposit screen needs that balance to
  // deposit it.
  const { fetchData: fetchBalances } = useGetBalances({
    showHidden: true,
    includeIcons: true,
  });
  const { fetchData: fetchTokenPrices } = useGetTokenPrices();

  // Set when data lands rather than read from this render's state, so a
  // refresh chained onto the first load (which runs before the re-render)
  // still knows there is data on screen.
  const hasDataRef = useRef(false);

  const fetchData = async (
    useCache = false,
  ): Promise<EarnAmountData | Error> => {
    if (!hasDataRef.current) {
      dispatch({ type: "FETCH_DATA_START" });
    }
    try {
      const appData = await fetchAppData(useCache);
      if (isError(appData)) {
        throw new Error(appData.message);
      }

      if (appData.type === AppDataType.REROUTE) {
        dispatch({ type: "FETCH_DATA_SUCCESS", payload: appData });
        return appData;
      }

      const publicKey = appData.account.publicKey;
      const networkDetails = appData.settings.networkDetails;

      const balances = await fetchBalances(
        publicKey,
        isMainnet(networkDetails),
        networkDetails,
        useCache,
      );
      if (isError<AccountBalances>(balances)) {
        throw new Error(balances.message);
      }

      const fetchedTokenPrices = await fetchTokenPrices({
        publicKey,
        balances: balances.balances,
        networkDetails,
        useCache: true,
      });

      const payload: ResolvedEarnAmount = {
        type: AppDataType.RESOLVED,
        publicKey,
        networkDetails,
        balances,
        // The price fetch reports failure with null; the screen reads prices
        // unguarded, so normalize here as Swap's and Send's loaders do.
        tokenPrices: fetchedTokenPrices.tokenPrices || {},
      };

      dispatch({ type: "FETCH_DATA_SUCCESS", payload });
      hasDataRef.current = true;
      return payload;
    } catch (error) {
      if (!hasDataRef.current) {
        dispatch({ type: "FETCH_DATA_ERROR", payload: error });
      }
      throw new Error(`Failed to fetch earn amount data - ${error}`);
    }
  };

  // Cached balances first (fetched if the cache is stale), then fresh ones,
  // with no spinner between. A failure is already in `state`: the first
  // load's as the error screen, the refresh's as the balances kept.
  const loadCachedThenFresh = async () => {
    try {
      const cached = await fetchData(true);
      if (!isError(cached) && cached.type === AppDataType.RESOLVED) {
        await fetchData();
      }
    } catch {
      // See above.
    }
  };

  return { state, fetchData, loadCachedThenFresh };
}
