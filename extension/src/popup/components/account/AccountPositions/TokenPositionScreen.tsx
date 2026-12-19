import React, { useState } from "react";
import { Icon } from "@stellar/design-system";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";

import { AssetIcons } from "@shared/api/types";
import { AssetType } from "@shared/api/types/account-balance";
import { PoolPosition } from "@shared/api/types/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { getCanonicalFromAsset } from "helpers/stellar";
import { View } from "popup/basics/layout/View";
import { AddTokenPrompt } from "popup/components/AddTokenPrompt";
import { SlideupModal } from "popup/components/SlideupModal";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { AssetIcon } from "popup/components/account/AccountAssets";
import { PoolIcon } from "popup/components/earn/PoolIcon";
import { PositionActivity } from "popup/components/earn/PositionActivity";
import { PoolFrozenSheet } from "popup/components/earn/PoolFrozen";
import { StatRow } from "popup/components/earn/StatRow";
import {
  WithdrawAlert,
  WithdrawInfoSheet,
} from "popup/components/earn/WithdrawLiquidity";
import {
  getWithdrawTokenState,
  useWithdrawLiquidity,
} from "popup/components/earn/hooks/useWithdrawLiquidity";
import { ChangeTrustInternal } from "popup/components/manageAssets/ManageAssetRows/ChangeTrustInternal";
import { formatProjection } from "popup/components/earn/EarnReview/helpers/projectEarnings";
import {
  formatAccountUsd,
  formatRate,
} from "popup/components/earn/helpers/formatPoolStats";
import { formatPoolName } from "popup/components/earn/helpers/formatPoolName";
import { getGainPercent } from "popup/components/earn/helpers/poolPositionSummary";
import {
  isMissingTrustline,
  PositionTokenRow,
  toDisplayTokens,
} from "popup/components/earn/helpers/positionRows";
import { getPositionSummary } from "popup/components/earn/helpers/positionSummary";
import { canSeedEarnWithdraw } from "popup/components/earn/helpers/seedEarnWithdraw";
import { PoolDetailsTab, WithdrawInfoSheetKind } from "popup/constants/earn";
import { getBlendAppUrl } from "popup/constants/externalLinks";
import { publicKeySelector } from "popup/ducks/accountServices";
import { awaitedPositionChangeSelector } from "popup/ducks/earn";
import {
  getStellarExpertUrl,
  isStellarExpertSupported,
} from "popup/helpers/account";
import { openTab } from "popup/helpers/navigate";
import {
  trackEarnWithdrawLimitedInfoOpened,
  WITHDRAW_INFO_SOURCE,
} from "popup/metrics/earn";

import { NO_FIAT_VALUE } from "popup/helpers/formatters";

import { EarnLeafIcon } from "./PositionIcons";
import { PositionFigures, PositionTokenLine, Section } from "./PositionParts";
import { PositionTabs } from "./PositionTabs";
import {
  formatPositionGain,
  formatPositionTokens,
  getGainModifier,
} from "./positionFigures";
import {
  hasTokenPositionFooter,
  TokenPositionFooter,
  TokenPositionFooterLine,
  TokenPositionFooterProps,
} from "./TokenPositionFooter";

interface TokenPositionScreenProps {
  position: PoolPosition;
  /** The supplied token this screen is about. */
  row: PositionTokenRow;
  assetIcons: AssetIcons;
  networkDetails: NetworkDetails;
  /**
   * The account these positions were read for. Withdraw waits while Home
   * waits for a change to this token on it.
   */
  publicKey: string;
  /**
   * Deposit is offered (flag, network, and Earn's own pool in the catalog);
   * otherwise there is no footer.
   */
  canDeposit: boolean;
  /**
   * The pool is one Freighter supports, so its "Overview" tab applies: it is
   * about depositing into the pool. Otherwise the screen has no tabs, only the
   * "Your position" content.
   */
  hasPoolOverview?: boolean;
  /**
   * The pool is frozen: Deposit stays in view but disabled, under a notice
   * that says why, both pinned to the footer. Only read where Deposit is
   * offered.
   */
  isPoolFrozen?: boolean;
  /**
   * Positions offers Withdraw: the screen reads the token's liquidity as it
   * opens, and says when it can be withdrawn only in part or not at all.
   */
  canWithdraw: boolean;
  onClose: () => void;
  onDeposit: () => void;
  /**
   * Withdraw tapped. Without it there is no Withdraw button, but the
   * liquidity line still shows while `canWithdraw`.
   */
  onWithdraw?: () => void;
  /**
   * The account's balances, hidden tokens included; null while they're
   * unknown. Read while `canWithdraw`: a classic token with no trustline
   * among them can't be withdrawn until it's added.
   */
  heldBalances: AssetType[] | null;
  /** The token's trustline was added; the caller re-reads the balances. */
  onTrustlineAdded?: () => void;
  /** Fires on a tap that changes the tab, never on mount. */
  onTabChange: (tab: PoolDetailsTab) => void;
  /** Fires when the frozen notice's tap opens its sheet. */
  onFrozenInfoOpen?: () => void;
}

