import { useReducer, useRef } from "react";
import { useStore } from "react-redux";
import { captureException } from "@sentry/browser";
import { Account, AssetVisibility } from "@shared/api/types";
import { getBlendPositionsBatch } from "@shared/api/helpers/blend";
import { getHiddenAssets } from "@shared/api/internal";
import { initialState, isError, reducer } from "helpers/request";
import {
  AppDataType,
  NeedsReRoute,
  useGetAppData,
} from "helpers/hooks/useGetAppData";
import { isMainnet } from "helpers/stellar";
import { getTotalUsdLabel, omitHiddenBalances } from "popup/helpers/balance";
import {
  HomeTotalPositionsPart,
  HomeTotalTokensPart,
  getAccountRowLabel,
  getHomeTotal,
  HomePartStatus,
} from "popup/helpers/homeTotal";
import { waitForPositionsAvailable } from "popup/components/earn/helpers/positionsAvailability";
import { AppState } from "popup/App";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { AccountBalances, useGetBalances } from "helpers/hooks/useGetBalances";
import { NetworkDetails } from "@shared/constants/stellar";
import { useGetTokenPrices } from "helpers/hooks/useGetTokenPrices";

export interface ResolvedData {
  type: AppDataType.RESOLVED;
  publicKey: string;
  allAccounts: Account[];
  /** Absent until the account's batch settles; null is a row still counting. */
  accountValue?: Record<string, string | null>;
  applicationState: APPLICATION_STATE;
  isFetchingTokenPrices: boolean;
}

type GetWalletsData = NeedsReRoute | ResolvedData;

// the number of wallets that fit in the extension viewport at once
const BATCH_SIZE = 6;

/**
 * Each row's last settled label (null, a row still counting, isn't kept), by
 * network and account. Module state, so it outlives the sheet for as long as
 * the popup is open: each open starts its rows from these and replaces them
 * as batches land, so only a row with no value yet shimmers, as on mobile.
 * Keyed by network and passphrase, so a value never shows on another network.
 */
const settledRowValues = new Map<string, string>();

const settledRowKey = (
  { network, networkPassphrase }: NetworkDetails,
  publicKey: string,
) => `${network}|${networkPassphrase}|${publicKey}`;

/** The row's last settled label on this network, if it has one yet. */
export const getSettledRowValue = (
  networkDetails: NetworkDetails,
  publicKey: string,
): string | undefined =>
  settledRowValues.get(settledRowKey(networkDetails, publicKey));

export const resetSettledRowValuesForTests = () => settledRowValues.clear();

/**
 * Hidden assets for an account. Returns an empty map on error, so the total
 * still loads.
 */
const loadHiddenAssets = async ({
  activePublicKey,
  publicKey,
  network,
}: {
  activePublicKey: string;
  publicKey: string;
  network: string;
}): Promise<Record<string, AssetVisibility>> => {
  try {
    const { hiddenAssets, error } = await getHiddenAssets({
      activePublicKey,
      publicKey,
      network,
    });
    if (error) {
      throw new Error(error);
    }
    return hiddenAssets || {};
  } catch (error) {
    captureException(`Error loading hidden assets in wallets data - ${error}`);
    return {};
  }
};

