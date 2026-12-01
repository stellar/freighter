import React, { useEffect, useState } from "react";
import BigNumber from "bignumber.js";
import classnames from "classnames";
import { Icon, IconButton, Loader, Text } from "@stellar/design-system";
import { useTranslation } from "react-i18next";
import { useSelector } from "react-redux";
import { Navigate, useLocation } from "react-router-dom";

import { BlendCatalogPool } from "@shared/api/types/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { getBlendAppUrl } from "popup/constants/externalLinks";
import { PoolIcon } from "popup/components/earn/PoolIcon";
import { formatPoolName } from "popup/components/earn/helpers/formatPoolName";
import { formatRatePercent } from "popup/components/earn/helpers/formatPoolStats";
import { BalanceRow } from "popup/components/BalanceRow";
import { SlideupModal } from "popup/components/SlideupModal";
import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { newTabHref } from "helpers/urls";
import { closeWindow, openTab } from "popup/helpers/navigate";
import { NO_FIAT_VALUE, formatAmount } from "popup/helpers/formatters";
import { useNetworkFees } from "popup/helpers/useNetworkFees";
import { getSwapTotalFee } from "popup/components/swap/SwapAmount/hooks/useSimulateSwapData";
import { getCanonicalFromAsset } from "@shared/helpers/stellar";
import { isNativeContract } from "@shared/helpers/assetIdentity";
import { transactionDataSelector } from "popup/ducks/transactionSubmission";
import { getAvailableBalance } from "popup/helpers/soroban";
import {
  POOL_FROZEN_INFO_SOURCE,
  trackEarnBalanceInsufficientShown,
  trackEarnPoolFrozenInfoOpened,
} from "popup/metrics/earn";
import {
  PoolFrozenBanner,
  PoolFrozenSheet,
} from "popup/components/earn/PoolFrozenBanner";
import { isPoolFrozen } from "popup/components/earn/helpers/poolStatus";

import { NotEnoughTokenSheet } from "./NotEnoughTokenSheet";
import {
  getNotEnoughVariant,
  hasSwappableBalance,
  isOnrampableAsset,
} from "./helpers/getNotEnoughVariant";
import {
  EarnTokenOption,
  ResolvedEarnTokens,
  useGetEarnTokensData,
} from "./hooks/useGetEarnTokensData";

import "./styles.scss";

interface EarnTokenPickerProps {
  onClose: () => void;
  /** A token the account holds — proceeds to the amount screen. */
  onSelect: (option: EarnTokenOption, resolved: ResolvedEarnTokens) => void;
  /** The user chose to swap into a token they hold none of. */
  onSwapRequested: (
    option: EarnTokenOption,
    resolved: ResolvedEarnTokens,
  ) => void;
  /** Bumped by the caller after a swap so the list re-fetches its balances. */
  refreshKey?: number;
}

/** The asterisk that ties each rate to the footnote under the list. */
const FootnoteMark = () => (
  <sup className="EarnTokenPicker__footnote-mark">*</sup>
);

/**
 * Solid pill showing the pool's headline rate for an asset: green, or grey on
 * a row that can't be picked.
 */
const ApyBadge = ({
  apy,
  code,
  isDisabled,
}: {
  apy: number | null;
  code: string;
  isDisabled: boolean;
}) => {
  const { t } = useTranslation();

  return (
    <div
      className={classnames("EarnTokenPicker__apy", {
        "EarnTokenPicker__apy--disabled": isDisabled,
      })}
      data-testid={`earn-apy-${code}`}
    >
      {/* A null rate means no fresh oracle price — genuinely unknown, and
          distinct from a rate that really is zero. */}
      {apy === null ? (
        NO_FIAT_VALUE
      ) : (
        <>
          {t("{{rate}}% APY", { rate: formatRatePercent(apy) })}
          <FootnoteMark />
        </>
      )}
    </div>
  );
};

/**
 * The screen's chrome: the close affordance and the title. Shared by the
 * loading, error and list states so the title doesn't move when the list
 * resolves.
 */
const PickerShell = ({
  onClose,
  banner,
  children,
  "data-testid": dataTestId,
}: {
  onClose: () => void;
  /** Shown above the title, as the frozen-pool warning is. */
  banner?: React.ReactNode;
  children: React.ReactNode;
  "data-testid": string;
}) => {
  const { t } = useTranslation();

  return (
    <div className="EarnTokenPicker" data-testid={dataTestId}>
      <div className="EarnTokenPicker__header">
        <IconButton
          type="button"
          icon={<Icon.X />}
          altText={t("Close")}
          aria-label={t("Close")}
          // The design's 24px X in Text/Primary.
          customSize="1.5rem"
          customColor="var(--sds-clr-gray-12)"
          onClick={onClose}
          data-testid="earn-token-picker-close"
        />
      </div>

      <div className="EarnTokenPicker__content">
        {banner}
        <div className="EarnTokenPicker__copy">
          <h1 className="EarnTokenPicker__title">{t("Choose a token")}</h1>
          <div className="EarnTokenPicker__subtitle">
            {t("Select a token to deposit and earn yield.")}
          </div>
        </div>

        {children}
      </div>
    </div>
  );
};