/**
 * One supplied token's position (Figma Varial 4470:113013 and 4470:113073):
 * what it is worth and has earned, then a "Your position" tab with deposits,
 * earnings and activity, and an "Overview" tab about the pool. A pool Freighter
 * doesn't support gets no tabs: the "Your position" content alone.
 *
 * Deposits are principal and earnings are interest, so the two add up to the
 * balance at the top. A frozen pool's notice sits above Deposit (Figma Varial
 * 5131:158212).
 *
 * Where Positions offers Withdraw, the screen reads how much of the token the
 * pool can pay out as it opens. A token it can pay out only in part, or not
 * at all, gets a line above the buttons. In a frozen pool, where Deposit is
 * disabled, an alert at the top says the pool is restricted instead, and
 * takes the place of every liquidity line.
 *
 * The pool pays a withdrawal out to the account's trustline to the token, so
 * a classic token whose trustline was removed can't come back. Withdraw is
 * then disabled under a line that comes before any other, in any pool: it
 * offers to add the token, and adds it in Manage Assets' own add-token
 * sheet, as its own transaction. Once the balances hold the trustline,
 * Withdraw turns on.
 *
 * Withdraw also waits, disabled and loading, while Home waits for a deposit
 * or withdrawal on the token to show in Positions: until then the row holds
 * the amounts from before it.
 */
