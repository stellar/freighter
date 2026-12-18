import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import BigNumber from "bignumber.js";

import { getTokenPrices } from "@shared/api/internal";
import { getCombinedAssetListData } from "@shared/api/helpers/token-list";
import { ApiTokenPrices, AssetIcons } from "@shared/api/types";
import {
  SimulatedToken,
  StateChangesViewState,
} from "@shared/api/types/state-changes";
import {
  MAINNET_NETWORK_DETAILS,
  NetworkDetails,
} from "@shared/constants/stellar";
import { getCanonicalFromAsset } from "helpers/stellar";
import { getTokensKey } from "popup/components/stateChanges/helpers/labels";
import { processCallsNotPreviewed } from "popup/components/stateChanges/helpers/processCallsNotPreviewed";
import { processRawStateChanges } from "popup/components/stateChanges/helpers/processRawStateChanges";
import { toAssetIconProps } from "popup/components/stateChanges/StateChangeTokenIcon";
import {
  NotPreviewedCall,
  StateChangeGroup,
} from "popup/components/stateChanges/types";
import { allAccountsSelector } from "popup/ducks/accountServices";
import { iconsSelector, tokensListsSelector } from "popup/ducks/cache";
import {
  isRemoteConfigInitializedSelector,
  signStateChangesEnabledSelector,
} from "popup/ducks/remoteConfig";
import { settingsSelector } from "popup/ducks/settings";
import { formatFiatAmount } from "popup/helpers/formatters";
import { resolveUnpersistedIcon } from "popup/helpers/resolveUnpersistedIcon";

import { useSimulatedStateChanges } from "./useSimulatedStateChanges";
import { useTokenLegitimacy } from "./useTokenLegitimacy";

interface UseStateChangeGroupsParams {
  /** The transaction to simulate. Set this or `authEntryXdr`, not both. */
  transactionXdr?: string;
  /** The auth entry preimage to simulate. */
  authEntryXdr?: string;
  /** The account asked to sign. */
  accountAddress?: string;
  /** Unset while the sign view is still loading it. */
  networkDetails?: NetworkDetails;
}

export interface StateChangeGroupsView {
  /** False while the feature is off: the sign view keeps its old layout. */
  isEnabled: boolean;
  state: StateChangesViewState;
  isLoading: boolean;
  groups: StateChangeGroup[];
  /** Icon URLs for the tokens in the groups. */
  icons: AssetIcons;
  networkPassphrase: string;
  /** The calls the request allows that the simulation did not use. */
  callsNotPreviewed: NotPreviewedCall[];
  hasCallsNotPreviewed: boolean;
  /**
   * True when the changes cannot be shown, so the section's own warning takes
   * the place of the warnings above it and they join it.
   */
  hasWarningsInSection: boolean;
  /**
   * Confirm waits for the state changes, so the user sees them first, and for
   * the flags that decide whether there are any to show.
   */
  isConfirmBlocked: boolean;
}

/** The id the price endpoint knows a token by: its canonical id. */
const getPriceId = (
  token: SimulatedToken,
  networkPassphrase: string,
): string => {
  const { code, issuerKey } = toAssetIconProps(token, networkPassphrase);

  return getCanonicalFromAsset(code, issuerKey);
};

/**
 * The state changes of a sign request, ready for the state changes section:
 * simulated, grouped into rows, with fiat values and token icons.
 */
