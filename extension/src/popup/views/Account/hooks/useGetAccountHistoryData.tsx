import { useReducer, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";

import { RequestState } from "constants/request";
import { initialState, isError, reducer } from "helpers/request";
import { AccountBalances } from "helpers/hooks/useGetBalances";
import { HistoryResponse, useGetHistory } from "helpers/hooks/useGetHistory";
import { AssetOperations, sortOperationsByAsset } from "popup/helpers/account";
import {
  AppDataType,
  NeedsReRoute,
  useGetAppData,
} from "helpers/hooks/useGetAppData";
import { useTokenDetails } from "helpers/hooks/useTokenDetails";
import {
  homeDomainsSelector,
  saveDomainForIssuer,
  saveIconsForBalances,
  tokensListsSelector,
} from "popup/ducks/cache";
import { AppDispatch } from "popup/App";

interface ResolvedAccountHistoryData {
  type: AppDataType.RESOLVED;
  operationsByAsset: AssetOperations;
}

export type AccountHistoryData = NeedsReRoute | ResolvedAccountHistoryData;

function useGetAccountHistoryData() {
  const [state, dispatch] = useReducer(
    reducer<AccountHistoryData, unknown>,
    initialState,
  );
  const { fetchData: fetchAppData } = useGetAppData();
  const { fetchData: fetchHistory } = useGetHistory();
  const { fetchData: fetchTokenDetails } = useTokenDetails();
  const homeDomains = useSelector(homeDomainsSelector);
  const cachedTokenLists = useSelector(tokensListsSelector);
  const reduxDispatch = useDispatch<AppDispatch>();
  // Reads are numbered as they start: only the newest one lands, so a late
  // read for an account that was active before can't replace the new one's.
  const newestReadRef = useRef(0);
  const fetchData = async ({
    balances,
    useCache = false,
  }: {
    balances: AccountBalances;
    useCache?: boolean;
  }) => {
    newestReadRef.current += 1;
    const readNumber = newestReadRef.current;
    const isNewest = () => readNumber === newestReadRef.current;
    dispatch({ type: "FETCH_DATA_START" });
    try {
      const appData = await fetchAppData(true);
      if (isError(appData)) {
        throw new Error(appData.message);
      }

      if (appData.type === AppDataType.REROUTE) {
        if (!isNewest()) {
          return appData;
        }
        dispatch({ type: "FETCH_DATA_SUCCESS", payload: appData });
        return appData;
      }

      const publicKey = appData.account.publicKey;
      const networkDetails = appData.settings.networkDetails;

      const history = await fetchHistory(publicKey, networkDetails, useCache);

      if (isError<HistoryResponse>(history)) {
        throw new Error(history.message);
      }

      const cachedIcons = { ...(balances.icons || {}) };
      const cachedHomeDomains = {
        ...(homeDomains[networkDetails.network] || {}),
      };

      const payload = {
        type: AppDataType.RESOLVED,
        operationsByAsset: await sortOperationsByAsset({
          balances: balances.balances,
          operations: history,
          networkDetails: networkDetails,
          publicKey,
          fetchTokenDetails,
          icons: cachedIcons,
          homeDomains: cachedHomeDomains,
          cachedTokenLists,
        }),
      } as ResolvedAccountHistoryData;

      if (!isNewest()) {
        return payload;
      }

      // If we found new home domains and icons during iteration, save them to the cache

      reduxDispatch(saveIconsForBalances({ icons: cachedIcons }));
      reduxDispatch(
        saveDomainForIssuer({ networkDetails, homeDomains: cachedHomeDomains }),
      );

      dispatch({ type: "FETCH_DATA_SUCCESS", payload });
      return payload;
    } catch (error) {
      if (isNewest()) {
        dispatch({ type: "FETCH_DATA_ERROR", payload: error });
      }
      return error;
    }
  };

  return {
    state,
    fetchData,
  };
}

export { useGetAccountHistoryData, RequestState };