/**
 * The "Deposit into" chip. Shown with the list rather than behind the spinner,
 * so its label appears once, with the pool's name, instead of reading "Blend"
 * and then growing when the catalog loads.
 */
const DepositInto = ({
  pool,
  networkDetails,
}: {
  pool: BlendCatalogPool | null;
  networkDetails: NetworkDetails;
}) => {
  const { t } = useTranslation();

  return (
    <div className="EarnTokenPicker__deposit-into">
      <div className="EarnTokenPicker__label">{t("Deposit into")}</div>
      {/* Opens Blend's app for the network, as on mobile. The protocol's own
          name is not translated. */}
      <button
        type="button"
        className="EarnTokenPicker__protocol"
        onClick={() => openTab(getBlendAppUrl(networkDetails.network))}
        data-testid="earn-protocol-chip"
      >
        <PoolIcon size={16} />
        <span className="EarnTokenPicker__protocol-name">
          {pool ? `Blend · ${formatPoolName(pool.name, t)}` : "Blend"}
        </span>
        <Icon.LinkExternal01 />
      </button>
    </div>
  );
};

export const EarnTokenPicker = ({
  onClose,
  onSelect,
  onSwapRequested,
  refreshKey = 0,
}: EarnTokenPickerProps) => {
  const { t } = useTranslation();
  const location = useLocation();
  const { state, fetchData } = useGetEarnTokensData();
  const { recommendedFee } = useNetworkFees();
  const { transactionFee } = useSelector(transactionDataSelector);
  const [notEnoughToken, setNotEnoughToken] = useState<EarnTokenOption | null>(
    null,
  );
  const [isFrozenSheetOpen, setIsFrozenSheetOpen] = useState(false);

  useEffect(() => {
    // The first load lists what Home already fetched; the refresh after a swap
    // needs the balances as they are now.
    fetchData(refreshKey === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  // Onboarding guard, matching SwapAsset: a half-onboarded account gets sent
  // back to where it left off rather than shown an empty picker.
  if (state.data?.type === AppDataType.REROUTE) {
    if (state.data.shouldOpenTab) {
      openTab(newTabHref(state.data.routeTarget));
      closeWindow();
    }
    // `from` brings the user back here after unlocking, as every other
    // reroute does.
    return (
      <Navigate
        to={state.data.routeTarget}
        state={{ from: location }}
        replace
      />
    );
  }

  const isLoading =
    state.state === RequestState.IDLE || state.state === RequestState.LOADING;

  if (isLoading) {
    return (
      <PickerShell onClose={onClose} data-testid="earn-token-picker-loading">
        <div className="EarnTokenPicker__loader">
          <Loader size="2rem" />
        </div>
      </PickerShell>
    );
  }

  if (state.state === RequestState.ERROR) {
    return (
      <PickerShell onClose={onClose} data-testid="earn-token-picker-error">
        <Text as="p" size="sm">
          {t("We couldn’t load earnable tokens. Please try again.")}
        </Text>
      </PickerShell>
    );
  }

  const data = state.data as ResolvedEarnTokens;

  const resolveNotEnoughVariant = (option: EarnTokenOption) => {
    // Swapping into a token the account has no trustline for opens one first,
    // in the same transaction: a second operation for the fee, and another base
    // reserve of XLM.
    const requiresTrustline = !option.hasTrustline;
    return getNotEnoughVariant({
      isOnrampable: isOnrampableAsset(option.code, data.networkDetails),
      isSwappable: hasSwappableBalance({
        balances: data.balances.balances,
        // A token without an issuer here is one the account holds none of, so
        // it has no balance of its own to exclude.
        targetCanonical: option.issuer
          ? getCanonicalFromAsset(option.code, option.issuer)
          : "",
        transactionFee: getSwapTotalFee({
          recommendedFee,
          opCount: requiresTrustline ? 2 : 1,
        }),
        requiresTrustline,
      }),
    });
  };

  const openNotEnoughSheet = (option: EarnTokenOption) => {
    // The same resolver the sheet renders from, so the reported variant can
    // never disagree with the buttons the user was actually shown.
    trackEarnBalanceInsufficientShown({
      assetCode: option.code,
      variant: resolveNotEnoughVariant(option),
    });
    setNotEnoughToken(option);
  };

  // XLM's total includes the minimum balance the account can't spend, so its
  // row shows what the deposit screen will offer, worked out as that screen's
  // "available" is, as on mobile. Other tokens show their balance.
  const spendableXlm = getAvailableBalance({
    assetCanonical: "native",
    balances: data.balances.balances,
    recommendedFee: transactionFee || recommendedFee,
  });
  const getRowAmount = (option: EarnTokenOption) =>
    isNativeContract(option.assetId, data.networkDetails.networkPassphrase)
      ? spendableXlm
      : option.total;

  // Held is what can be deposited, not what is in the wallet. XLM that is all
  // minimum balance goes with the tokens the account has none of, whose tap
  // offers ways to get more, instead of opening an amount screen that can't
  // go on.
  const canDeposit = (option: EarnTokenOption) =>
    new BigNumber(getRowAmount(option)).gt(0);
  const held = data.held.filter(canDeposit);
  const supported = [
    ...data.held.filter((option) => !canDeposit(option)),
    ...data.supported,
  ];

  const isFrozen = isPoolFrozen(data.pool);

  // A frozen pool's rows show what it holds, but take no tap: there is no
  // deposit to start.
  const renderRow = (option: EarnTokenOption, isHeld: boolean) => (
    <BalanceRow
      key={option.assetId}
      code={option.code}
      issuerKey={option.issuer}
      iconUrl={option.iconUrl}
      amount={`${formatAmount(getRowAmount(option))} ${option.code}`}
      rightSlot={
        <ApyBadge apy={option.apy} code={option.code} isDisabled={isFrozen} />
      }
      onClick={
        isFrozen
          ? undefined
          : () => (isHeld ? onSelect(option, data) : openNotEnoughSheet(option))
      }
      data-testid={`earn-token-row-${option.code}`}
    />
  );

  const renderSection = (
    title: string,
    options: EarnTokenOption[],
    isHeld: boolean,
  ) => (
    <div className="EarnTokenPicker__section">
      <h2 className="EarnTokenPicker__section-title">{title}</h2>
      <div className="EarnTokenPicker__rows">
        {options.map((option) => renderRow(option, isHeld))}
      </div>
    </div>
  );

  // The row as the list has it now: its icon can arrive after the tap.
  const notEnoughOption = notEnoughToken
    ? [...data.held, ...data.supported].find(
        (option) => option.assetId === notEnoughToken.assetId,
      ) || notEnoughToken
    : null;
  const notEnoughVariant = notEnoughOption
    ? resolveNotEnoughVariant(notEnoughOption)
    : null;

  const hasHeld = held.length > 0;
  // The footnote explains the rates' asterisk, so it goes only with a rate.
  const isRateShown = [...held, ...supported].some(
    (option) => option.apy !== null,
  );

  return (
    <>
      <PickerShell
        onClose={onClose}
        data-testid="earn-token-picker"
        banner={
          isFrozen && (
            <PoolFrozenBanner
              onOpen={() => {
                setIsFrozenSheetOpen(true);
                if (data.pool) {
                  trackEarnPoolFrozenInfoOpened({
                    poolId: data.pool.id,
                    poolStatus: data.pool.status,
                    source: POOL_FROZEN_INFO_SOURCE.EARN_SELECT_TOKEN,
                  });
                }
              }}
            />
          )
        }
      >
        <DepositInto pool={data.pool} networkDetails={data.networkDetails} />

        <div
          className={classnames("EarnTokenPicker__sections", {
            "EarnTokenPicker__sections--disabled": isFrozen,
          })}
        >
          {hasHeld ? (
            renderSection(t("In your wallet"), held, true)
          ) : (
            <div
              className="EarnTokenPicker__empty"
              data-testid="earn-token-empty"
            >
              <Text as="div" size="md" weight="medium">
                {t("No supported tokens in your wallet")}
              </Text>
              <div className="EarnTokenPicker__empty-body">
                {t("Add a supported token to start earning.")}
              </div>
            </div>
          )}
          {supported.length > 0 &&
            renderSection(t("Supported tokens"), supported, false)}
        </div>

        {isRateShown && (
          <div
            className="EarnTokenPicker__disclaimer"
            data-testid="earn-apy-disclaimer"
          >
            <FootnoteMark />
            {t("APY is variable and subject to change.")}
          </div>
        )}
      </PickerShell>

      <PoolFrozenSheet
        isOpen={isFrozenSheetOpen}
        onClose={() => setIsFrozenSheetOpen(false)}
        actionLabel={t("Back to home")}
        onAction={onClose}
      />

      <SlideupModal
        isModalOpen={Boolean(notEnoughToken)}
        setIsModalOpen={(isOpen) => {
          if (!isOpen) {
            setNotEnoughToken(null);
          }
        }}
        ariaLabel={
          notEnoughToken
            ? t("Not enough {{code}}", { code: notEnoughToken.code })
            : undefined
        }
      >
        {notEnoughOption && notEnoughVariant ? (
          <NotEnoughTokenSheet
            option={notEnoughOption}
            variant={notEnoughVariant}
            onClose={() => setNotEnoughToken(null)}
            onSwap={() => {
              setNotEnoughToken(null);
              onSwapRequested(notEnoughOption, data);
            }}
          />
        ) : (
          <div />
        )}
      </SlideupModal>
    </>
  );
};
