import React from "react";

import { AssetIcons } from "@shared/api/types";
import { SimulatedToken } from "@shared/api/types/state-changes";
import { isNativeContract } from "@shared/helpers/assetIdentity";
import { AssetIcon } from "popup/components/account/AccountAssets";

import { getTokenDisplayCode } from "../helpers/labels";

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
}

export const StateChangeTokenIcon = ({
  token,
  networkPassphrase,
  icons,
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
    </div>
  );
};
