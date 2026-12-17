import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { Button, Icon, Loader, Notification } from "@stellar/design-system";

import {
  getStellarExpertUrl,
  isStellarExpertSupported,
} from "popup/helpers/account";
import { emitMetric } from "helpers/metrics";
import { truncatedPublicKey } from "helpers/stellar";
import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";

import { AppDispatch } from "popup/App";
import { ROUTES } from "popup/constants/routes";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import {
  SheetHeader,
  SheetHeaderAction,
  SheetHeaderIconTone,
  SheetHeaderLayout,
} from "popup/components/SheetHeader";
import { SheetLayout } from "popup/components/SheetLayout";
import { SlideupModal } from "popup/components/SlideupModal";
import { showToast } from "popup/basics/shadcn/Toast";
import {
  allAccountsSelector,
  publicKeySelector,
} from "popup/ducks/accountServices";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import {
  clearBalancesForAccount,
  clearCollectiblesForAccount,
} from "popup/ducks/cache";
import { navigateTo, openTab } from "popup/helpers/navigate";
import { HomeTotal, getAccountRowLabel } from "popup/helpers/homeTotal";
import { IdenticonImg } from "popup/components/identicons/IdenticonImg";
import { WalletRow } from "popup/components/account/WalletRow";
import { RenameWallet } from "popup/components/account/RenameWallet";
import { AddWallet } from "popup/components/account/AddWallet";

import {
  getSettledRowValue,
  useGetWalletsData,
} from "./hooks/useGetWalletsData";

import "./styles.scss";

type SheetBody = "list" | "rename" | "add";

// How long the sheet stays up after a switch lands, so Home updates under it
// first. Mobile's account switcher waits the same.
const ACCOUNT_SWITCH_DISMISS_DELAY_MS = 500;

interface AccountSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onAccountChanged: (updated: { publicKey: string }) => Promise<void>;
  /**
   * Home's total for the active account. The active row shows it, so the row
   * and Home never disagree; the other rows show what the list read.
   */
  activeTotal?: HomeTotal;
}

/**
 * The account switcher sheet: the active account's identity and actions, the
 * list of wallets, and Add wallet.
 *
 * Rename and Add wallet are body states rather than overlays. They used to be
 * absolutely-positioned layers over the full-screen Wallets view, which cannot
 * work here -- SlideupModal is a containing block for fixed descendants and
 * measures its height from in-flow content only, so an overlay would be clipped
 * and would collapse the card.
 */
