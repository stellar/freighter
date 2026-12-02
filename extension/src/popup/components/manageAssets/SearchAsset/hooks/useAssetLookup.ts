import { useReducer, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { captureException } from "@sentry/browser";

import { getTokenDetails } from "@shared/api/internal";
import { isSacContractExecutable } from "@shared/helpers/soroban/token";
import { isNativeContract } from "@shared/helpers/assetIdentity";
import { INDEXER_URL } from "@shared/constants/mercury";
import { isBulkScannableAssetId } from "@shared/helpers/blockaid";
import { BlockAidScanAssetResult } from "@shared/api/types";
import {
  buildNativeAssetRow,
  mapStellarExpertRecord,
  searchAsset,
  getVerifiedTokens,
  StellarExpertAssetRecord,
  VerifiedTokenRecord,
} from "popup/helpers/searchAsset";
import { splitVerifiedAssetCurrency } from "popup/helpers/assetList";
import { isContractId } from "popup/helpers/soroban";
import { initialState, reducer } from "helpers/request";
import { RequestState } from "constants/request";
import {
  scanAsset,
  MAX_ASSETS_TO_SCAN,
  useIsAssetSuspicious,
  useIsAssetMalicious,
} from "popup/helpers/blockaid";
import { settingsSelector } from "popup/ducks/settings";
import { ManageAssetCurrency } from "popup/components/manageAssets/ManageAssetRows";
import { NetworkDetails } from "@shared/constants/stellar";
import { getCombinedAssetListData } from "@shared/api/helpers/token-list";
import { getIconFromTokenLists } from "@shared/api/helpers/getIconFromTokenList";
import { tokensListsSelector, saveTokenLists } from "popup/ducks/cache";
import { AssetListResponse } from "@shared/constants/soroban/asset-list";
import { AppDispatch, store } from "popup/App";

interface AssetLookupDetails {
  isVerifiedToken: boolean;
  isVerificationInfoShowing: boolean;
  verifiedAssetRows: ManageAssetCurrency[];
  unverifiedAssetRows: ManageAssetCurrency[];
  verifiedLists: string[];
  blockaidScanResults: {
    [key: string]: BlockAidScanAssetResult;
  };
}

const DEFAULT_PAYLOAD: AssetLookupDetails = {
  isVerifiedToken: false,
  isVerificationInfoShowing: false,
  verifiedAssetRows: [],
  unverifiedAssetRows: [],
  verifiedLists: [],
  blockaidScanResults: {},
};

const useAssetLookup = () => {
  let isVerifiedToken = false;
  let isVerificationInfoShowing = false;
  let verifiedLists = [] as string[];
  const abortControllerRef = useRef<AbortController | null>(null);

  const reduxDispatch = useDispatch<AppDispatch>();
  const { assetsLists } = useSelector(settingsSelector);
  const isAssetSuspicious = useIsAssetSuspicious();
  const isAssetMalicious = useIsAssetMalicious();

  const [state, dispatch] = useReducer(
    reducer<AssetLookupDetails, unknown>,
    initialState,
  );

  const addBlockaidScanResults = async ({
    assetRows,
    payload,
    isVerifiedList,
    signal,
  }: {
    assetRows: ManageAssetCurrency[];
    payload: AssetLookupDetails;
    isVerifiedList: boolean;
    signal: AbortSignal;
  }) => {
    // scan the first few assets to see if they are suspicious
    // due to the length of time it takes to scan, we'll do it in consecutive chunks
    for (let i = 0; i < assetRows.length; i += MAX_ASSETS_TO_SCAN) {
      const chunk = assetRows.slice(i, i + MAX_ASSETS_TO_SCAN);
      const assetIds = chunk
        .filter(
          (record) =>
            record.code && record.issuer && !isContractId(record.issuer),
        )
        .map((record) => `${record.code}-${record.issuer}`)
        .filter(isBulkScannableAssetId);
      // The backend rejects a request with no ids, and that failure would stop
      // the scan before the chunks after this one (e.g. 10 contract tokens).
      if (!assetIds.length) {
        continue;
      }

      const url = new URL(`${INDEXER_URL}/scan-asset-bulk`);
      assetIds.forEach((assetId) => {
        url.searchParams.append("asset_ids", assetId);
      });
      const response = await fetch(url.href, { signal });
      const data = await response.json();
      const blockaidScanChunkResults: {
        [key: string]: BlockAidScanAssetResult;
      } = data.data.results;

      // take our scanned assets and update the assetRows with the new isSuspicious values
      const assetRowsAddendum = assetRows
        .slice(i, i + MAX_ASSETS_TO_SCAN)
        .map((row) => {
          const assetId = `${row.code}-${row.issuer}`;
          return {
            ...row,
            isSuspicious: blockaidScanChunkResults[assetId]
              ? isAssetSuspicious(blockaidScanChunkResults[assetId])
              : row.isSuspicious,
            isMalicious: blockaidScanChunkResults[assetId]
              ? isAssetMalicious(blockaidScanChunkResults[assetId])
              : row.isMalicious,
            blockaidData: blockaidScanChunkResults[assetId] ?? row.blockaidData,
          };
        });

      // insert our newly scanned rows into the existing data
      assetRows = [
        ...assetRows.slice(0, i),
        ...assetRowsAddendum,
        ...assetRows.slice(i + MAX_ASSETS_TO_SCAN),
      ];

      const rowsToUpdate = isVerifiedList
        ? "verifiedAssetRows"
        : "unverifiedAssetRows";

      // Both lists are scanned at once into the same payload, so write this
      // list's rows into it: each update then keeps the other list's verdicts.
      payload[rowsToUpdate] = assetRows;
      dispatch({
        type: "FETCH_DATA_SUCCESS",
        payload: { ...payload },
      });
    }
  };

  /*
   * Fetches token data for the given contract ID.
   * We have multiple ways to get token information, but this function
   * always returns an array of an ManageAssetCurrency object.
   * This array will always have one object in it because we'll always only have one result with a token lookup.
   *
   * @param {string} contractId - The contract ID to look up.
   * @returns {Promise<ManageAssetCurrency[]>}
   */
  const fetchTokenData = async (
    publicKey: string,
    contractId: string,
    isAllowListVerificationEnabled: boolean,
    networkDetails: NetworkDetails,
    assetsListsData: AssetListResponse[],
    signal: AbortSignal,
  ) => {
    let assetRows = [] as ManageAssetCurrency[];

    let verifiedTokens = [] as VerifiedTokenRecord[];

    // we already have native contract info, so just load it statically
    if (isNativeContract(contractId, networkDetails.networkPassphrase)) {
      // override our rules for verification for XLM
      isVerificationInfoShowing = false;

      assetRows = [buildNativeAssetRow(networkDetails)];

      return assetRows;
    }

    const tokenLookup = async () => {
      // lookup contract
      isVerifiedToken = false;
      const tokenDetailsResponse = await getTokenDetails({
        contractId,
        publicKey,
        networkDetails,
        signal,
      });

      const isSacContract = await isSacContractExecutable(
        contractId,
        networkDetails,
        signal,
      );

      if (!tokenDetailsResponse) {
        assetRows = [];
      } else {
        const issuer = isSacContract
          ? tokenDetailsResponse.name.split(":")[1] || ""
          : contractId; // get the issuer name, if applicable ,
        const scannedAsset = await scanAsset(
          `${tokenDetailsResponse.symbol}-${issuer}`,
          networkDetails,
          signal,
        ).catch(() => {
          if (signal.aborted) {
            return {} as BlockAidScanAssetResult;
          }
          return {} as BlockAidScanAssetResult;
        });
        assetRows = [
          {
            code: tokenDetailsResponse.symbol,
            contract: contractId,
            issuer,
            domain: "",
            name: tokenDetailsResponse.name,
            isSuspicious: isAssetSuspicious(scannedAsset),
            isMalicious: isAssetMalicious(scannedAsset),
            blockaidData: scannedAsset ?? undefined,
          },
        ];
      }
    };

    // If we're using asset lists, we can retrieve asset info from the list
    if (isAllowListVerificationEnabled) {
      // getVerifiedTokens will use cached data if provided, avoiding re-fetching
      verifiedTokens = await getVerifiedTokens({
        networkDetails,
        contractId,
        assetsLists,
        cachedAssetLists: assetsListsData,
      });

      try {
        if (verifiedTokens.length) {
          isVerifiedToken = true;
          verifiedLists = verifiedTokens[0].verifiedLists;
          assetRows = verifiedTokens.map((record: VerifiedTokenRecord) => ({
            code: record.code || record.contract,
            issuer: record.issuer || record.contract,
            image: record.icon,
            domain: record.domain,
            contract: record.contract,
          }));
        } else {
          // token not found on asset list, look up the details manually using RPC
          await tokenLookup();
        }
      } catch (e) {
        captureException(
          `Failed to fetch token details - ${JSON.stringify(e)}`,
        );
        console.error(e);
        return [];
      }
    } else {
      // Futurenet token lookup
      await tokenLookup();
    }
    isVerificationInfoShowing = isAllowListVerificationEnabled;
    return assetRows;
  };

  /*
   * Fetches data from Stellar Expert for the given asset.
   * Returns an array of ManageAssetCurrency objects for both classic
   * ({code}-{issuer}) and contract ID results.
   *
   * @param {string} asset - The asset to look up.
   * @returns {Promise<ManageAssetCurrency[]>}
   */
  const fetchStellarExpertData = async ({
    asset,
    networkDetails,
    signal,
  }: {
    asset: string;
    networkDetails: NetworkDetails;
    signal: AbortSignal;
  }): Promise<ManageAssetCurrency[]> => {
    const resJson = await searchAsset({
      asset,
      networkDetails,
      signal,
    }).catch((error) => {
      if (signal.aborted) {
        return { _embedded: { records: [] } };
      }
      // Rethrow as is: the message carries the backend's status and reply.
      throw error;
    });

    return resJson._embedded.records.map((record: StellarExpertAssetRecord) =>
      mapStellarExpertRecord(record, networkDetails),
    );
  };

  /*
   * Fetches data for the asset lookup.
   * If the asset is a contract ID, it fetches token data.
   * Otherwise, it fetches Stellar Expert data.
   * It also scans assets using BlockAid if enabled.
   *
   * @param {string} asset - The asset to look up.
   * @param {boolean} isBlockaidEnabled - Whether BlockAid is enabled.
   */
  const fetchData = async ({
    asset,
    isBlockaidEnabled,
    publicKey,
    isAllowListVerificationEnabled,
    networkDetails,
  }: {
    asset: string;
    isBlockaidEnabled: boolean;
    publicKey: string;
    isAllowListVerificationEnabled: boolean;
    networkDetails: NetworkDetails;
  }) => {
    // Cancel previous request
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const { signal } = controller;

    dispatch({ type: "FETCH_DATA_START" });

    if (!asset) {
      dispatch({
        type: "FETCH_DATA_SUCCESS",
        payload: DEFAULT_PAYLOAD,
      });
      return;
    }

    let assetRows: ManageAssetCurrency[] = [];
    const blockaidScanResults: { [key: string]: BlockAidScanAssetResult } = {};

    // Use cached data if available, otherwise fetch once and reuse
    // Read cache directly from store to get the latest value
    const currentCache = tokensListsSelector(store.getState());
    let assetsListsData: AssetListResponse[] = [];

    // Check cache first - use it if available
    if (currentCache?.length) {
      // Use cached data - no network calls
      assetsListsData = currentCache;
    } else {
      // Fetch only if cache is empty - fetch sequentially
      assetsListsData = await getCombinedAssetListData({
        networkDetails,
        assetsLists,
        cachedAssetLists: [], // Pass empty array to indicate no cache
      });

      // Save to cache for future use - this will persist for the session
      if (assetsListsData.length > 0) {
        reduxDispatch(saveTokenLists(assetsListsData));
      }
    }

    if (isContractId(asset)) {
      // for custom tokens, try to go down the the custom token flow
      try {
        assetRows = await fetchTokenData(
          publicKey,
          asset,
          isAllowListVerificationEnabled,
          networkDetails,
          assetsListsData,
          signal,
        );
      } catch (e) {
        captureException(
          `Failed to fetch token details - ${JSON.stringify(e)}`,
        );
        console.error(e);
        dispatch({ type: "FETCH_DATA_ERROR", payload: e });
        return;
      }
    } else {
      // otherwise, try to use stellar.expert to search for a classic asset
      try {
        assetRows = await fetchStellarExpertData({
          asset,
          networkDetails,
          signal,
        });
      } catch (error) {
        // The Error itself, not an interpolated string: stringifying an Error
        // gives "{}", which drops the status that tells a missing route (404)
        // from a rejected key (500) or StellarExpert being down (503).
        captureException(error, {
          tags: { operation: "searchAsset" },
          extra: { network: networkDetails.network },
        });
        console.error(error);
        dispatch({ type: "FETCH_DATA_ERROR", payload: DEFAULT_PAYLOAD });
        return;
      }
    }

    for (const assetRow of assetRows) {
      const key = assetRow.issuer!;
      const code = assetRow.code!;
      if (!assetRow.image) {
        const tokenListIcon = await getIconFromTokenLists({
          issuerId: key,
          contractId: assetRow.contract,
          code,
          assetsListsData,
        });
        if (tokenListIcon.icon && tokenListIcon.canonicalAsset) {
          assetRow.image = tokenListIcon.icon;
        }
      }
    }

    const { verifiedAssets, unverifiedAssets } =
      await splitVerifiedAssetCurrency({
        networkDetails,
        assets: assetRows,
        assetsListsDetails: assetsLists,
        cachedAssetLists: assetsListsData, // Use the fetched/cached data we already have
      });

    // A newer search replaced this one. Its answer can still land after the
    // newer search's results (the request runs in the background), so drop it.
    if (signal.aborted) {
      return;
    }

    const payload = {
      verifiedAssetRows: verifiedAssets,
      unverifiedAssetRows: unverifiedAssets,
      isVerifiedToken,
      isVerificationInfoShowing,
      verifiedLists,
      blockaidScanResults,
    };
    dispatch({ type: "FETCH_DATA_SUCCESS", payload });

    // If we want to gather Blockaid data about our assets, we'll fetch the data and then combine with our
    // asset rows so we have all of our information in one object
    if (isBlockaidEnabled && !isContractId(asset)) {
      // Shared by both scans below, so neither undoes the other's verdicts.
      const scannedPayload = { ...payload };
      if (verifiedAssets.length) {
        addBlockaidScanResults({
          assetRows: verifiedAssets,
          payload: scannedPayload,
          isVerifiedList: true,
          signal,
        }).catch(() => {
          if (signal.aborted) {
            return;
          }
        });
      }

      if (unverifiedAssets.length) {
        addBlockaidScanResults({
          assetRows: unverifiedAssets,
          payload: scannedPayload,
          isVerifiedList: false,
          signal,
        }).catch(() => {
          if (signal.aborted) {
            return;
          }
        });
      }
    }
  };

  return {
    fetchData,
    state,
  };
};

export { useAssetLookup, RequestState };
