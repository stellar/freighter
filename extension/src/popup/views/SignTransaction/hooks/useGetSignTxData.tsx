import { useReducer, useRef, useState } from "react";

import {
  Account,
  AssetIcons,
  BlockAidScanTxResult,
  BlockAidScanSiteResult,
} from "@shared/api/types";
import { initialState, isError, reducer } from "helpers/request";
import { AccountBalances, useGetBalances } from "helpers/hooks/useGetBalances";
import {
  useScanTx,
  useAsyncSiteScan,
  useBlockaidOverrideState,
} from "popup/helpers/blockaid";
import {
  AppDataType,
  NeedsReRoute,
  useGetAppData,
} from "helpers/hooks/useGetAppData";
import {
  getCanonicalFromAsset,
  getTrustlineChangesForAccount,
  isMainnet,
} from "helpers/stellar";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { NetworkDetails } from "@shared/constants/stellar";
import { makeAccountActive } from "popup/ducks/accountServices";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch } from "popup/App";
import { signFlowAccountSelector } from "popup/helpers/account";
import { iconsSelector, tokensListsSelector } from "popup/ducks/cache";
import { getIconUrlFromIssuer } from "@shared/api/helpers/getIconUrlFromIssuer";
import { findTokenListIcon } from "@shared/api/helpers/getIconFromTokenList";
import { isContractId } from "popup/helpers/soroban";
import { getCombinedAssetListData } from "@shared/api/helpers/token-list";
import { settingsSelector } from "popup/ducks/settings";
import { TransactionBuilder } from "stellar-sdk";
import { AssetListResponse } from "@shared/constants/soroban/asset-list";

export interface ResolvedData {
  type: AppDataType.RESOLVED;
  scanResult: BlockAidScanTxResult | null;
  siteScanData: BlockAidScanSiteResult | null | undefined;
  blockaidOverrideState: string | null;
  balances: AccountBalances | null;
  publicKey: string;
  signFlowState: {
    allAccounts: Account[];
    accountNotFound: boolean;
    currentAccount: Account;
  };
  applicationState: APPLICATION_STATE;
  networkDetails: NetworkDetails;
  icons: AssetIcons;
}

type SignTxData = NeedsReRoute | ResolvedData;

