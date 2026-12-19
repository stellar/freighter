import React, { useState } from "react";
import { useNavigate, NavLink } from "react-router-dom";
import { useSelector } from "react-redux";

import { Icon, NavButton } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { isEarnSupportedNetwork } from "@shared/constants/blend";

import { ROUTES } from "popup/constants/routes";
import {
  earnDepositSelector,
  maintenanceBannerSelector,
} from "popup/ducks/remoteConfig";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import { View } from "popup/basics/layout/View";
import IconEarn from "popup/assets/icon-earn.svg?react";
import { navigateTo } from "popup/helpers/navigate";
import { AccountChip } from "popup/components/account/AccountChip";
import { AccountSheet } from "popup/components/account/AccountSheet";
import { ConnectedAppsSheet } from "popup/components/account/ConnectedAppsSheet";
import { AccountTabs } from "popup/components/account/AccountTabs";
import { HomeTotal } from "popup/components/account/HomeTotal";
import { HomeOfflineNotice } from "popup/components/account/HomeOfflineNotice";
import { HomeTotal as HomeTotalData } from "popup/helpers/homeTotal";
import { MaintenanceBanner } from "popup/components/MaintenanceBanner";

import "./styles.scss";

// The Add / Send / Swap tiles under the balance, plus Earn where it is offered
// (see EARN_TILE). The labels are existing translation keys, translated at
// render.
const ACTION_TILES = [
  {
    route: ROUTES.addFunds,
    icon: <Icon.Plus />,
    label: "Add",
    testId: "nav-link-add",
  },
  {
    route: ROUTES.sendPayment,
    icon: <Icon.ArrowUp />,
    label: "Send",
    testId: "nav-link-send",
  },
  {
    route: ROUTES.swap,
    icon: <Icon.RefreshCw02 />,
    label: "Swap",
    testId: "nav-link-swap",
  },
];

// Fourth tile, shown only while the `earn_deposit` flag is on and the network
// has an allowlisted Blend pool (pubnet and testnet).
const EARN_TILE = {
  route: ROUTES.earn,
  icon: <IconEarn className="AccountHeader__earn-icon" />,
  label: "Earn",
  testId: "nav-link-earn",
};

interface AccountHeaderProps {
  allowList: string[];
  currentAccountName: string;
  onAccountChanged: (updated: { publicKey: string }) => Promise<void>;
  onAllowListRemove: () => void;
  publicKey: string;
  /** Home's total: tokens and positions, in one of its looks. */
  total: HomeTotalData;
  /** Set while the browser has no connection: a notice shows above the total. */
  isOffline?: boolean;
  /** Runs when the balance information sheet opens from a tap. */
  onTotalInfoOpen?: (total: HomeTotalData) => void;
  /**
   * Set while Earn's pool is frozen: the Earn tile runs it, to say why,
   * instead of opening Earn.
   */
  onEarnUnavailable?: () => void;
}

export const AccountHeader = ({
  allowList,
  currentAccountName,
  onAccountChanged,
  onAllowListRemove,
  publicKey,
  total,
  isOffline = false,
  onTotalInfoOpen,
  onEarnUnavailable,
}: AccountHeaderProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [isAccountSheetOpen, setIsAccountSheetOpen] = useState(false);
  const [isConnectedAppsOpen, setIsConnectedAppsOpen] = useState(false);
  // MaintenanceBanner renders under the same condition.
  const { enabled, content } = useSelector(maintenanceBannerSelector);
  const hasBanner = enabled && !!content;
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const isEarnDepositEnabled = useSelector(earnDepositSelector);
  const actionTiles =
    isEarnDepositEnabled && isEarnSupportedNetwork(networkDetails)
      ? [...ACTION_TILES, EARN_TILE]
      : ACTION_TILES;

  return (
    <>
      <View.AppHeader
        isAccountHeader
        isSolid={hasBanner}
        topContent={<MaintenanceBanner />}
        leftContent={
          <AccountChip
            accountName={currentAccountName}
            publicKey={publicKey}
            onClick={() => setIsAccountSheetOpen(true)}
          />
        }
        rightContent={
          <div className="AccountHeader__icon-btns">
            <div data-testid="account-header-qr-button">
              <NavButton
                title={t("Account details")}
                id="nav-btn-qr"
                icon={<Icon.QrCode02 />}
                onClick={() => navigateTo(ROUTES.viewPublicKey, navigate)}
              />
            </div>
            <div data-testid="account-header-connected-apps-button">
              <NavButton
                title={t("Connected apps")}
                id="nav-btn-connected-apps"
                icon={<Icon.NotificationBox />}
                onClick={() => setIsConnectedAppsOpen(true)}
              />
            </div>
          </div>
        }
      />

      {/* Outside the pinned header, so it scrolls up under the row's fade.
          A flow sibling of View.Content, which keeps it above the account
          notifications as before. */}
      <View.Inset hasVerticalBorder additionalClassName="AccountHeader__hero">
        <div
          className={`AccountHeader__account-info${
            isOffline ? " AccountHeader__account-info--offline" : ""
          }`}
          data-testid="account-header"
        >
          {isOffline && <HomeOfflineNotice />}
          <HomeTotal total={total} onInfoOpen={onTotalInfoOpen} />
          <div className="AccountHeader__actions">
            {actionTiles.map(({ route, icon, label, testId }) => (
              <NavLink
                key={testId}
                to={route}
                className="AccountHeader__actions__column"
                onClick={
                  route === ROUTES.earn && onEarnUnavailable
                    ? (event) => {
                        event.preventDefault();
                        onEarnUnavailable();
                      }
                    : undefined
                }
                data-testid={testId}
              >
                {icon}
                <span>{t(label)}</span>
              </NavLink>
            ))}
          </div>
        </div>
        <AccountTabs />
      </View.Inset>

      <AccountSheet
        isOpen={isAccountSheetOpen}
        onClose={() => setIsAccountSheetOpen(false)}
        onAccountChanged={onAccountChanged}
        activeTotal={total}
      />
      <ConnectedAppsSheet
        allowList={allowList}
        isOpen={isConnectedAppsOpen}
        onClose={() => setIsConnectedAppsOpen(false)}
        onRefresh={onAllowListRemove}
      />
    </>
  );
};