export const useStateChangeGroups = ({
  transactionXdr,
  authEntryXdr,
  accountAddress,
  networkDetails,
}: UseStateChangeGroupsParams): StateChangeGroupsView => {
  const { t } = useTranslation();
  const isEnabled = useSelector(signStateChangesEnabledSelector);
  const isRemoteConfigReady = useSelector(isRemoteConfigInitializedSelector);
  const allAccounts = useSelector(allAccountsSelector);
  const cachedIcons = useSelector(iconsSelector);
  const cachedTokenLists = useSelector(tokensListsSelector);
  const { assetsLists } = useSelector(settingsSelector);

  const [prices, setPrices] = useState<ApiTokenPrices>({});
  const [fetchedIcons, setFetchedIcons] = useState<AssetIcons>({});

  const networkPassphrase =
    networkDetails?.networkPassphrase ??
    MAINNET_NETWORK_DETAILS.networkPassphrase;

  const { state, isLoading, changes, tokens, callsNotPreviewed } =
    useSimulatedStateChanges({
      transactionXdr: isEnabled ? transactionXdr : undefined,
      authEntryXdr: isEnabled ? authEntryXdr : undefined,
      // Without the network there is nothing to simulate yet.
      accountAddress: networkDetails ? accountAddress : undefined,
      networkDetails: networkDetails ?? MAINNET_NETWORK_DETAILS,
    });

  const changeTokens = useMemo(() => {
    const byId = new Map<string, SimulatedToken>();
    changes.forEach((change) => {
      const token =
        "token_id" in change && change.token_id
          ? tokens.get(change.token_id)
          : undefined;
      if (token) byId.set(token.token_id, token);
    });

    return [...byId.values()];
  }, [changes, tokens]);

  const { legitimacy, isLoading: isLegitimacyLoading } = useTokenLegitimacy(
    changeTokens,
    networkDetails,
  );

  // A change in the tokens is a change in this key.
  const tokensKey = getTokensKey(networkPassphrase, changeTokens);

  useEffect(() => {
    if (!networkDetails || changeTokens.length === 0) return undefined;

    let isCurrent = true;
    const controller = new AbortController();

    // A token without a price shows no fiat value.
    getTokenPrices(
      [
        ...new Set(
          changeTokens.map((token) => getPriceId(token, networkPassphrase)),
        ),
      ],
      networkDetails,
      controller.signal,
    )
      .then((result) => {
        if (isCurrent) setPrices(result);
      })
      .catch(() => {});

    const loadIcons = async () => {
      const icons: AssetIcons = {};
      let assetsListsData = cachedTokenLists || [];
      let hasLists = assetsListsData.length > 0;
      const getAssetsListsData = async () => {
        if (!hasLists) {
          assetsListsData = await getCombinedAssetListData({
            networkDetails,
            assetsLists,
            cachedAssetLists: cachedTokenLists,
          });
          hasLists = true;
        }

        return assetsListsData;
      };

      for (const token of changeTokens) {
        const { code, issuerKey, isSorobanToken } = toAssetIconProps(
          token,
          networkPassphrase,
        );
        // XLM's icon is bundled.
        if (!issuerKey) continue;

        // An entry, even an empty one, tells the icon its lookup is over.
        const canonical = getCanonicalFromAsset(code, issuerKey);
        try {
          const { icon } = await resolveUnpersistedIcon({
            code,
            issuerKey,
            contractId: token.token_id,
            cachedIcons,
            getAssetsListsData,
            networkDetails,
            skipIssuerLookup: isSorobanToken,
          });
          icons[canonical] = icon ?? "";
        } catch {
          // The token keeps its fallback icon.
          icons[canonical] = "";
        }
      }

      if (isCurrent) setFetchedIcons(icons);
    };
    loadIcons();

    return () => {
      isCurrent = false;
      controller.abort();
    };
    // The key stands for the tokens and the network.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokensKey]);

  const ownAccounts = useMemo(
    () =>
      (Array.isArray(allAccounts) ? allAccounts : []).map((account) => ({
        publicKey: account.publicKey,
        name: account.name,
      })),
    [allAccounts],
  );

  const groups = useMemo(
    () =>
      processRawStateChanges({
        changes,
        tokens,
        ownAccounts,
        t,
        getFiatValue: (token: SimulatedToken, amount: BigNumber) => {
          const price = prices[getPriceId(token, networkPassphrase)];

          return price?.currentPrice
            ? formatFiatAmount(
                new BigNumber(price.currentPrice).times(amount).toString(),
              )
            : null;
        },
        getLegitimacy: (token: SimulatedToken) =>
          legitimacy.get(token.token_id),
      }),
    [changes, tokens, ownAccounts, t, prices, networkPassphrase, legitimacy],
  );

  const notPreviewed = useMemo(
    () =>
      processCallsNotPreviewed({
        calls: callsNotPreviewed,
        tokens,
        ownAccounts,
        t,
      }),
    [callsNotPreviewed, tokens, ownAccounts, t],
  );

  // The rows wait for the marks, so a token is never shown before its warning.
  const isWaitingForMarks =
    state === StateChangesViewState.CHANGES && isLegitimacyLoading;
  const viewState = isWaitingForMarks ? StateChangesViewState.LOADING : state;
  const isViewLoading = isWaitingForMarks || isLoading;
  const shownCalls = isWaitingForMarks ? [] : notPreviewed;

  return {
    isEnabled,
    state: viewState,
    isLoading: isViewLoading,
    groups: isWaitingForMarks ? [] : groups,
    icons: fetchedIcons,
    networkPassphrase,
    callsNotPreviewed: shownCalls,
    hasCallsNotPreviewed: isEnabled && shownCalls.length > 0,
    hasWarningsInSection:
      isEnabled &&
      (viewState === StateChangesViewState.MAY_FAIL ||
        viewState === StateChangesViewState.UNAVAILABLE),
    isConfirmBlocked: !isRemoteConfigReady || (isEnabled && isViewLoading),
  };
};
