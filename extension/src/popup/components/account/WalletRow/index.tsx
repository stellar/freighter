import React from "react";
import { useTranslation } from "react-i18next";
import { Icon, Loader } from "@stellar/design-system";

import { Shimmer } from "popup/components/Shimmer";
import { IdenticonImg } from "popup/components/identicons/IdenticonImg";
import { truncatedPublicKey } from "helpers/stellar";
import { WalletType } from "@shared/constants/hardwareWallet";

import "./styles.scss";

interface WalletRowProps {
  isFetchingTokenPrices: boolean;
  accountName: string;
  /** Display-ready USD total: an amount, a zero, or the no-value placeholder.
   * Null, or absent while the accounts are still being fetched, means it is
   * still being counted and the row shimmers. */
  accountValue?: string | null;
  isImported: boolean;
  hardwareWalletType?: WalletType;
  isSelected: boolean;
  publicKey: string;
  onClick: (publicKey: string) => unknown;
  /** The account a switch, still running, is moving to. */
  isSwitching?: boolean;
  /**
   * A switch is running, to this row's account or another: the selected
   * badge moves to the row being switched to, and the other rows take no
   * tap.
   */
  isAccountSwitching?: boolean;
}

export const WalletRow = ({
  isFetchingTokenPrices,
  accountName,
  accountValue,
  isImported,
  hardwareWalletType,
  isSelected,
  publicKey,
  onClick,
  isSwitching = false,
  isAccountSwitching = false,
}: WalletRowProps) => {
  const { t } = useTranslation();
  const shortPublicKey = truncatedPublicKey(publicKey);

  const isImportedWallet = !!hardwareWalletType || isImported;

  // Totals arrive in batches, so a resolved row keeps its value while the
  // rows behind it are still loading.
  const isTotalLoading =
    accountValue === null || (!accountValue && isFetchingTokenPrices);
  // The data hook decides zero-vs-unavailable via getTotalUsdLabel and hands
  // down the finished label, so there is nothing to interpret here.
  const balanceLabel = accountValue ?? "";
  const isBadgeShown = isSwitching || (isSelected && !isAccountSwitching);
  const isDisabled = isAccountSwitching && !isSwitching;

  return (
    // role/aria-current match BalanceRow, the sibling list row. The active
    // account is otherwise conveyed only by the badge on its avatar, which
    // says nothing to a screen reader.
    <div
      className={`WalletRow${isSwitching ? " WalletRow--switching" : ""}${
        isDisabled ? " WalletRow--disabled" : ""
      }`}
      onClick={isAccountSwitching ? undefined : () => onClick(publicKey)}
      role="button"
      aria-current={isSelected ? true : undefined}
      aria-disabled={isDisabled ? true : undefined}
      aria-busy={isSwitching ? true : undefined}
      data-testid="wallet-row-select"
    >
      <div className="WalletRow__identicon">
        <div className="identicon-wrapper">
          <IdenticonImg publicKey={publicKey} />
        </div>
        {isBadgeShown ? (
          <div
            className="WalletRow__identicon__selected-check"
            data-testid="wallet-row-selected-check"
          >
            <Icon.Check />
          </div>
        ) : null}
      </div>
      <div className="WalletRow__details">
        <p className="detail-name">{accountName}</p>
        <p className="detail-address">
          {shortPublicKey}
          {isImportedWallet ? (
            <>
              {/* Decorative separator; the address and label are already
                  distinct to a screen reader without it. */}
              <span className="detail-separator" aria-hidden="true">
                •
              </span>
              <span className="detail-imported">{t("Imported")}</span>
            </>
          ) : null}
        </p>
      </div>
      <div className="WalletRow__balance" data-testid="wallet-row-balance">
        {isTotalLoading ? (
          <Shimmer
            width="3.5rem"
            height="1rem"
            data-testid="wallet-row-balance-shimmer"
          />
        ) : (
          balanceLabel
        )}
      </div>
      {isSwitching ? (
        // Over the whole row, its balance still showing underneath.
        <div className="WalletRow__switching-overlay">
          <span data-testid="wallet-row-switching-spinner">
            <Loader size="1rem" />
          </span>
        </div>
      ) : null}
    </div>
  );
};