function useGetSignTxData(
  scanOptions: {
    xdr: string;
    url: string;
  },
  balanceOptions: {
    showHidden: boolean;
    includeIcons: boolean;
  },
  accountToSign?: string,
  domain?: string,
) {
  const [state, dispatch] = useReducer(
    reducer<SignTxData, unknown>,
    initialState,
  );
  const reduxDispatch = useDispatch<AppDispatch>();

  const { fetchData: fetchAppData } = useGetAppData();
  const { fetchData: fetchBalances } = useGetBalances(balanceOptions);
  const cachedIcons = useSelector(iconsSelector);
  const cachedTokenLists = useSelector(tokensListsSelector);
  const { assetsLists } = useSelector(settingsSelector);
  const { scanTx } = useScanTx();
  const blockaidOverrideState = useBlockaidOverrideState() ?? null;
  // The site scan runs unawaited while `fetchData` keeps awaiting icon lookups,
  // so both write to the same reducer slot in an order we do not control. The
  // reducer full-replaces `data` (see `helpers/request.ts`), which means the
  // later dispatch owns the entire payload. These refs are the source of truth
  // for the two fields each writer would otherwise drop: reading `state` here
  // would not work, since `fetchData` closes over a stale render's copy.
  const siteScanDataRef = useRef<BlockAidScanSiteResult | null | undefined>(
    undefined,
  );
  const iconsRef = useRef<AssetIcons>({} as AssetIcons);
  const { scanSite } = useAsyncSiteScan<SignTxData>(
    domain,
    dispatch,
    (payload, scanData) => {
      // Type guard to ensure we're working with ResolvedData
      if (payload.type === AppDataType.RESOLVED) {
        siteScanDataRef.current = scanData;
        return {
          ...(payload as ResolvedData),
          siteScanData: scanData,
          // Carry whatever icons have been fetched so far, so a scan that
          // resolves after the final dispatch does not blank them out.
          icons: iconsRef.current,
        } as ResolvedData;
      }
      return payload;
    },
  );
  const [accountNotFound, setAccountNotFound] = useState(false);

  const fetchData = async (newPublicKey?: string) => {
    dispatch({ type: "FETCH_DATA_START" });
    // Clear both slots so a refetch never inherits the previous run's verdict
    // or icons.
    siteScanDataRef.current = undefined;
    iconsRef.current = {} as AssetIcons;
    try {
      if (newPublicKey) {
        await reduxDispatch(makeAccountActive({ publicKey: newPublicKey }));
      }
      const appData = await fetchAppData(false);
      if (isError(appData)) {
        throw new Error(appData.message);
      }

      if (appData.type === AppDataType.REROUTE) {
        dispatch({ type: "FETCH_DATA_SUCCESS", payload: appData });
        return appData;
      }

      const activePublicKey = appData.account.publicKey;
      const allAccounts = appData.account.allAccounts;
      const networkDetails = appData.settings.networkDetails;
      const isMainnetNetwork = isMainnet(networkDetails);

      // handle auto selecting the right account based on `accountToSign`
      let accountSwitch:
        | ReturnType<ReturnType<typeof makeAccountActive>>
        | undefined;
      let currentAccount = signFlowAccountSelector({
        allAccounts,
        publicKey: activePublicKey,
        accountToSign,
        setActiveAccount: (account: string) => {
          accountSwitch = reduxDispatch(
            makeAccountActive({ publicKey: account }),
          );
        },
      });

      if (!currentAccount) {
        setAccountNotFound(true);
      }

      // The account that signs. The signing thunk signs with the active
      // account, so wait for the switch to `accountToSign` to complete. If
      // the switch fails, the previous active account signs. Use this
      // account for all data about the selected account, so the screen
      // always shows the account that signs.
      let publicKey = activePublicKey;
      if (accountSwitch) {
        const switchResult = await accountSwitch;
        if (makeAccountActive.fulfilled.match(switchResult)) {
          publicKey = switchResult.payload.publicKey;
        } else {
          // Keep `currentAccount` the same as `publicKey`: both are the
          // previous active account.
          currentAccount =
            allAccounts.find(
              (account) => account.publicKey === activePublicKey,
            ) ?? currentAccount;
        }
      }

      // Fetch balances with soft failure handling - if this fails, we continue
      // without balance data (balance-related warnings will be skipped)
      let balancesResult: AccountBalances | null = null;
      try {
        const fetchResult = await fetchBalances(
          publicKey,
          isMainnetNetwork,
          networkDetails,
          false,
          true,
        );
        if (!isError<AccountBalances>(fetchResult)) {
          balancesResult = fetchResult;
        }
      } catch {
        // Balance fetch failed - continue without balance data
      }

      const scanResult = await scanTx(
        scanOptions.xdr,
        scanOptions.url,
        networkDetails,
      );

      const firstRenderPayload = {
        type: AppDataType.RESOLVED,
        balances: balancesResult,
        scanResult,
        siteScanData: undefined,
        blockaidOverrideState,
        publicKey,
        applicationState: appData.account.applicationState,
        networkDetails: appData.settings.networkDetails,
        signFlowState: {
          allAccounts,
          accountNotFound,
          currentAccount,
        },
        icons: {} as AssetIcons,
      } as ResolvedData;

      dispatch({ type: "FETCH_DATA_SUCCESS", payload: firstRenderPayload });

      // Fetch site scan data asynchronously without blocking UI
      scanSite(firstRenderPayload, networkDetails);

      // Add all icons needed for tx assets
      const icons = {} as { [code: string]: string };
      // Initialize with cached lists, but we'll fetch fresh data when needed for icon lookups
      let assetsListsData: AssetListResponse[] = cachedTokenLists || [];
      let hasFetchedAssetLists = assetsListsData.length > 0;

      // Fetch icons for asset diffs only if includeIcons is true
      if (
        balanceOptions.includeIcons &&
        scanResult &&
        "simulation" in scanResult &&
        scanResult.simulation &&
        scanResult.simulation.status === "Success" &&
        "assets_diffs" in scanResult.simulation
      ) {
        const diffs = scanResult.simulation.assets_diffs || {};
        const accountDiffs = diffs[publicKey] || [];
        for (const diff of accountDiffs) {
          if (
            "code" in diff.asset &&
            diff.asset.code &&
            "issuer" in diff.asset &&
            diff.asset.issuer
          ) {
            const key = diff.asset.issuer;
            const code = diff.asset.code;
            let canonical = getCanonicalFromAsset(code, key);
            // Cache, then token lists, then the issuer toml. Nothing this
            // dApp-driven, pre-approval flow resolves is persisted.
            const cachedIcon = cachedIcons[canonical];
            let icon = "";
            if (cachedIcon) {
              icon = cachedIcon;
            } else {
              if (!hasFetchedAssetLists) {
                assetsListsData = await getCombinedAssetListData({
                  networkDetails,
                  assetsLists,
                  cachedAssetLists: cachedTokenLists,
                });
                hasFetchedAssetLists = true;
              }
              const tokenListIcon = findTokenListIcon({
                issuerId: key,
                contractId: isContractId(key) ? key : undefined,
                code,
                assetsListsData,
              });
              if (tokenListIcon.icon && tokenListIcon.canonicalAsset) {
                icon = tokenListIcon.icon;
                canonical = tokenListIcon.canonicalAsset;
              } else {
                icon = await getIconUrlFromIssuer({
                  key,
                  code,
                  networkDetails,
                  cache: false,
                });
              }
            }
            if (icon) {
              icons[canonical] = icon;
            }
          }
        }
      }

      // Always fetch icons for changeTrust operations (regardless of includeIcons flag)
      const transaction = TransactionBuilder.fromXdr(
        scanOptions.xdr,
        networkDetails.networkPassphrase,
      );
      const trustlineChanges = getTrustlineChangesForAccount(
        transaction,
        publicKey,
      );
      if (trustlineChanges.length) {
        for (const trustChange of trustlineChanges) {
          if ("code" in trustChange.line) {
            const { code, issuer } = trustChange.line;
            let canonical = getCanonicalFromAsset(code, issuer);
            const cachedIcon = cachedIcons[canonical];
            let icon = "";
            if (cachedIcon) {
              icon = cachedIcon;
            } else {
              if (!hasFetchedAssetLists) {
                assetsListsData = await getCombinedAssetListData({
                  networkDetails,
                  assetsLists,
                  cachedAssetLists: cachedTokenLists,
                });
                hasFetchedAssetLists = true;
              }
              const tokenListIcon = findTokenListIcon({
                issuerId: issuer,
                contractId: isContractId(issuer) ? issuer : undefined,
                code,
                assetsListsData,
              });
              if (tokenListIcon.icon && tokenListIcon.canonicalAsset) {
                icon = tokenListIcon.icon;
                canonical = tokenListIcon.canonicalAsset;
              } else {
                icon = await getIconUrlFromIssuer({
                  key: issuer ?? "",
                  code,
                  networkDetails,
                  cache: false,
                });
              }
            }
            if (icon) {
              icons[canonical] = icon;
            }
          }
        }
      }

      iconsRef.current = icons;
      const payload = {
        type: AppDataType.RESOLVED,
        balances: balancesResult,
        scanResult,
        // Read the ref, not `firstRenderPayload` — the scan callback returns a
        // new object rather than mutating it, so that field is always the
        // initial `undefined` and would blank out a verdict already dispatched.
        siteScanData: siteScanDataRef.current,
        blockaidOverrideState: firstRenderPayload.blockaidOverrideState,
        publicKey,
        applicationState: appData.account.applicationState,
        networkDetails: appData.settings.networkDetails,
        icons,
        signFlowState: {
          allAccounts,
          accountNotFound,
          currentAccount,
        },
      } as ResolvedData;
      dispatch({ type: "FETCH_DATA_SUCCESS", payload });
      return payload;
    } catch (error) {
      dispatch({ type: "FETCH_DATA_ERROR", payload: error });
      return error;
    }
  };

  return {
    state,
    fetchData,
  };
}

export { useGetSignTxData };
