import React, { useEffect, useRef, useContext, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { Notification } from "@stellar/design-system";
import { useTranslation } from "react-i18next";
import { isEqual } from "lodash";
import { toast } from "sonner";

import {
  settingsSorobanSupportedSelector,
  settingsSelector,
  settingsNetworkDetailsSelector,
} from "popup/ducks/settings";
import { View } from "popup/basics/layout/View";
import {
  accountNameSelector,
  publicKeySelector,
} from "popup/ducks/accountServices";
import { resetSubmission } from "popup/ducks/transactionSubmission";
import { canShowPositionsSelector } from "popup/components/earn/helpers/positionsAvailability";
import { closeWindow, navigateTo, openTab } from "popup/helpers/navigate";
import { isFullscreenMode } from "popup/helpers/isFullscreenMode";
import { useSwapTopTokensPrewarm } from "popup/helpers/useSwapTopTokensPrewarm";

import { AccountAssets } from "popup/components/account/AccountAssets";
import { AccountCollectibles } from "popup/components/account/AccountCollectibles";
import { AccountPositions } from "popup/components/account/AccountPositions";
import { AccountHeader } from "popup/components/account/AccountHeader";
import { InlineAddButton } from "popup/components/account/InlineAddButton";
import { useHiddenCollectibles } from "popup/components/account/hooks/useHiddenCollectibles";
import { Loading } from "popup/components/Loading";
import { NotFundedMessage } from "popup/components/account/NotFundedMessage";

import { isMainnet } from "helpers/stellar";
import { onAccountValue } from "helpers/accountFunding";
import { newTabHref } from "helpers/urls";
import { getTotalUsd, getTotalUsdLabel } from "popup/helpers/balance";
import { BlendCatalogPool, PoolPosition } from "@shared/api/types/blend";
import { projectAnnualEarnings } from "popup/components/earn/helpers/earnProjection";
import { PositionTokenRow } from "popup/components/earn/helpers/positionRows";
import { seedEarnDeposit } from "popup/components/earn/helpers/seedEarnDeposit";
import {
  seedEarnWithdraw,
  toEarnWithdrawSeed,
} from "popup/components/earn/helpers/seedEarnWithdraw";
import { reRouteOnboarding } from "popup/helpers/route";
import { useDataConsentPrompt } from "popup/helpers/dataConsentPrompt";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { ROUTES } from "popup/constants/routes";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { AccountBalances } from "helpers/hooks/useGetBalances";
import { MultiPaneSlider } from "popup/components/SlidingPaneSwitcher";
import {
  EARN_PREFILL_QUERY,
  EARN_SOURCE,
  EARN_SOURCE_KEY,
} from "popup/constants/earn";
import { trackPositionsEmptyCtaSelected } from "popup/metrics/positions";
import {
  POOL_FROZEN_INFO_SOURCE,
  PoolFrozenInfoSource,
  trackEarnPoolFrozenInfoOpened,
} from "popup/metrics/earn";
import { PoolFrozenSheet } from "popup/components/earn/PoolFrozen";
import { isPoolFrozen } from "popup/components/earn/helpers/poolStatus";
import { getBlendPoolId } from "@shared/constants/blend";

import { useGetAccountData, RequestState } from "./hooks/useGetAccountData";
import { useGetAccountHistoryData } from "./hooks/useGetAccountHistoryData";
import {
  useGetIcons,
  RequestState as IconsRequestState,
} from "./hooks/useGetIcons";
import { useStableSortedBalances } from "./hooks/useStableSortedBalances";
import { AccountTabsContext, TabsList } from "./contexts/activeTabContext";

import "popup/metrics/authServices";
import "./styles.scss";

export const Account = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const isSorobanSuported = useSelector(settingsSorobanSupportedSelector);
  const { userNotification } = useSelector(settingsSelector);
  const currentAccountName = useSelector(accountNameSelector);
  // Fallback for the error state, where the fetch yields no data. The account
  // name already came from Redux, so without this the header rendered a named
  // account with a blank identicon (and a copy button holding "").
  const reduxPublicKey = useSelector(publicKeySelector);
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const { activeTab, setActiveTab } = useContext(AccountTabsContext);
  const canShowPositions = useSelector(canShowPositionsSelector);
  const [isDepositUnavailableOpen, setIsDepositUnavailableOpen] =
    useState(false);

  // The Positions button is hidden while its flag is off and where Earn is
  // unsupported. Switching networks while that tab is active, or a `?tab=`
  // link to it, would otherwise leave the pane on screen with no button to
  // switch away from it.
  useEffect(() => {
    if (activeTab === TabsList.POSITIONS && !canShowPositions) {
      setActiveTab(TabsList.TOKENS);
    }
  }, [activeTab, canShowPositions, setActiveTab]);

  const isFullscreenModeEnabled = isFullscreenMode();
  const {
    state: accountData,
    fetchData,
    refreshAppData,
    refreshBalances,
    refreshPositionData,
  } = useGetAccountData({
    showHidden: false,
    includeIcons: false,
  });
  const { state: historyData, fetchData: fetchHistoryData } =
    useGetAccountHistoryData();

  const { state: iconsData, fetchData: fetchIconsData } = useGetIcons();
  const {
    refreshHiddenCollectibles,
    isCollectibleHidden,
    isHiddenCollectiblesLoading,
  } = useHiddenCollectibles();

  // Warm the swap top-tokens cache in the background so the first Swap entry
  // paints Popular instantly; no-op on testnet / when already cached.
  useSwapTopTokensPrewarm();

  const previousAccountBalancesRef = useRef<AccountBalances | null>(null);
  const sorobanErrorShownRef = useRef(false);
  // Home renders again when the feature flags settle, which can land before
  // the redirect below does: onboarding goes to one tab, not one per render.
  const hasHandedOffRef = useRef(false);

  useEffect(() => {
    const getData = async () => {
      await fetchData({ useAppDataCache: false });
    };
    getData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isSorobanSuported && !sorobanErrorShownRef.current) {
      toast.info(t("Soroban is temporarily experiencing issues"), {
        description: t(
          "You may not be able to transact with Soroban smart contracts or see your Soroban tokens at this time.",
        ),
      });
      sorobanErrorShownRef.current = true;
    } else if (isSorobanSuported) {
      sorobanErrorShownRef.current = false;
    }
  }, [isSorobanSuported, t]);

  const accountBalances =
    accountData.state === RequestState.SUCCESS &&
    accountData.data.type === AppDataType.RESOLVED
      ? accountData.data?.balances
      : null;

  const isScanAppended =
    accountData.state === RequestState.SUCCESS &&
    accountData.data.type === AppDataType.RESOLVED
      ? accountData.data?.isScanAppended
      : false;

  // Derive `balances` and `tokenPrices` *before* the early returns below
  // so that `useStableSortedBalances` is called unconditionally on every
  // render (Rules of Hooks). When `accountData` is in `RequestState.ERROR`
  // its reducer sets `data: null`, so `accountBalances` is null and we
  // pass an empty list — the helpers below stay safe and the error UI
  // farther down can still render.
  const balances = accountBalances?.balances ?? [];
  const tokenPrices =
    accountData.state === RequestState.SUCCESS &&
    accountData.data.type === AppDataType.RESOLVED
      ? accountData.data?.tokenPrices
      : undefined;
  const sortedBalances = useStableSortedBalances(balances, tokenPrices);

  // Funding detection for the active account. It reads the same balances
  // and prices as the hero total, so it adds no request. Only a resolved
  // fetch reaches here; a failed fetch sets no data.
  const resolvedPublicKey =
    accountData.state === RequestState.SUCCESS &&
    accountData.data.type === AppDataType.RESOLVED
      ? accountData.data.publicKey
      : null;
  const resolvedNetworkDetails =
    accountData.state === RequestState.SUCCESS &&
    accountData.data.type === AppDataType.RESOLVED
      ? accountData.data.networkDetails
      : null;
  // Not while Home is about to send an unfinished wallet back to onboarding.
  useDataConsentPrompt(
    accountData.state === RequestState.SUCCESS &&
      accountData.data.type === AppDataType.RESOLVED &&
      accountData.data.applicationState ===
        APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
  );
  useEffect(() => {
    if (!accountBalances || !resolvedPublicKey || !resolvedNetworkDetails) {
      return;
    }
    onAccountValue({
      publicKey: resolvedPublicKey,
      networkDetails: resolvedNetworkDetails,
      input: {
        isFunded: accountBalances.isFunded,
        balances: accountBalances.balances,
        tokenPrices,
        hasBalanceError: !!(
          accountBalances.error?.horizon || accountBalances.error?.soroban
        ),
      },
    });
    // Runs only when new balances or prices arrive. The key and network
    // come with the same data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountBalances, tokenPrices]);

  useEffect(() => {
    const getData = async () => {
      if (accountBalances && !isScanAppended) {
        // tie refresh history data to account balances requests
        await fetchHistoryData({ balances: accountBalances });
      }
    };
    getData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountBalances]);

  useEffect(() => {
    const getData = async () => {
      if (
        accountBalances &&
        !isEqual(accountBalances, previousAccountBalancesRef.current) && // unless balances have changed, don't fetch icons; the cache should be hydrated already
        !isScanAppended // start fetching icons on the first scan-less balance fetch
      ) {
        previousAccountBalancesRef.current = accountBalances;

        await fetchIconsData();
      }
    };
    getData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountBalances]);

  if (
    accountData.state === RequestState.IDLE ||
    accountData.state === RequestState.LOADING
  ) {
    return <Loading />;
  }

  const hasError = accountData.state === RequestState.ERROR;

  if (accountData.data?.type === AppDataType.REROUTE) {
    if (accountData.data.shouldOpenTab && !hasHandedOffRef.current) {
      hasHandedOffRef.current = true;
      openTab(newTabHref(accountData.data.routeTarget));
      closeWindow();
    }
    return (
      <Navigate
        to={`${accountData.data.routeTarget}${location.search}`}
        state={{ from: location }}
        replace
      />
    );
  }

  if (!hasError) {
    reRouteOnboarding({
      type: accountData.data.type,
      applicationState: accountData.data?.applicationState,
      state: accountData.state,
    });
  }

  const resolvedData = accountData.data;
  const resolvedIcons =
    iconsData?.state === IconsRequestState.SUCCESS &&
    iconsData?.data?.type === AppDataType.RESOLVED
      ? iconsData?.data?.icons
      : {};

  const isFunded = !!resolvedData?.balances?.isFunded;
  const canUseFriendbot = !!resolvedData?.networkDetails?.friendbotUrl;
  const collections = resolvedData?.collectibles?.collections ?? [];
  // Deliberately the non-blanking refresh rather than `fetchData`. Asset
  // Details calls this from its own close handler -- the X, and after Hide as
  // well as after Remove -- and a full fetch resets the screen to LOADING,
  // which replaced Home with a full-screen spinner every time a token sheet
  // was dismissed.
  const reloadBalances = () => refreshBalances();
  // What the account holds, hidden tokens included: a position's token screen
  // looks for its token's trustline here. Unknown until the balances load,
  // and while Horizon fails, since its classic balances are then missing and
  // every trustline would read as removed.
  const heldBalances =
    accountBalances && !accountBalances.error?.horizon
      ? (accountBalances.unfilteredBalances ?? accountBalances.balances)
      : null;

  const { totalUsd: totalBalanceUsd, hasPrices } = getTotalUsd(
    tokenPrices ?? {},
    balances,
  );
  // The hero is never hidden; see getTotalUsdLabel for which of a total, a
  // zero or the placeholder it shows. The network comes from Redux because
  // `resolvedData` is null once the fetch has failed.
  const roundedTotalBalanceUsd = getTotalUsdLabel({
    hasError,
    hasPriceFeed: isMainnet(networkDetails),
    isFunded,
    hasPrices,
    totalUsd: totalBalanceUsd,
  });

  const activeAllowList =
    resolvedData?.allowList?.[resolvedData?.networkDetails?.networkName]?.[
      resolvedData?.publicKey
    ] ?? [];

  // An empty `collections` means "owns none" only once the request lands, so that
  // tab spins until it does. Guarded on `resolvedData`: a failed fetch discards
  // the result, and waiting on it would spin forever.
  //
  // The visibility map is a second, independent request, and the grid filters
  // against it -- so painting before it lands flashes every hidden collectible
  // back into view. The hook reports a failed fetch as loaded, so this cannot
  // spin forever either: an unfiltered grid beats a permanent loader.
  const isCollectiblesLoading =
    (!!resolvedData && !resolvedData.hasLoadedCollectibles) ||
    isHiddenCollectiblesLoading;

  // Feeds the Positions tab's empty-state card, the only place it shows. Null
  // until Home has read `earnOptions` (useGetAccountData).
  const projection = projectAnnualEarnings({
    options: resolvedData?.earnOptions ?? null,
    balances,
    tokenPrices,
    networkDetails,
  });

  // Earn's pool frozen: Home's entries into Earn say so here instead of
  // opening Earn, which would have nothing to deposit into. Unset while the
  // pool takes deposits, or its status isn't known yet.
  const earnPool =
    (resolvedData?.pools ?? []).find(
      (pool) => pool.id === getBlendPoolId(networkDetails),
    ) ?? null;
  const onDepositUnavailable =
    earnPool && isPoolFrozen(earnPool)
      ? (source: PoolFrozenInfoSource) => {
          setIsDepositUnavailableOpen(true);
          trackEarnPoolFrozenInfoOpened({
            poolId: earnPool.id,
            poolStatus: earnPool.status,
            source,
          });
        }
      : undefined;

  const onDepositFromPosition = (
    row: PositionTokenRow,
    pool: BlendCatalogPool,
  ) => {
    // A fresh submission, then the same seed the token picker uses.
    dispatch(resetSubmission());
    seedEarnDeposit(dispatch, { pool, token: row });
    navigateTo(
      ROUTES.earn,
      navigate,
      `${EARN_PREFILL_QUERY}&${EARN_SOURCE_KEY}=${EARN_SOURCE.POSITION_ROW}`,
    );
  };

  // Position details' Deposit: Earn as the tab's Deposit opens it, its intro
  // first for anyone who hasn't seen it, then the token picker. The picker
  // lists Earn's one pool, the only pool whose screen offers Deposit.
  const onDepositFromPool = () =>
    navigateTo(
      ROUTES.earn,
      navigate,
      `?${EARN_SOURCE_KEY}=${EARN_SOURCE.POOL_CARD}`,
    );

  // A token screen's Withdraw: the withdrawal, seeded for the account and
  // network these positions were read for, which its route holds it to.
  const onWithdrawFromPosition = (
    row: PositionTokenRow,
    position: PoolPosition,
  ) => {
    const seed = toEarnWithdrawSeed({
      row,
      position,
      publicKey: resolvedData?.publicKey || reduxPublicKey,
      networkDetails: resolvedData?.networkDetails ?? networkDetails,
    });
    if (seed) {
      seedEarnWithdraw(dispatch, seed);
      navigateTo(ROUTES.earnWithdraw, navigate);
    }
  };

  return (
    <>
      <AccountHeader
        allowList={activeAllowList}
        currentAccountName={currentAccountName}
        publicKey={resolvedData?.publicKey || reduxPublicKey}
        onAllowListRemove={refreshAppData}
        onAccountChanged={async (updatedValues: { publicKey: string }) => {
          await fetchData({
            useAppDataCache: false,
            updatedAppData: updatedValues,
            shouldForceBalancesRefresh: true,
          });
        }}
        roundedTotalBalanceUsd={roundedTotalBalanceUsd}
        onEarnUnavailable={
          onDepositUnavailable
            ? () => onDepositUnavailable(POOL_FROZEN_INFO_SOURCE.HOME)
            : undefined
        }
      />
      <View.Content hasNoPadding>
        <div className="AccountView" data-testid="account-view">
          {hasError && (
            <div className="AccountView__fetch-fail">
              <Notification
                variant="error"
                title={t("Failed to fetch your account balances.")}
              >
                {t("Your account balances could not be fetched at this time.")}
              </Notification>
            </div>
          )}
          {resolvedData?.balances?.error?.horizon && (
            <div className="AccountView__fetch-fail">
              <Notification
                title={t("Horizon is temporarily experiencing issues")}
                variant="primary"
              >
                {t(
                  "Some of your assets may not appear, but they are still safe on the network!",
                )}
              </Notification>
            </div>
          )}
          {userNotification?.enabled && (
            <div
              className="AccountView__fetch-fail"
              data-testid="account-view-user-notification"
            >
              <Notification
                title={t("Please note the following message")}
                variant="primary"
              >
                {userNotification.message}
              </Notification>
            </div>
          )}
          {isFullscreenModeEnabled && (
            <div className="AccountView__fullscreen">
              <Notification
                title={t("You are in fullscreen mode")}
                variant="primary"
              >
                {`${t(
                  "Note that you will need to reload this tab to load any account changes that happen outside this session.",
                )} ${t(
                  "For your own safety, please close this window when you are done.",
                )}`}
              </Notification>
            </div>
          )}

          <MultiPaneSlider
            activeIndex={Object.values(TabsList).indexOf(activeTab)}
            panes={[
              resolvedData?.balances?.isFunded && !hasError ? (
                <div
                  className="AccountView__assets-wrapper"
                  data-testid="account-assets"
                >
                  <AccountAssets
                    balances={{
                      ...resolvedData.balances,
                      balances: sortedBalances,
                    }}
                    historyData={historyData.data}
                    hasHistoryError={historyData.state === RequestState.ERROR}
                    assetPrices={tokenPrices ?? {}}
                    assetIcons={resolvedIcons}
                    reloadBalances={reloadBalances}
                  />
                  {/* Ends the list and scrolls with it. Only once funded:
                      adding a token creates a trustline, which needs XLM. */}
                  <InlineAddButton
                    label={t("Add token")}
                    route={ROUTES.searchAsset}
                    data-testid="add-token-btn"
                  />
                </div>
              ) : (
                !hasError &&
                !resolvedData?.balances?.error?.horizon && (
                  <NotFundedMessage
                    canUseFriendbot={canUseFriendbot}
                    publicKey={resolvedData?.publicKey || ""}
                    reloadBalances={reloadBalances}
                  />
                )
              ),
              <div data-testid="account-positions-pane">
                {canShowPositions && (
                  <AccountPositions
                    positions={resolvedData?.positions ?? null}
                    isLoading={
                      !!resolvedData && !resolvedData.hasLoadedPositions
                    }
                    // A failed account fetch (hasError) discards `resolvedData`
                    // entirely (see helpers/request.ts), so hasPositionsError
                    // alone would never see it -- and AccountPositions would
                    // fall through to its empty state, telling the account it
                    // holds nothing when the truth is "unknown". A position is
                    // money; see that component's doc comment.
                    hasError={hasError || !!resolvedData?.hasPositionsError}
                    assetIcons={resolvedIcons}
                    networkDetails={networkDetails}
                    publicKey={resolvedData?.publicKey || reduxPublicKey}
                    projectedUsd={projection.usd}
                    bestApy={projection.bestApy}
                    onStartEarning={trackPositionsEmptyCtaSelected}
                    pools={resolvedData?.pools ?? []}
                    onDeposit={onDepositFromPosition}
                    onPoolDeposit={onDepositFromPool}
                    onWithdraw={onWithdrawFromPosition}
                    heldBalances={heldBalances}
                    onTrustlineAdded={reloadBalances}
                    onTokenPositionOpen={refreshPositionData}
                    onPoolPositionOpen={refreshPositionData}
                    onDepositUnavailable={onDepositUnavailable}
                  />
                )}
              </div>,
              <div data-testid="account-collectibles">
                <AccountCollectibles
                  collections={collections}
                  isLoading={isCollectiblesLoading}
                  hasError={hasError || !!resolvedData?.hasCollectiblesError}
                  refreshHiddenCollectibles={refreshHiddenCollectibles}
                  isCollectibleHidden={isCollectibleHidden}
                />
              </div>,
            ]}
          />
        </div>
      </View.Content>

      <PoolFrozenSheet
        isOpen={isDepositUnavailableOpen}
        onClose={() => setIsDepositUnavailableOpen(false)}
        title={t("Deposits temporarily limited")}
      />
    </>
  );
};
