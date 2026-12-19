import React from "react";
import { Icon } from "@stellar/design-system";
import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { ROUTES } from "popup/constants/routes";
import { AlertCard, AlertCardVariant } from "popup/components/AlertCard";
import { InlineAddButton } from "popup/components/account/InlineAddButton";
import { TabsList } from "popup/views/Account/contexts/activeTabContext";
import StellarLogo from "popup/assets/stellar-logo.png";
import BlendIcon from "popup/assets/blend-icon.png";
import UsdcLogo from "popup/assets/home-error-sample/usdc.png";
import PenguinOne from "popup/assets/home-error-sample/penguin-1.png";
import PenguinTwo from "popup/assets/home-error-sample/penguin-2.png";

import "./styles.scss";

// The sample under the notice is illustrative and blurred past reading: the
// figures stand for a typical tab, not for the account, so they are not
// translated.
const SAMPLE_TOKENS = [
  {
    code: "USDC",
    name: "USDC",
    amount: "550.00 USDC",
    value: "$550.00",
    delta: "+0.02%",
    isGain: true,
    logo: UsdcLogo,
  },
  {
    code: "XLM",
    name: "Stellar Lumens",
    amount: "1,000.00 XLM",
    value: "$445.10",
    delta: "-2.15%",
    isGain: false,
    logo: StellarLogo,
  },
];
const SAMPLE_POOL = {
  name: "Fixed Pool v2 · Blend",
  value: "$650.12",
  delta: "+0.02%",
  apy: "14.22% Net APY",
};
const SAMPLE_COLLECTION_NAME = "Penguins";
const SAMPLE_COLLECTION_COUNT = "2";
const SAMPLE_COLLECTIBLES = [
  { id: "penguin-1", image: PenguinOne },
  { id: "penguin-2", image: PenguinTwo },
];

const TokensSample = () => (
  <div className="HomeTabErrorPanel__tokens">
    {SAMPLE_TOKENS.map((token) => (
      <div className="HomeTabErrorPanel__token" key={token.code}>
        <img
          className="HomeTabErrorPanel__token-logo"
          src={token.logo}
          alt=""
        />
        <div className="HomeTabErrorPanel__token-name">
          <span className="HomeTabErrorPanel__primary">{token.name}</span>
          <span className="HomeTabErrorPanel__secondary">{token.amount}</span>
        </div>
        <div className="HomeTabErrorPanel__token-value">
          <span className="HomeTabErrorPanel__primary">{token.value}</span>
          <span
            className={
              token.isGain
                ? "HomeTabErrorPanel__delta HomeTabErrorPanel__delta--gain"
                : "HomeTabErrorPanel__secondary"
            }
          >
            {token.delta}
          </span>
        </div>
      </div>
    ))}
  </div>
);

const PositionsSample = () => (
  <div className="HomeTabErrorPanel__pool">
    <span className="HomeTabErrorPanel__pool-accent" />
    <img className="HomeTabErrorPanel__pool-icon" src={BlendIcon} alt="" />
    <div className="HomeTabErrorPanel__pool-text">
      <span className="HomeTabErrorPanel__secondary">{SAMPLE_POOL.name}</span>
      <span>
        <span className="HomeTabErrorPanel__primary">{SAMPLE_POOL.value}</span>{" "}
        <span className="HomeTabErrorPanel__delta HomeTabErrorPanel__delta--gain">
          {SAMPLE_POOL.delta}
        </span>
      </span>
      <span className="HomeTabErrorPanel__secondary">{SAMPLE_POOL.apy}</span>
    </div>
  </div>
);

const CollectiblesSample = () => (
  <div className="HomeTabErrorPanel__collection">
    <div className="HomeTabErrorPanel__collection-header">
      <span className="HomeTabErrorPanel__secondary">
        {SAMPLE_COLLECTION_NAME}
      </span>
      <span className="HomeTabErrorPanel__collection-end">
        <span className="HomeTabErrorPanel__count">
          {SAMPLE_COLLECTION_COUNT}
        </span>
        <Icon.ChevronDown />
      </span>
    </div>
    <div className="HomeTabErrorPanel__collectibles">
      {SAMPLE_COLLECTIBLES.map(({ id, image }) => (
        <img
          className="HomeTabErrorPanel__collectible"
          key={id}
          src={image}
          alt=""
        />
      ))}
    </div>
  </div>
);

const getCopy = (tab: TabsList, t: TFunction) => {
  switch (tab) {
    case TabsList.POSITIONS:
      return {
        title: t("Unable to load positions"),
        body: t("Your positions will update automatically once available."),
        sample: <PositionsSample />,
        entry: t("Deposit"),
        route: ROUTES.earn,
      };
    case TabsList.COLLECTIBLES:
      return {
        title: t("Unable to load collectibles"),
        body: t("Your collectibles will update automatically once available."),
        sample: <CollectiblesSample />,
        entry: t("Add collectible"),
        route: ROUTES.addCollectibles,
      };
    default:
      return {
        title: t("Unable to load tokens"),
        body: t("Your tokens will update automatically once available."),
        sample: <TokensSample />,
        entry: t("Add token"),
        route: ROUTES.searchAsset,
      };
  }
};

interface HomeTabErrorPanelProps {
  tab: TabsList;
  /**
   * Whether the tab's entry button shows. Positions passes whether deposits
   * are on, so "+ Deposit" appears only when it could be used.
   */
  isEntryVisible?: boolean;
}

/**
 * What a Home tab shows when it never loaded for this account and network:
 * one warning over a blurred sample of the tab, and the tab's add button
 * disabled, since adding against a list that isn't known can't be checked.
 * The polls load the tab on their own, which clears the panel.
 */
export const HomeTabErrorPanel = ({
  tab,
  isEntryVisible = true,
}: HomeTabErrorPanelProps) => {
  const { t } = useTranslation();

  const copy = getCopy(tab, t);

  return (
    <div className="HomeTabErrorPanel" data-testid={`home-tab-error-${tab}`}>
      <AlertCard
        variant={AlertCardVariant.Warning}
        icon={<Icon.AlertCircle />}
        title={copy.title}
      >
        {copy.body}
      </AlertCard>
      <div className="HomeTabErrorPanel__sample" aria-hidden="true" inert>
        {copy.sample}
      </div>
      {isEntryVisible && (
        <InlineAddButton isDisabled label={copy.entry} route={copy.route} />
      )}
    </div>
  );
};
