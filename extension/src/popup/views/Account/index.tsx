import React, { useEffect, useMemo, useRef, useContext, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector, useStore } from "react-redux";
import { Loader, Notification } from "@stellar/design-system";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  settingsSorobanSupportedSelector,
  settingsSelector,
  settingsNetworkDetailsSelector,
} from "popup/ducks/settings";
import { View } from "popup/basics/layout/View";
import { AppState } from "popup/App";
import {
  accountNameSelector,
  publicKeySelector,
} from "popup/ducks/accountServices";
import { resetSubmission } from "popup/ducks/transactionSubmission";
import { canShowPositionsSelector } from "popup/components/earn/helpers/positionsAvailability";
import { isRemoteConfigInitializedSelector } from "popup/ducks/remoteConfig";
import { closeWindow, navigateTo, openTab } from "popup/helpers/navigate";
import { isFullscreenMode } from "popup/helpers/isFullscreenMode";
import { useSwapTopTokensPrewarm } from "popup/helpers/useSwapTopTokensPrewarm";

import { AccountAssets } from "popup/components/account/AccountAssets";
import { AccountCollectibles } from "popup/components/account/AccountCollectibles";
import { AccountPositions } from "popup/components/account/AccountPositions";
import { trackHomeTotalInfoOpened } from "popup/metrics/home";
import { AccountHeader } from "popup/components/account/AccountHeader";
import { InlineAddButton } from "popup/components/account/InlineAddButton";
import { HomeTabErrorPanel } from "popup/components/account/HomeTabErrorPanel";
import { useHiddenCollectibles } from "popup/components/account/hooks/useHiddenCollectibles";
import { Loading } from "popup/components/Loading";
import { NotFundedMessage } from "popup/components/account/NotFundedMessage";

import { isMainnet } from "helpers/stellar";
import { onAccountValue } from "helpers/accountFunding";
import { newTabHref } from "helpers/urls";
import { useIsOnline } from "helpers/hooks/useIsOnline";
import { BlendCatalogPool, PoolPosition } from "@shared/api/types/blend";
import { projectAnnualEarnings } from "popup/components/earn/helpers/earnProjection";
import { PositionTokenRow } from "popup/components/earn/helpers/positionRows";
import { seedEarnDeposit } from "popup/components/earn/helpers/seedEarnDeposit";
import {
  seedEarnWithdraw,
  toEarnWithdrawSeed,
} from "popup/components/earn/helpers/seedEarnWithdraw";
import { reRouteOnboarding } from "popup/helpers/route";
import { ROUTES } from "popup/constants/routes";
import { AppDataType } from "helpers/hooks/useGetAppData";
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
import {
  getBlendPoolId,
  isEarnSupportedNetwork,
} from "@shared/constants/blend";

