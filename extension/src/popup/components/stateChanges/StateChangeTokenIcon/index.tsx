import React from "react";
import { Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { AssetIcons } from "@shared/api/types";
import { SimulatedToken } from "@shared/api/types/state-changes";
import { isNativeContract } from "@shared/helpers/assetIdentity";
import { AssetIcon } from "popup/components/account/AccountAssets";

import { getTokenDisplayCode } from "../helpers/labels";
import { TokenLegitimacy } from "../types";

import "./styles.scss";

/** The props the wallet's icon component takes for a simulated token. */
export const toAssetIconProps = (
  token: SimulatedToken,
  networkPassphrase: string,
): { code: string; issuerKey?: string; isSorobanToken: boolean } => {
  if (isNativeContract(token.token_id, networkPassphrase)) {
    return { code: "XLM", isSorobanToken: false };
  }

  const code = getTokenDisplayCode(token);
  if (token.issuer) {
    return { code, issuerKey: token.issuer, isSorobanToken: false };
  }

  return { code, issuerKey: token.token_id, isSorobanToken: true };
};

interface StateChangeTokenIconProps {
  token: SimulatedToken;
  networkPassphrase: string;
  /** Icon URLs by canonical asset, as the wallet's icon component reads them. */
  icons: AssetIcons;
  /** The mark on the icon, when the token has one. */
  legitimacy?: TokenLegitimacy;
}

const LegitimacyBadge = ({ legitimacy }: { legitimacy: TokenLegitimacy }) => {
  const { t } = useTranslation();

  let label = t("Verified token");
  let glyph = <Icon.Check />;
  if (legitimacy === TokenLegitimacy.SUSPICIOUS) {
    label = t("This token was flagged as suspicious");
    glyph = <Icon.AlertTriangle />;
  }
  if (legitimacy === TokenLegitimacy.MALICIOUS) {
    label = t("This token was flagged as malicious");
    glyph = <Icon.AlertCircle />;
  }

  return (
    <span
      className={`StateChangeTokenIcon__Badge StateChangeTokenIcon__Badge--${legitimacy}`}
      role="img"
      aria-label={label}
      data-testid={`state-change-token-${legitimacy}`}
    >
      {glyph}
    </span>
  );
};

export const StateChangeTokenIcon = ({
  token,
  networkPassphrase,
  icons,
  legitimacy,
}: StateChangeTokenIconProps) => {
  const { code, issuerKey, isSorobanToken } = toAssetIconProps(
    token,
    networkPassphrase,
  );

  return (
    <div className="StateChangeTokenIcon" data-testid="state-change-token-icon">
      <AssetIcon
        assetIcons={icons}
        code={code}
        issuerKey={issuerKey}
        isSorobanToken={isSorobanToken}
        isSuspicious={false}
        isMalicious={false}
      />
      {legitimacy && <LegitimacyBadge legitimacy={legitimacy} />}
    </div>
  );
};