export const TokenPositionScreen = ({
  position,
  row,
  assetIcons,
  networkDetails,
  publicKey,
  canDeposit,
  hasPoolOverview = true,
  isPoolFrozen = false,
  canWithdraw,
  onClose,
  onDeposit,
  onWithdraw,
  heldBalances,
  onTrustlineAdded,
  onTabChange,
  onFrozenInfoOpen,
}: TokenPositionScreenProps) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<PoolDetailsTab>("your_position");
  const activeTab = hasPoolOverview ? tab : "your_position";
  const [isFrozenSheetOpen, setIsFrozenSheetOpen] = useState(false);
  const [withdrawSheet, setWithdrawSheet] =
    useState<WithdrawInfoSheetKind | null>(null);
  const [isAddTokenPromptOpen, setIsAddTokenPromptOpen] = useState(false);
  const [isAddTrustlineOpen, setIsAddTrustlineOpen] = useState(false);
  const summary = getPositionSummary({
    position,
    focusedAssetId: row.assetId,
    networkDetails,
  });
  const deposit = summary.deposits[0] ?? null;
  const earning = summary.earnings[0] ?? null;
  const interestUsd = earning?.usd ?? null;
  const gain = formatPositionGain(
    interestUsd,
    getGainPercent(summary.currentBalanceUsd, interestUsd),
  );
  const earningGain = formatPositionGain(interestUsd, null);
  const poolName = formatPoolName(position.name, t);

  const tokenIcon = (
    <AssetIcon assetIcons={assetIcons} code={row.code} issuerKey={row.issuer} />
  );

  // The account's raw position in the token: what the liquidity read needs,
  // and what Withdraw converts between display and raw units.
  const supplyRow =
    (position.blend?.supply ?? []).find(
      (supply) => supply.assetId === row.assetId,
    ) ?? null;
  const { availableByAssetId } = useWithdrawLiquidity({
    poolId: position.id,
    tokens: supplyRow ? [supplyRow] : [],
    isEnabled: canWithdraw,
  });
  const withdrawState =
    canWithdraw && supplyRow
      ? getWithdrawTokenState(supplyRow, availableByAssetId)
      : "normal";
  const available = supplyRow ? availableByAssetId[supplyRow.assetId] : null;
  // Frozen, and so restricted, only where Deposit is offered: that's where
  // the frozen notice has always explained a disabled Deposit.
  const isFrozen = canDeposit && isPoolFrozen;
  const isRestricted = isFrozen && withdrawState !== "normal";
  // Without its decimals or its raw buckets, no amount can be converted. The
  // seed's own rule, so a Withdraw that's enabled always opens the flow.
  const canConvert = canSeedEarnWithdraw({ row, position });
  // Nothing the pool pays out can arrive without the trustline.
  const isTrustlineMissing =
    canWithdraw && isMissingTrustline(row, heldBalances);
  // While Home waits for a deposit or withdrawal on this token to show in
  // Positions, the row still holds the amounts from before it, which a
  // withdrawal would start from. Home's wait (useGetAccountData) clears the
  // change when it ends. It follows the account Home shows, and so does
  // this: only a rare race on an account switch can leave Withdraw waiting
  // on a change nothing will clear, until Home remounts.
  const awaitedChange = useSelector(awaitedPositionChangeSelector);
  const activePublicKey = useSelector(publicKeySelector);
  const isAwaitingPositionChange =
    awaitedChange !== null &&
    awaitedChange.publicKey === publicKey &&
    awaitedChange.network === networkDetails.network &&
    awaitedChange.poolId === position.id &&
    awaitedChange.assetId === row.assetId;

  // The restricted alert and the footer line open the liquidity sheets; each
  // open is reported.
  const openWithdrawSheet = (kind: WithdrawInfoSheetKind) => {
    trackEarnWithdrawLimitedInfoOpened({
      assetCode: row.code,
      poolId: position.id,
      sheet: kind,
      source: WITHDRAW_INFO_SOURCE.TOKEN_SCREEN,
    });
    setWithdrawSheet(kind);
  };

  const getRestrictedAlert = () => {
    if (!isRestricted) {
      return null;
    }
    const isLimited = withdrawState === "limited";
    return (
      <WithdrawAlert
        title={
          isLimited
            ? t("Deposits and withdrawals restrictions")
            : t("Deposits and withdrawals unavailable")
        }
        body={
          isLimited
            ? t(
                "Deposits are temporarily unavailable. Only partial withdrawals are available.",
              )
            : t(
                "This pool is frozen and has insufficient liquidity for withdrawals.",
              )
        }
        linkLabel={t("View details")}
        onOpen={() =>
          openWithdrawSheet(isLimited ? "restricted" : "restricted_unavailable")
        }
        testId="token-position-restricted-alert"
      />
    );
  };

  // A missing trustline comes first, in any pool: nothing else can be
  // withdrawn until it's added. Otherwise, in a frozen pool, the frozen
  // notice or the restricted alert speaks.
  const getWithdrawLine = (): TokenPositionFooterLine | null => {
    if (isTrustlineMissing) {
      return {
        label: t("Add {{code}} to your wallet to withdraw it.", {
          code: row.code,
        }),
        onOpen: () => setIsAddTokenPromptOpen(true),
        testId: "token-position-withdraw-line",
        icon: "info",
      };
    }
    if (isFrozen || withdrawState === "normal") {
      return null;
    }
    const isLimited = withdrawState === "limited";
    return {
      label: isLimited
        ? t("Withdrawals temporarily limited")
        : t("Withdrawals temporarily unavailable"),
      onOpen: () => openWithdrawSheet(isLimited ? "limited" : "unavailable"),
      testId: "token-position-withdraw-line",
      // The alert icon stays the frozen notice's.
      icon: "info",
    };
  };

  const footer: TokenPositionFooterProps = {
    canDeposit,
    isDepositDisabled: isPoolFrozen,
    onDeposit,
    frozenNotice:
      isFrozen && !isRestricted
        ? {
            onOpen: () => {
              setIsFrozenSheetOpen(true);
              onFrozenInfoOpen?.();
            },
          }
        : null,
    withdraw: canWithdraw
      ? {
          onWithdraw,
          isDisabled:
            !canConvert ||
            withdrawState === "unavailable" ||
            isTrustlineMissing ||
            isAwaitingPositionChange,
          isLoading: isAwaitingPositionChange,
          line: getWithdrawLine(),
        }
      : undefined,
  };

  return (
    <View>
      {/* Floating, so what scrolls up under it fades out, as it fades out
          above the pinned Deposit. */}
      <SubviewHeader
        title={t("{{tokenCode}} position", { tokenCode: row.code })}
        customBackIcon={<Icon.X />}
        customBackAction={onClose}
        isFloating
      />
      <View.Content
        hasNoTopPadding
        contentFooter={
          hasTokenPositionFooter(footer) ? (
            <TokenPositionFooter {...footer} />
          ) : undefined
        }
      >
        <div className="PositionScreen" data-testid="token-position-screen">
          <PositionFigures
            mark={tokenIcon}
            totalUsd={summary.currentBalanceUsd}
            gain={gain}
            testIdPrefix="token-position"
          />

          {getRestrictedAlert()}

          {hasPoolOverview && (
            <PositionTabs
              active={tab}
              onSelect={(next) => {
                setTab(next);
                onTabChange(next);
              }}
            />
          )}

          {activeTab === "your_position" ? (
            <>
              <Section title={t("Your deposits")}>
                <PositionTokenLine
                  icon={tokenIcon}
                  code={row.code}
                  value={formatAccountUsd(deposit?.usd ?? null)}
                  valueTestId={`earn-position-deposit-usd-${row.code}`}
                  amount={formatPositionTokens(
                    deposit ? deposit.tokens : "0",
                    row.code,
                  )}
                />
              </Section>

              <Section title={t("Your earnings")}>
                <div className="PositionScreen__card PositionScreen__earnings">
                  <PositionTokenLine
                    isCard={false}
                    icon={
                      <span className="PositionScreen__earning-mark">
                        {tokenIcon}
                        <span className="PositionScreen__earning-mark__badge">
                          <EarnLeafIcon />
                        </span>
                      </span>
                    }
                    code={row.code}
                    subtitle={t("{{rate}} Deposit APY", {
                      rate: formatRate(summary.apy),
                    })}
                    value={earningGain ?? NO_FIAT_VALUE}
                    valueClassName={`PositionScreen__positive${getGainModifier(
                      "PositionScreen__positive",
                      earningGain,
                    )}`}
                    valueTestId={`earn-position-earnings-usd-${row.code}`}
                    amount={formatPositionTokens(
                      earning ? earning.tokens : "0",
                      row.code,
                    )}
                  />
                  <div className="PositionScreen__divider" />
                  {/* One group, so the rows' own divider and spacing apply
                      between them rather than the card's gap. */}
                  <div>
                    <StatRow
                      label={t("Est. monthly earnings")}
                      value={formatProjection(summary.estMonthlyUsd)}
                      testId="earn-position-est-monthly"
                    />
                    <StatRow
                      label={t("Est. yearly earnings")}
                      value={formatProjection(summary.estYearlyUsd)}
                      testId="earn-position-est-yearly"
                    />
                  </div>
                </div>
              </Section>

              <PositionActivity
                poolId={position.id}
                assetId={row.assetId}
                code={row.code}
                issuer={row.issuer}
                decimals={row.decimals}
                assetIcons={assetIcons}
                poolName={position.name}
                networkDetails={networkDetails}
              />
            </>
          ) : (
            <div
              className="PositionScreen__overview"
              data-testid="token-position-overview"
            >
              <Section title={t("About this pool")}>
                <div className="PositionScreen__body">
                  {t(
                    "Deposit supported tokens into Blend's {{pool}} to earn variable yield from lending. APY may change over time based on market conditions.",
                    { pool: poolName, interpolation: { escapeValue: false } },
                  )}
                </div>
              </Section>

              <Section title={t("Provider")}>
                <div className="PositionScreen__provider-row">
                  <PoolIcon size={40} />
                  {/* Blend's name, not copy: the same in every language. */}
                  <span className="PositionScreen__primary">Blend</span>
                </div>
              </Section>

              <Section title={t("How funds are managed")}>
                <div className="PositionScreen__body">
                  {t(
                    "Your tokens are supplied to Blend's lending pool, where borrowers can access liquidity by providing collateral. Interest earned depends on borrowing activity and pool utilization.",
                  )}
                </div>
              </Section>

              <Section title={t("Risks")}>
                <div className="PositionScreen__body">
                  {t(
                    "Depositing tokens involves smart contract, liquidation, and liquidity risks. Returns are not guaranteed, and withdrawals depend on available pool liquidity.",
                  )}
                </div>
              </Section>

              <Section title={t("Links")}>
                <div className="PositionScreen__links">
                  <button
                    type="button"
                    className="PositionScreen__link"
                    onClick={() =>
                      openTab(getBlendAppUrl(networkDetails.network))
                    }
                    data-testid="token-position-blend-link"
                  >
                    {t("View pool on Blend")}
                    <Icon.LinkExternal01 />
                  </button>
                  {isStellarExpertSupported(networkDetails) && (
                    <button
                      type="button"
                      className="PositionScreen__link"
                      onClick={() =>
                        openTab(
                          `${getStellarExpertUrl(networkDetails)}/contract/${
                            position.id
                          }`,
                        )
                      }
                      data-testid="token-position-explorer-link"
                    >
                      {t("View contract on Stellar Expert")}
                      <Icon.LinkExternal01 />
                    </button>
                  )}
                </div>
              </Section>
            </div>
          )}
        </div>
      </View.Content>
      <PoolFrozenSheet
        isOpen={isFrozenSheetOpen}
        onClose={() => setIsFrozenSheetOpen(false)}
        title={t("Why can’t I deposit?")}
      />
      {canWithdraw && (
        <WithdrawInfoSheet
          isOpen={withdrawSheet !== null}
          // Closing keeps the copy it opened with while it slides out.
          kind={withdrawSheet ?? "limited"}
          totalText={formatPositionTokens(row.suppliedTokens, row.code)}
          availableText={formatPositionTokens(
            toDisplayTokens(available?.toString() ?? null, row.decimals),
            row.code,
          )}
          onClose={() => setWithdrawSheet(null)}
        />
      )}
      {/* Mounted whenever Withdraw is offered for a token with an issuer, not
          only while its trustline is missing: the add's result screen stays
          up after the balances gain the trustline, until Done. The prompt
          comes first so that the sheet, opening as it closes, keeps the
          focus. */}
      {canWithdraw && row.issuer && (
        <>
          <AddTokenPrompt
            isOpen={isAddTokenPromptOpen}
            code={row.code}
            title={t("Add {{code}} to withdraw it", { code: row.code })}
            body={t(
              "You need to add {{code}} to your wallet before you can withdraw it. This requires a 0.5 XLM reserve.",
              { code: row.code },
            )}
            onAdd={() => {
              setIsAddTokenPromptOpen(false);
              setIsAddTrustlineOpen(true);
            }}
            onClose={() => setIsAddTokenPromptOpen(false)}
          />
          {/* Manage Assets' own add-token sheet, as its Add opens it.
              Gated on the open flag rather than always mounted: the review
              reports a rejection when it unmounts undecided, and
              SlideupModal keeps its children mounted while closed. Gated,
              it unmounts once, when the slide-out ends. */}
          <SlideupModal
            isModalOpen={isAddTrustlineOpen}
            setIsModalOpen={() => setIsAddTrustlineOpen(false)}
            ariaLabel={t("Add token")}
          >
            <>
              {isAddTrustlineOpen && (
                <ChangeTrustInternal
                  // A position carries no home domain.
                  asset={{
                    code: row.code,
                    issuer: row.issuer,
                    image:
                      assetIcons[getCanonicalFromAsset(row.code, row.issuer)] ??
                      null,
                    domain: null,
                  }}
                  addTrustline
                  networkDetails={networkDetails}
                  // The account that signs: the one in view, as Manage Assets
                  // reads it.
                  publicKey={activePublicKey}
                  onCancel={() => setIsAddTrustlineOpen(false)}
                  onSuccess={() => setIsAddTrustlineOpen(false)}
                  onTransactionSuccess={() => onTrustlineAdded?.()}
                  // The "you can close this tab" hint only makes sense in
                  // the standalone popup.
                  hideCloseTabHint
                />
              )}
            </>
          </SlideupModal>
        </>
      )}
    </View>
  );
};