export const AccountSheet = ({
  isOpen,
  onClose,
  onAccountChanged,
  activeTotal,
}: AccountSheetProps) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const [body, setBody] = useState<SheetBody>("list");
  const [renameKey, setRenameKey] = useState("");
  // The account a switch, still running, is moving to.
  const [switchingKey, setSwitchingKey] = useState<string | null>(null);
  // True while this sheet is mounted and open; a switch that lands after the
  // sheet closed or went away has nothing to dismiss.
  const isOpenRef = useRef(false);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const { state: dataState, fetchData } = useGetWalletsData();
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const allAccounts = useSelector(allAccountsSelector);
  // Fallback for the error state, where the fetch yields no data but Redux
  // still holds the active account from the last successful load.
  const reduxPublicKey = useSelector(publicKeySelector);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    isOpenRef.current = true;
    // Always reopen on the list; a sheet closed mid-rename would otherwise
    // come back to a stale form.
    setBody("list");
    setRenameKey("");
    setSwitchingKey(null);
    const getData = async () => {
      await fetchData(true);
    };
    getData();
    return () => {
      isOpenRef.current = false;
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const isLoading =
    dataState.state === RequestState.IDLE ||
    dataState.state === RequestState.LOADING;
  const hasError = dataState.state === RequestState.ERROR;

  // No REROUTE or onboarding handling here, unlike the screen this replaces:
  // the sheet only ever mounts inside Home, which has already resolved both.
  // The reroute arm is still narrowed away rather than asserted past, so this
  // falls back to Redux if it ever does come back.
  const resolvedData =
    !hasError && dataState.data?.type === AppDataType.RESOLVED
      ? dataState.data
      : null;
  const activePublicKey = resolvedData?.publicKey || reduxPublicKey;
  const accountValue = resolvedData?.accountValue;
  const isFetchingTokenPrices = resolvedData?.isFetchingTokenPrices || false;
  const activeAccountName =
    allAccounts.find((account) => account.publicKey === activePublicKey)
      ?.name || "";

  /**
   * Switches to `publicKey` with the sheet open, as on mobile: the tapped row
   * shows a spinner and the others take no tap while Home makes the account
   * active and reads its app data, then, 500 ms later so Home has updated
   * underneath, the sheet closes. Home stays on screen throughout. A switch
   * that fails leaves the sheet open at once, its rows tappable again; Home
   * reports the failure. The active account's row just closes the sheet, as
   * on mobile: there is nothing to switch to.
   */
  const switchAccount = async (publicKey: string) => {
    if (switchingKey) {
      return;
    }
    if (publicKey === activePublicKey) {
      onClose();
      return;
    }
    setSwitchingKey(publicKey);
    dispatch(clearBalancesForAccount({ publicKey, networkDetails }));
    dispatch(clearCollectiblesForAccount({ publicKey, networkDetails }));
    try {
      await onAccountChanged({ publicKey });
    } catch {
      setSwitchingKey(null);
      return;
    }
    if (!isOpenRef.current) {
      return;
    }
    // The row keeps its spinner, and the others stay disabled, until the sheet
    // closes. The badge stays on the new account while the sheet slides away;
    // the next open starts over.
    dismissTimerRef.current = setTimeout(() => {
      dismissTimerRef.current = undefined;
      onClose();
    }, ACCOUNT_SWITCH_DISMISS_DELAY_MS);
  };

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(activePublicKey);
      emitMetric(METRIC_NAMES.accountPublicKeyCopied);
      showToast(() => (
        <Notification
          variant="success"
          title={t("Address {{address}} copied!", {
            address: truncatedPublicKey(activePublicKey),
          })}
        />
      ));
    } catch {
      showToast(() => (
        <Notification
          variant="error"
          title={t("Couldn’t copy your wallet address")}
        />
      ));
    }
  };

  // Each body supplies its pinned header and footer; the list between them is
  // what scrolls, under the sheet's edge fades, like mobile's wallets sheet.
  const renderSheet = () => {
    if (body === "rename") {
      // RenameWallet ships its own header, so it stands alone as the whole body.
      return {
        header: undefined,
        footer: undefined,
        content: (
          <RenameWallet
            allAccounts={allAccounts}
            publicKey={renameKey}
            onSubmit={() => fetchData(true)}
            onClose={() => setBody("list")}
          />
        ),
      };
    }

    if (body === "add") {
      return {
        header: (
          <SheetHeader
            layout={SheetHeaderLayout.Centered}
            title={t("Add wallet")}
            leading={
              <SheetHeaderAction
                onClick={() => setBody("list")}
                aria-label={t("Back")}
                data-testid="account-sheet-add-back"
              >
                <Icon.ArrowLeft />
              </SheetHeaderAction>
            }
            onClose={onClose}
            // The X in the settings gear's colour, across this sheet.
            iconTone={SheetHeaderIconTone.Secondary}
            closeTestId="AccountSheet__close"
          />
        ),
        footer: undefined,
        content: <AddWallet />,
      };
    }

    return {
      header: (
        <SheetHeader
          leading={
            <SheetHeaderAction
              onClick={() => navigateTo(ROUTES.settings, navigate)}
              aria-label={t("Settings")}
              data-testid="account-sheet-settings"
            >
              <Icon.Settings02 />
            </SheetHeaderAction>
          }
          onClose={onClose}
          // The X in the settings gear's colour, across this sheet.
          iconTone={SheetHeaderIconTone.Secondary}
          closeTestId="AccountSheet__close"
        />
      ),
      footer: (
        <div className="AccountSheet__add-wallet">
          <Button
            size="xl"
            isRounded
            variant="tertiary"
            iconPosition="left"
            icon={<Icon.Plus />}
            onClick={() => setBody("add")}
            data-testid="add-wallet"
          >
            {t("Add wallet")}
          </Button>
        </div>
      ),
      content: (
        <>
          <div className="AccountSheet__identity" data-testid="wallets-header">
            <div className="AccountSheet__identity__identicon">
              <IdenticonImg publicKey={activePublicKey} />
            </div>
            {/* Name and address are one tight block; the 16px gap belongs
              between the identicon, this block, and the action row. */}
            <div className="AccountSheet__identity__text">
              <div className="AccountSheet__identity__name">
                {activeAccountName}
              </div>
              <div className="AccountSheet__identity__address">
                {truncatedPublicKey(activePublicKey)}
              </div>
            </div>
            <div className="AccountSheet__identity__actions">
              <button
                className="AccountSheet__identity__action"
                onClick={() => navigateTo(ROUTES.viewPublicKey, navigate)}
                data-testid="wallets-header-qr"
                aria-label={t("Show QR code")}
              >
                <Icon.QrCode02 />
              </button>
              {/* account.public_key_copied carries no source and never the raw
                key. Emitted from copyAddress only once the clipboard write
                succeeds, so failed copies aren't counted. */}
              <button
                className="AccountSheet__identity__action"
                onClick={copyAddress}
                data-testid="wallets-header-copy"
                aria-label={t("Copy wallet address")}
              >
                <Icon.Copy01 />
              </button>
              {/* Gated on stellar.expert's supported networks, not merely on
                "not a custom network": it has no Futurenet explorer, and
                experimental mode makes Futurenet the active network. */}
              {isStellarExpertSupported(networkDetails) ? (
                <button
                  className="AccountSheet__identity__action"
                  onClick={() => {
                    openTab(
                      `${getStellarExpertUrl(networkDetails)}/account/${activePublicKey}`,
                    );
                    emitMetric(METRIC_NAMES.accountStellarExpertOpened);
                  }}
                  data-testid="wallets-header-explorer"
                  aria-label={t("View on stellar.expert")}
                >
                  <Icon.LinkExternal01 />
                </button>
              ) : null}
              <button
                className="AccountSheet__identity__action"
                onClick={() => {
                  setRenameKey(activePublicKey);
                  setBody("rename");
                }}
                data-testid="wallets-header-edit-name"
                aria-label={t("Rename wallet")}
              >
                <Icon.Edit01 />
              </button>
            </div>
          </div>

          <div className="AccountSheet__divider" />

          <div className="AccountSheet__list">
            {hasError ? (
              <Notification
                variant="error"
                title={t("Failed to fetch your wallets.")}
              >
                {t("Your wallets could not be fetched at this time.")}
              </Notification>
            ) : (
              allAccounts.map(
                ({ publicKey, name, imported, hardwareWalletType }) => {
                  const isSelected = activePublicKey === publicKey;
                  // Home's total belongs to the account that is active, not
                  // to the one a running switch is moving to.
                  // Until this open's read resolves the accounts, a row
                  // shows its last settled value, if it has one.
                  let totalValueUsd = resolvedData
                    ? accountValue?.[publicKey]
                    : getSettledRowValue(networkDetails, publicKey);
                  if (isSelected && activeTotal && !switchingKey) {
                    totalValueUsd = getAccountRowLabel(activeTotal);
                  }

                  return (
                    <WalletRow
                      key={publicKey}
                      isFetchingTokenPrices={isFetchingTokenPrices}
                      accountName={name}
                      accountValue={totalValueUsd}
                      isImported={imported}
                      hardwareWalletType={hardwareWalletType}
                      publicKey={publicKey}
                      isSelected={isSelected}
                      isSwitching={switchingKey === publicKey}
                      isAccountSwitching={switchingKey !== null}
                      onClick={switchAccount}
                    />
                  );
                },
              )
            )}
            {isLoading ? (
              <div className="AccountSheet__loader">
                <Loader size="1rem" />
              </div>
            ) : null}
          </div>
        </>
      ),
    };
  };

  const { header, footer, content } = renderSheet();

  return (
    <SlideupModal
      isModalOpen={isOpen}
      setIsModalOpen={onClose}
      ariaLabel={t("Wallets")}
    >
      <SheetLayout header={header} footer={footer} data-testid="AccountSheet">
        <div className="AccountSheet">{content}</div>
      </SheetLayout>
    </SlideupModal>
  );
};