function useGetWalletsData() {
  const [state, dispatch] = useReducer(
    reducer<GetWalletsData, unknown>,
    initialState,
  );
  const store = useStore<AppState>();
  // Numbers the reads. A read superseded by a newer one (the sheet closed and
  // reopened, or an account switched while batches were still running) must
  // not dispatch: its snapshot would replace the newer one's, with the old
  // active account.
  const latestRunRef = useRef(0);
  const { fetchData: fetchAppData } = useGetAppData();
  const { fetchData: fetchBalances } = useGetBalances({
    showHidden: true,
    includeIcons: false,
  });
  const { fetchData: fetchTokenPrices } = useGetTokenPrices();

  /**
   * One account's tokens, as the total's tokens part. The balances read skips
   * the Blockaid scan: nothing here shows a verdict.
   */
  const readTokens = async ({
    account,
    networkDetails,
    isMainnetNetwork,
    useCache,
    activePublicKey,
  }: {
    account: Account;
    networkDetails: NetworkDetails;
    isMainnetNetwork: boolean;
    useCache: boolean;
    activePublicKey: string;
  }): Promise<HomeTotalTokensPart> => {
    const failed: HomeTotalTokensPart = {
      status: HomePartStatus.FAILED,
      balances: [],
      isFunded: null,
      tokenPrices: null,
    };
    try {
      // Hidden assets are per account
      const hiddenAssets = await loadHiddenAssets({
        activePublicKey,
        publicKey: account.publicKey,
        network: networkDetails.network,
      });
      const balances = await fetchBalances(
        account.publicKey,
        isMainnetNetwork,
        networkDetails,
        useCache,
        true,
      );
      if (isError<AccountBalances>(balances)) {
        captureException(
          `Error loading account balances in wallets data - ${balances.message}`,
        );
        return failed;
      }

      // Hidden assets don't count, matching the Home total. Hiding is how
      // people deal with spam tokens, whose made-up prices would otherwise
      // inflate this total.
      const visibleBalances = omitHiddenBalances(
        balances.balances,
        hiddenAssets,
      );
      const prices = await fetchTokenPrices({
        publicKey: account.publicKey,
        balances: visibleBalances,
        networkDetails,
        useCache: true,
      });
      return {
        status: HomePartStatus.LOADED,
        balances: visibleBalances,
        isFunded: !!balances.isFunded,
        tokenPrices: prices.tokenPrices,
      };
    } catch (error) {
      captureException(
        `error loading account balances and token prices in wallets data - ${error}`,
      );
      return failed;
    }
  };

  /**
   * A batch's positions, one request for all its accounts, as each account's
   * positions part. A failed request fails this batch's parts only.
   */
  const readPositions = async ({
    accounts,
    networkDetails,
    isOffered,
  }: {
    accounts: Account[];
    networkDetails: NetworkDetails;
    isOffered: Promise<boolean>;
  }): Promise<Record<string, HomeTotalPositionsPart>> => {
    const partsWith = (part: HomeTotalPositionsPart) =>
      Object.fromEntries(accounts.map(({ publicKey }) => [publicKey, part]));

    if (!(await isOffered)) {
      return partsWith({
        status: HomePartStatus.NOT_OFFERED,
        positions: [],
        isUpdating: false,
      });
    }
    try {
      const byAddress = await getBlendPositionsBatch({
        publicKeys: accounts.map(({ publicKey }) => publicKey),
        networkDetails,
      });
      return Object.fromEntries(
        accounts.map(({ publicKey }) => [
          publicKey,
          {
            status: HomePartStatus.LOADED,
            positions: byAddress[publicKey].positions,
            isUpdating: false,
          },
        ]),
      );
    } catch (error) {
      captureException(`Error loading positions in wallets data - ${error}`);
      return partsWith({
        status: HomePartStatus.FAILED,
        positions: [],
        isUpdating: false,
      });
    }
  };

  /**
   * Reads one batch's tokens and positions side by side and returns its rows'
   * labels, once both have settled: a row shows nothing until then, and then
   * all of them together.
   */
  const readBatch = async ({
    accounts,
    networkDetails,
    isMainnetNetwork,
    useCache,
    activePublicKey,
    isOffered,
  }: {
    accounts: Account[];
    networkDetails: NetworkDetails;
    isMainnetNetwork: boolean;
    useCache: boolean;
    activePublicKey: string;
    isOffered: Promise<boolean>;
  }) => {
    const [tokenParts, positionParts] = await Promise.all([
      Promise.all(
        accounts.map((account) =>
          readTokens({
            account,
            networkDetails,
            isMainnetNetwork,
            useCache,
            activePublicKey,
          }),
        ),
      ),
      readPositions({ accounts, networkDetails, isOffered }),
    ]);
    const labels: Record<string, string | null> = {};
    accounts.forEach(({ publicKey }, index) => {
      labels[publicKey] = getAccountRowLabel(
        getHomeTotal({
          tokens: tokenParts[index],
          positions: positionParts[publicKey],
          hasPriceFeed: isMainnetNetwork,
          isWaitOver: true,
        }),
      );
    });
    return labels;
  };

  const fetchData = async (useCache = false) => {
    latestRunRef.current += 1;
    const runId = latestRunRef.current;
    const isLatest = () => latestRunRef.current === runId;
    const dispatchIfLatest: typeof dispatch = (action) => {
      if (isLatest()) {
        dispatch(action);
      }
    };
    dispatch({ type: "FETCH_DATA_START" });
    try {
      const appData = await fetchAppData(true);
      if (isError(appData)) {
        throw new Error(appData.message);
      }

      if (appData.type === AppDataType.REROUTE) {
        dispatchIfLatest({ type: "FETCH_DATA_SUCCESS", payload: appData });
        return appData;
      }

      const publicKey = appData.account.publicKey;
      const allAccounts = appData.account.allAccounts;
      const networkDetails = appData.settings.networkDetails;
      const isMainnetNetwork = isMainnet(networkDetails);

      const payload = {
        type: AppDataType.RESOLVED,
        publicKey,
        allAccounts,
        applicationState: appData.account.applicationState,
        isFetchingTokenPrices: isMainnetNetwork,
      } as ResolvedData;

      if (!isMainnetNetwork) {
        // No feed here, so nothing is fetched and every account's total is a
        // known zero. Filled in so the row never has to infer a missing entry.
        const noFeedLabel = getTotalUsdLabel({
          hasError: false,
          hasPriceFeed: false,
          isFunded: false,
        });
        payload.accountValue = Object.fromEntries(
          allAccounts.map((account) => [account.publicKey, noFeedLabel]),
        );
      }

      if (isMainnetNetwork) {
        // Each row starts from its last settled value; a row with none
        // shimmers from here until its batch lands.
        const settled: Record<string, string> = {};
        allAccounts.forEach((account) => {
          const value = getSettledRowValue(networkDetails, account.publicKey);
          if (value !== undefined) {
            settled[account.publicKey] = value;
          }
        });
        let current: ResolvedData = { ...payload, accountValue: settled };
        dispatchIfLatest({ type: "FETCH_DATA_SUCCESS", payload: current });
        const isOffered = waitForPositionsAvailable(store, networkDetails);
        for (let i = 0; i < allAccounts.length; i += BATCH_SIZE) {
          const labels = await readBatch({
            accounts: allAccounts.slice(i, i + BATCH_SIZE),
            networkDetails,
            isMainnetNetwork,
            useCache,
            activePublicKey: publicKey,
            isOffered,
          });
          if (!isLatest()) {
            break;
          }
          Object.entries(labels).forEach(([accountPublicKey, label]) => {
            if (label !== null) {
              settledRowValues.set(
                settledRowKey(networkDetails, accountPublicKey),
                label,
              );
            }
          });
          current = {
            ...current,
            accountValue: { ...current.accountValue, ...labels },
          };
          dispatchIfLatest({ type: "FETCH_DATA_SUCCESS", payload: current });
        }
        payload.accountValue = current.accountValue;
      }

      payload.isFetchingTokenPrices = false;
      dispatchIfLatest({ type: "FETCH_DATA_SUCCESS", payload });
      return payload;
    } catch (error) {
      dispatchIfLatest({
        type: "FETCH_DATA_ERROR",
        payload: error,
      });
      captureException(`Error loading wallets data - ${error}`);
      return error;
    }
  };

  return {
    state,
    fetchData,
  };
}

export { useGetWalletsData };