import { useGetAccountData, RequestState } from "./hooks/useGetAccountData";
import { accountKey, HomeSectionStatus } from "./hooks/homeSection";
import { useTabErrorShownMetric } from "./hooks/useTabErrorShownMetric";
import { useHomeBalances } from "./hooks/useHomeBalances";
import { useHomePositions } from "./hooks/useHomePositions";
import { useHomeCollectibles } from "./hooks/useHomeCollectibles";
import { useEarnCatalog } from "./hooks/useEarnCatalog";
import {
  toPositionsPart,
  toTokensPart,
  useHomeTotal,
} from "./hooks/useHomeTotal";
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
  const store = useStore<AppState>();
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
  const { state: shellState, fetchData, refreshAppData } = useGetAccountData();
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

  const sorobanErrorShownRef = useRef(false);
  // Home renders again when the feature flags settle, which can land before
  // the redirect below does: onboarding goes to one tab, not one per render.
  const hasHandedOffRef = useRef(false);

  useEffect(() => {
    const getData = async () => {
      await fetchData({ useAppDataCache: false });
    };
    getData();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on open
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

  const isShellLoading =
    shellState.state === RequestState.IDLE ||
    shellState.state === RequestState.LOADING;
  const shell =
    shellState.state === RequestState.SUCCESS &&
    shellState.data.type === AppDataType.RESOLVED
      ? shellState.data
      : null;
  const isReRoute =
    shellState.state === RequestState.SUCCESS &&
    shellState.data.type === AppDataType.REROUTE;

  // Home's sections read the account and network from Redux once the shell
  // has settled: the app data request saves both there, an account switch
  // makes the new account active there before the shell reads the app data
  // again, and a failed shell still leaves the account it had.
  const isShellSettled = !isShellLoading && !isReRoute;
  const sectionPublicKey =
    isShellSettled && reduxPublicKey ? reduxPublicKey : null;
  const sectionNetworkDetails = isShellSettled ? networkDetails : null;
  const homeAccountKey = sectionPublicKey
    ? accountKey(networkDetails.network, sectionPublicKey)
    : null;
  // False after an account switch, so the new account's first load shows
  // no cached copy.
  const useCache = shell?.useCache ?? true;
  const isOnline = useIsOnline();

  const balancesSection = useHomeBalances({
    publicKey: sectionPublicKey,
    networkDetails: sectionNetworkDetails,
    useCache,
    isOnline,
  });
  const positionsSection = useHomePositions({
    publicKey: sectionPublicKey,
    networkDetails: sectionNetworkDetails,
    useCache,
    isOnline,
    isOffered: canShowPositions,
    refreshBalances: balancesSection.refreshForPositionChange,
  });
  const collectiblesSection = useHomeCollectibles({
    publicKey: sectionPublicKey,
    networkDetails: sectionNetworkDetails,
    isOnline,
  });
  const { pools, earnOptions } = useEarnCatalog({
    networkDetails: sectionNetworkDetails,
    isOnline,
  });

  // A failed app data request with no account in Redux (a cold open) leaves
  // the sections none to load: each stops at its error instead of waiting.
  const hasNoAccountToLoad =
    shellState.state === RequestState.ERROR && !sectionPublicKey;
  const toStatus = (status: HomeSectionStatus): HomeSectionStatus =>
    hasNoAccountToLoad ? HomeSectionStatus.ERROR : status;
  const balancesStatus = toStatus(balancesSection.status);
  const positionsStatus = toStatus(positionsSection.status);
  const collectiblesStatus = toStatus(collectiblesSection.status);

  useTabErrorShownMetric({
    accountKey: homeAccountKey,
    activeTab,
    errorTabs: {
      [TabsList.TOKENS]: balancesStatus === "error",
      [TabsList.POSITIONS]: canShowPositions && positionsStatus === "error",
      [TabsList.COLLECTIBLES]: collectiblesStatus === "error",
    },
    loadedTabs: {
      [TabsList.TOKENS]: balancesStatus === "loaded",
      [TabsList.POSITIONS]: canShowPositions && positionsStatus === "loaded",
      [TabsList.COLLECTIBLES]: collectiblesStatus === "loaded",
    },
  });

  const accountBalances = balancesSection.balances;
  const { tokenPrices } = balancesSection;
  const isFlagsReady = useSelector(isRemoteConfigInitializedSelector);
  const isEarnNetwork = isEarnSupportedNetwork(networkDetails);

  const tokensPart = useMemo(
    () =>
      toTokensPart({
        status: balancesStatus,
        balances: accountBalances,
        tokenPrices,
        isScanAppended: balancesSection.isScanAppended,
      }),
    [
      balancesStatus,
      accountBalances,
      tokenPrices,
      balancesSection.isScanAppended,
    ],
  );
  const positionsPart = useMemo(
    () =>
      toPositionsPart({
        section: {
          status: positionsStatus,
          positions: positionsSection.positions,
          isUpdating: positionsSection.isUpdating,
        },
        isOffered: canShowPositions,
        // With no account, whether positions are offered can't hold the
        // total back.
        isFlagsReady: isFlagsReady || hasNoAccountToLoad,
        isEarnNetwork,
      }),
    [
      positionsStatus,
      positionsSection.positions,
      positionsSection.isUpdating,
      canShowPositions,
      isFlagsReady,
      hasNoAccountToLoad,
      isEarnNetwork,
    ],
  );
  const total = useHomeTotal({
    accountKey: homeAccountKey,
    tokens: tokensPart,
    positions: positionsPart,
    hasPriceFeed: isMainnet(networkDetails),
  });

  // Called unconditionally, before the early returns below (Rules of Hooks).
  const balances = accountBalances?.balances ?? [];
  const sortedBalances = useStableSortedBalances(balances, tokenPrices);

  // Funding detection for the active account. It reads the tokens only, the
  // balances and prices Home's total starts from, so it adds no request;
  // the total's positions aren't part of it.
  useEffect(() => {
    if (!accountBalances || !sectionPublicKey || !sectionNetworkDetails) {
      return;
    }
    onAccountValue({
      publicKey: sectionPublicKey,
      networkDetails: sectionNetworkDetails,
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key and network arrive with the balances
  }, [accountBalances, tokenPrices]);

  // History and icons are read once per account, on its first balances.
  const hasBalances = !!accountBalances;
  useEffect(() => {
    if (!accountBalances) {
      return;
    }
    // Tie the History read to the account's balances.
    fetchHistoryData({ balances: accountBalances });
    fetchIconsData();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per account, not per balances read
  }, [homeAccountKey, hasBalances]);

  // The shell read rarely runs past a second: its spinner waits that long
  // before it shows, so a quick open goes straight to Home.
  if (isShellLoading) {
    return <Loading isDelayed />;
  }

  if (shellState.data?.type === AppDataType.REROUTE) {
    if (shellState.data.shouldOpenTab && !hasHandedOffRef.current) {
      hasHandedOffRef.current = true;
      openTab(newTabHref(shellState.data.routeTarget));
      closeWindow();
    }
    return (
      <Navigate
        to={`${shellState.data.routeTarget}${location.search}`}
        state={{ from: location }}
        replace
      />
    );
  }

  if (shell) {
    reRouteOnboarding({
      type: shell.type,
      applicationState: shell.applicationState,
      state: shellState.state,
    });
  }

  const resolvedIcons =
    iconsData?.state === IconsRequestState.SUCCESS &&
    iconsData?.data?.type === AppDataType.RESOLVED
      ? iconsData?.data?.icons
      : {};

  const canUseFriendbot = !!networkDetails?.friendbotUrl;
  const isBalancesLoading =
    balancesStatus === "idle" || balancesStatus === "loading";
  // Deliberately the section's refresh, which keeps Home on screen. Asset
  // Details calls this from its own close handler -- the X, and after Hide as
  // well as after Remove.
  const reloadBalances = balancesSection.refresh;
  // What the account holds, hidden tokens included: a position's token screen
  // looks for its token's trustline here. Unknown until the balances load,
  // and while Horizon fails, since its classic balances are then missing and
  // every trustline would read as removed.
  const heldBalances =
    accountBalances && !accountBalances.error?.horizon
      ? (accountBalances.unfilteredBalances ?? accountBalances.balances)
      : null;

  // The connected apps are complete from the shell: its allow list holds
  // every account's, so it serves the account on screen through a switch.
  const activeAllowList =
    shell?.allowList?.[networkDetails.networkName]?.[reduxPublicKey] ?? [];

  // An empty `collections` means "owns none" only once the section has
  // loaded, so that tab spins until it does.
  //
  // The visibility map is a second, independent request, and the grid filters
  // against it -- so painting before it lands flashes every hidden collectible
  // back into view. The hook reports a failed fetch as loaded, so this cannot
  // spin forever either: an unfiltered grid beats a permanent loader.
  const isCollectiblesLoading =
    collectiblesStatus === "idle" ||
    collectiblesStatus === "loading" ||
    (isHiddenCollectiblesLoading && !hasNoAccountToLoad);

  // Feeds the Positions tab's empty-state card, the only place it shows. Null
  // until Earn's catalog has read `earnOptions` (useEarnCatalog).
  const projection = projectAnnualEarnings({
    options: earnOptions,
    balances,
    tokenPrices,
    networkDetails,
  });

  // Earn's pool frozen: Home's entries into Earn say so here instead of
  // opening Earn, which would have nothing to deposit into. Unset while the
  // pool takes deposits, or its status isn't known yet.
  const earnPool =
    pools.find((pool) => pool.id === getBlendPoolId(networkDetails)) ?? null;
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
      publicKey: reduxPublicKey,
      networkDetails,
    });
    if (seed) {
      seedEarnWithdraw(dispatch, seed);
      navigateTo(ROUTES.earnWithdraw, navigate);
    }
  };

  const renderTokensPane = () => {
    // Nothing is claimed about the account until its balances land: no
    // empty list, no unfunded state.
    if (isBalancesLoading) {
      return (
        <div
          className="AccountView__assets-loader"
          data-testid="account-assets-loader"
        >
          <Loader size="2rem" />
        </div>
      );
    }
    if (balancesStatus === "error") {
      return <HomeTabErrorPanel tab={TabsList.TOKENS} />;
    }
    if (accountBalances?.isFunded) {
      return (
        <div
          className="AccountView__assets-wrapper"
          data-testid="account-assets"
        >
          <AccountAssets
            balances={{
              ...accountBalances,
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
      );
    }
    if (accountBalances?.error?.horizon) {
      return null;
    }
    return (
      <NotFundedMessage
        canUseFriendbot={canUseFriendbot}
        publicKey={reduxPublicKey}
        reloadBalances={reloadBalances}
      />
    );
  };

  return (
    <>
      <AccountHeader
        allowList={activeAllowList}
        currentAccountName={currentAccountName}
        publicKey={reduxPublicKey}
        onAllowListRemove={refreshAppData}
        onAccountChanged={async (updatedValues: { publicKey: string }) => {
          // Home stays on screen: its sections follow the account into
          // Redux and load it, while the shell reads the app data again.
          const result = await fetchData({
            useAppDataCache: false,
            updatedAppData: updatedValues,
            shouldForceBalancesRefresh: true,
          });
          // The switcher closes once the new account is active, though the
          // app data read after it failed; else it stays open, and the shell
          // has reported the failure.
          if (
            result instanceof Error &&
            publicKeySelector(store.getState()) !== updatedValues.publicKey
          ) {
            throw result;
          }
        }}
        total={total}
        isOffline={!isOnline}
        onTotalInfoOpen={trackHomeTotalInfoOpened}
        onEarnUnavailable={
          onDepositUnavailable
            ? () => onDepositUnavailable(POOL_FROZEN_INFO_SOURCE.HOME)
            : undefined
        }
      />
      <View.Content hasNoPadding>
        <div className="AccountView" data-testid="account-view">
          {accountBalances?.error?.horizon && (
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
              renderTokensPane(),
              <div data-testid="account-positions-pane">
                {canShowPositions && (
                  <AccountPositions
                    positions={positionsSection.positions}
                    isLoading={
                      positionsStatus === "idle" ||
                      positionsStatus === "loading"
                    }
                    // Its own read failed with nothing loaded: the tab says
                    // so rather than claiming the account holds nothing. A
                    // position is money; see that component's doc comment.
                    hasError={positionsStatus === "error"}
                    assetIcons={resolvedIcons}
                    networkDetails={networkDetails}
                    publicKey={reduxPublicKey}
                    projectedUsd={projection.usd}
                    bestApy={projection.bestApy}
                    onStartEarning={trackPositionsEmptyCtaSelected}
                    pools={pools}
                    onDeposit={onDepositFromPosition}
                    onPoolDeposit={onDepositFromPool}
                    onWithdraw={onWithdrawFromPosition}
                    heldBalances={heldBalances}
                    onTrustlineAdded={reloadBalances}
                    onTokenPositionOpen={positionsSection.refreshPositionData}
                    onPoolPositionOpen={positionsSection.refreshPositionData}
                    onDepositUnavailable={onDepositUnavailable}
                  />
                )}
              </div>,
              <div data-testid="account-collectibles">
                <AccountCollectibles
                  collections={collectiblesSection.collections}
                  isLoading={isCollectiblesLoading}
                  hasError={collectiblesStatus === "error"}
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
