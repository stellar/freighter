import React, { useEffect, useMemo, useState } from "react";
import { Loader, Notification } from "@stellar/design-system";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";

import {
  AccountPositions as AccountPositionsData,
  BlendCatalogPool,
  PoolPosition,
} from "@shared/api/types/blend";
import { AssetIcons } from "@shared/api/types";
import { AssetType } from "@shared/api/types/account-balance";
import {
  getBlendPoolId,
  isEarnSupportedNetwork,
  isEarnSupportedPool,
} from "@shared/constants/blend";
import { NetworkDetails } from "@shared/constants/stellar";

import {
  PositionTokenRow,
  toPositionTokenRows,
} from "popup/components/earn/helpers/positionRows";
import { sortPositionsByValue } from "popup/components/earn/helpers/poolPositionSummary";
import { canWithdrawSelector } from "popup/components/earn/helpers/positionsAvailability";
import {
  getWithdrawTokenState,
  useWithdrawLiquidity,
} from "popup/components/earn/hooks/useWithdrawLiquidity";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  ScreenReaderOnly,
} from "popup/basics/shadcn/Sheet";
import { InlineAddButton } from "popup/components/account/InlineAddButton";
import { EARN_SOURCE, EARN_SOURCE_KEY } from "popup/constants/earn";
import { ROUTES } from "popup/constants/routes";
import { earnDepositSelector } from "popup/ducks/remoteConfig";
import {
  POOL_DETAILS_SOURCE,
  POOL_FROZEN_INFO_SOURCE,
  PoolFrozenInfoSource,
  trackEarnPoolDetailsOpened,
  trackEarnPoolDetailsTabSelected,
  trackEarnPoolFrozenInfoOpened,
} from "popup/metrics/earn";
import {
  trackPoolSelected,
  trackPositionRowSelected,
} from "popup/metrics/positions";
import { isPoolFrozen } from "popup/components/earn/helpers/poolStatus";
import { PoolCard } from "./PoolCard";
import { EmptyState } from "./EmptyState";
import { PoolPositionScreen } from "./PoolPositionScreen";
import { TokenPositionScreen } from "./TokenPositionScreen";
import { usePositionIcons } from "./usePositionIcons";

import "./styles.scss";

interface AccountPositionsProps {
  positions: AccountPositionsData | null;
  /**
   * No positions to show yet: no cached copy, and the first read hasn't
   * settled. Distinct from having none: `positions` is empty in both cases,
   * and showing the empty state here would tell the account it holds nothing
   * while the answer is still in flight.
   */
  isLoading: boolean;
  /**
   * Positions couldn't be read and there is no copy to show instead. Renders
   * instead of the empty state, never beside it.
   */
  hasError: boolean;
  /**
   * Home's icons, for the tokens the account holds. The tab looks up the
   * rest of its tokens' icons itself (see `usePositionIcons`).
   */
  assetIcons: AssetIcons;
  networkDetails: NetworkDetails;
  /**
   * The account these positions were read for. A token's Withdraw waits
   * while Home waits for a deposit or withdrawal on it to show.
   */
  publicKey: string;
  /** Empty state's annual projection in USD; null when there is nothing to total. */
  projectedUsd: string | null;
  /** Empty state's fallback figure — the best rate on offer; null when unknown too. */
  bestApy: number | null;
  /** Empty state's CTA was pressed, before it opens Earn (or says why not). */
  onStartEarning: () => void;
  /** The catalog the token screen's Deposit needs to prefill the flow. */
  pools: BlendCatalogPool[];
  /** Deposit tapped on a token's position screen, with its resolved pool. */
  onDeposit: (row: PositionTokenRow, pool: BlendCatalogPool) => void;
  /**
   * Deposit tapped on a pool's screen (Position details): Earn picks the
   * token.
   */
  onPoolDeposit: () => void;
  /**
   * A token's position screen is opening: Home re-reads positions and History
   * so its figures and Activity are current.
   */
  onTokenPositionOpen: () => void;
  /**
   * A pool's position screen is opening while Withdraw is offered: Home
   * re-reads positions and History, as for a token's screen, since the pool's
   * screen labels its tokens by what can be withdrawn of them.
   */
  onPoolPositionOpen?: () => void;
  /** Withdraw tapped on a token's position screen. Without it, no Withdraw button shows. */
  onWithdraw?: (row: PositionTokenRow, position: PoolPosition) => void;
  /**
   * The account's balances, hidden tokens included; null while they're
   * unknown. A token's screen looks for its token's trustline among them,
   * since a withdrawal is paid out to it.
   */
  heldBalances: AssetType[] | null;
  /** A token's screen added its token's trustline: Home re-reads the balances. */
  onTrustlineAdded?: () => void;
  /**
   * Set while Earn's pool is frozen: the tab's entries into Earn (the Deposit
   * button under the cards, the empty state's Start Earning) run it, with
   * their source, to say why instead of opening Earn.
   */
  onDepositUnavailable?: (source: PoolFrozenInfoSource) => void;
}

/**
 * The Home screen's Positions tab (Figma Varial 4464:110302, 4470:111628).
 *
 * Structured like AccountCollectibles, with one addition: a real error state.
 * Collectibles that fail to load only skip their empty state; a position is
 * money, so a failure says so and never renders as "you have none".
 *
 * One card per pool. A card opens the pool's screen, and a supplied token there
 * opens the token's screen over it. Both are full-height sheets rendered in
 * place, as the Tokens tab opens a token's details, so Home stays underneath
 * and closing needs no navigation.
 */
export const AccountPositions = ({
  positions,
  isLoading,
  hasError,
  assetIcons,
  networkDetails,
  publicKey,
  projectedUsd,
  bestApy,
  onStartEarning,
  pools,
  onDeposit,
  onPoolDeposit,
  onTokenPositionOpen,
  onPoolPositionOpen,
  onWithdraw,
  heldBalances,
  onTrustlineAdded,
  onDepositUnavailable,
}: AccountPositionsProps) => {
  const { t } = useTranslation();
  const isEarnDepositEnabled = useSelector(earnDepositSelector);
  const canDeposit =
    isEarnDepositEnabled && isEarnSupportedNetwork(networkDetails);
  const canWithdraw = useSelector(canWithdrawSelector);
  // Declared unconditionally, ahead of the early returns below, because Rules
  // of Hooks forbids a hook call that only some renders reach.
  const [selectedPoolId, setSelectedPoolId] = useState<string | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const positionIcons = usePositionIcons({
    positions,
    assetIcons,
    heldBalances,
    networkDetails,
  });

  // Resolved from ids rather than held directly, so the screens always render
  // the live figures of the 15-second refresh, not a snapshot from the tap.
  const poolPositions = positions?.positions ?? [];
  // Earn's pool first, then the highest value first, as on Tokens.
  const sortedPositions = useMemo(
    () => sortPositionsByValue(positions?.positions ?? [], networkDetails),
    [positions, networkDetails],
  );
  const selectedPosition =
    poolPositions.find((p) => p.id === selectedPoolId) ?? null;
  const poolRows = useMemo(
    () =>
      selectedPosition
        ? toPositionTokenRows({ position: selectedPosition, networkDetails })
        : [],
    [networkDetails, selectedPosition],
  );
  const selectedRow =
    poolRows.find((row) => row.assetId === selectedAssetId) ?? null;
  const selectedPool =
    pools.find((pool) => pool.id === selectedPosition?.id) ?? null;
  // The tab lists every pool the account supplies tokens to, but only the pool
  // Freighter supports takes deposits and gets the token screen's Overview
  // tab, which is about depositing. Tied to the pool alone, so the tabs never
  // pop in or out while the flag or the catalog loads.
  const isSupportedPool =
    selectedPosition !== null &&
    isEarnSupportedPool(selectedPosition.id, networkDetails);
  // Only the supported pool takes deposits from these screens: the token
  // picker lists that one pool alone, so they must not open deposits into a
  // pool the flow hasn't vetted. The pool's Deposit opens the picker, which
  // reads its own catalog, as the Deposit under the cards does, so it doesn't
  // wait for this one, as on mobile. A token's prefills its pool from the
  // catalog, so it waits for the pool's entry.
  const canDepositFromPool = canDeposit && isSupportedPool;
  const canDepositIntoPool = canDepositFromPool && Boolean(selectedPool);
  const isSelectedPoolFrozen = isPoolFrozen(selectedPool);

  // Earn's pool card says "Restricted" in place of "Frozen" once a read finds
  // it can't pay out one of the account's tokens in full. Home reads only
  // while that pool is frozen, since an open pool restricts nothing, and only
  // where Deposit is offered, as its screens do: for Earn's own pool,
  // `canDeposit` is their `canDepositFromPool`, and a frozen pool has the
  // catalog entry `canDepositIntoPool` waits for.
  const earnPoolId = getBlendPoolId(networkDetails) ?? null;
  const earnPoolSupply =
    poolPositions.find((position) => position.id === earnPoolId)?.blend
      ?.supply ?? [];
  const isEarnPoolFrozen = isPoolFrozen(
    pools.find((pool) => pool.id === earnPoolId),
  );
  const canEarnPoolBeRestricted = canWithdraw && canDeposit && isEarnPoolFrozen;
  const { availableByAssetId: earnPoolAvailable } = useWithdrawLiquidity({
    poolId: earnPoolId,
    tokens: earnPoolSupply,
    isEnabled: canEarnPoolBeRestricted,
  });
  const isEarnPoolRestricted =
    canEarnPoolBeRestricted &&
    earnPoolSupply.some(
      (token) => getWithdrawTokenState(token, earnPoolAvailable) !== "normal",
    );

  const trackFrozenInfoOpened = (source: PoolFrozenInfoSource) => {
    if (selectedPool) {
      trackEarnPoolFrozenInfoOpened({
        poolId: selectedPool.id,
        poolStatus: selectedPool.status,
        source,
      });
    }
  };

  const closePool = () => {
    setSelectedPoolId(null);
    setSelectedAssetId(null);
  };

  // A refresh can drop the open pool or token (closed, drained) with no tap.
  // The sheets close on their own when their position stops resolving, but the
  // ids stay set, and a pool that came back on a later tick would reopen by
  // itself. Clear them the moment they stop resolving.
  useEffect(() => {
    if (selectedPoolId !== null && selectedPosition === null) {
      setSelectedPoolId(null);
      setSelectedAssetId(null);
    }
  }, [selectedPoolId, selectedPosition]);

  useEffect(() => {
    if (selectedAssetId !== null && selectedRow === null) {
      setSelectedAssetId(null);
    }
  }, [selectedAssetId, selectedRow]);

  if (isLoading) {
    return (
      <div className="AccountPositions" data-testid="account-positions">
        <div
          className="AccountPositions__loader"
          data-testid="account-positions-loader"
        >
          <Loader size="2rem" />
        </div>
      </div>
    );
  }

  if (hasError) {
    return (
      <div className="AccountPositions" data-testid="account-positions">
        <div
          className="AccountPositions__error"
          data-testid="account-positions-error"
        >
          <Notification
            variant="error"
            title={t("Failed to fetch your positions.")}
          >
            {t("Your positions could not be fetched at this time.")}
          </Notification>
        </div>
      </div>
    );
  }

  if (!poolPositions.length) {
    return (
      <div
        className="AccountPositions AccountPositions--empty"
        data-testid="account-positions"
      >
        <EmptyState
          projectedUsd={projectedUsd}
          bestApy={bestApy}
          onStartEarning={onStartEarning}
          onDepositUnavailable={
            onDepositUnavailable
              ? () =>
                  onDepositUnavailable(POOL_FROZEN_INFO_SOURCE.POSITIONS_EMPTY)
              : undefined
          }
        />
      </div>
    );
  }

  return (
    <div className="AccountPositions" data-testid="account-positions">
      <div className="AccountPositions__list">
        {sortedPositions.map((position) => (
          <PoolCard
            key={position.id}
            position={position}
            isFrozen={isPoolFrozen(
              pools.find((pool) => pool.id === position.id),
            )}
            isRestricted={position.id === earnPoolId && isEarnPoolRestricted}
            onClick={() => {
              trackPoolSelected({
                poolId: position.id,
                protocol: position.protocol,
              });
              setSelectedPoolId(position.id);
              if (canWithdraw) {
                onPoolPositionOpen?.();
              }
            }}
          />
        ))}
      </div>

      {/* The tab's own add button, as Tokens and Collectibles end theirs. */}
      {canDeposit && (
        <InlineAddButton
          label={t("Deposit")}
          route={ROUTES.earn}
          search={`?${EARN_SOURCE_KEY}=${EARN_SOURCE.POSITIONS_PILL}`}
          onClick={
            onDepositUnavailable
              ? (event) => {
                  event.preventDefault();
                  onDepositUnavailable(POOL_FROZEN_INFO_SOURCE.POSITIONS_PILL);
                }
              : undefined
          }
          data-testid="positions-deposit-btn"
        />
      )}

      <Sheet
        open={Boolean(selectedPosition)}
        onOpenChange={(open) => !open && closePool()}
      >
        <SheetContent
          onOpenAutoFocus={(e) => e.preventDefault()}
          aria-describedby={undefined}
          side="bottom"
          className="AccountPositions__screen"
        >
          <ScreenReaderOnly>
            <SheetTitle>{t("Position details")}</SheetTitle>
          </ScreenReaderOnly>
          {selectedPosition && (
            <PoolPositionScreen
              position={selectedPosition}
              rows={poolRows}
              assetIcons={positionIcons}
              canDeposit={canDepositFromPool}
              isPoolFrozen={isSelectedPoolFrozen}
              canWithdraw={canWithdraw}
              onBack={closePool}
              onDeposit={onPoolDeposit}
              onSelectToken={(row) => {
                trackPositionRowSelected({
                  poolId: selectedPosition.id,
                  protocol: selectedPosition.protocol,
                  assetCode: row.code,
                });
                // The supported pool's token screen holds the pool's
                // Overview, so opening it counts as opening the pool's
                // details, as on mobile. Another pool's has no Overview.
                if (isSupportedPool) {
                  trackEarnPoolDetailsOpened({
                    poolId: selectedPosition.id,
                    source: POOL_DETAILS_SOURCE.POSITION_ROW,
                  });
                }
                setSelectedAssetId(row.assetId);
                onTokenPositionOpen();
              }}
              onFrozenInfoOpen={() =>
                trackFrozenInfoOpened(POOL_FROZEN_INFO_SOURCE.POOL_CARD)
              }
            />
          )}

          <Sheet
            open={Boolean(selectedRow)}
            onOpenChange={(open) => !open && setSelectedAssetId(null)}
          >
            <SheetContent
              onOpenAutoFocus={(e) => e.preventDefault()}
              aria-describedby={undefined}
              side="bottom"
              className="AccountPositions__screen"
            >
              <ScreenReaderOnly>
                <SheetTitle>{selectedRow?.code}</SheetTitle>
              </ScreenReaderOnly>
              {selectedPosition && selectedRow && (
                <TokenPositionScreen
                  position={selectedPosition}
                  row={selectedRow}
                  assetIcons={positionIcons}
                  networkDetails={networkDetails}
                  publicKey={publicKey}
                  canDeposit={canDepositIntoPool}
                  hasPoolOverview={isSupportedPool}
                  isPoolFrozen={isSelectedPoolFrozen}
                  canWithdraw={canWithdraw}
                  onClose={() => setSelectedAssetId(null)}
                  onDeposit={() => {
                    if (selectedPool) {
                      onDeposit(selectedRow, selectedPool);
                    }
                  }}
                  onWithdraw={
                    onWithdraw
                      ? () => onWithdraw(selectedRow, selectedPosition)
                      : undefined
                  }
                  heldBalances={heldBalances}
                  onTrustlineAdded={onTrustlineAdded}
                  onTabChange={(tab) =>
                    trackEarnPoolDetailsTabSelected({
                      poolId: selectedPosition.id,
                      tab,
                      source: POOL_DETAILS_SOURCE.POSITION_ROW,
                    })
                  }
                  onFrozenInfoOpen={() =>
                    trackFrozenInfoOpened(POOL_FROZEN_INFO_SOURCE.POSITION_ROW)
                  }
                />
              )}
            </SheetContent>
          </Sheet>
        </SheetContent>
      </Sheet>
    </div>
  );
};
