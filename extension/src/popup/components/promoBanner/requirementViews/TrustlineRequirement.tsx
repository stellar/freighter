import React from "react";
import { useSelector } from "react-redux";
import { Link } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { BASE_RESERVE } from "@shared/constants/stellar";
import { ChangeTrustInternal } from "popup/components/manageAssets/ManageAssetRows/ChangeTrustInternal";
import { TRUSTLINES_HELP_URL } from "popup/constants/externalLinks";
import { publicKeySelector } from "popup/ducks/accountServices";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import { RequirementOfType } from "popup/helpers/promoBanner/requirements/types";

import { RequirementStepProps, RequirementViews } from "./types";

type TrustlineRequirement = RequirementOfType<"trustline">;

// The reserve a trustline holds and a link to what a trustline is. They
// are the same for every banner.
const TrustlinePromptNote = () => {
  const { t } = useTranslation();
  return (
    <>
      <span data-testid="promo-banner-requirement-reserve">
        {t("This requires a {{amount}} XLM reserve.", {
          amount: BASE_RESERVE,
        })}
      </span>{" "}
      <Link
        variant="primary"
        href={TRUSTLINES_HELP_URL}
        rel="noreferrer"
        target="_blank"
        data-testid="promo-banner-requirement-help"
      >
        {t("What is a trustline?")}
      </Link>
    </>
  );
};

// The wallet's trustline review, the component every other Add token flow
// uses. The fee, the asset scan and the signing step are the wallet's and
// not the banner's.
const TrustlineResolveStep = ({
  requirement,
  onResolved,
  onCancel,
  onLockChange,
}: RequirementStepProps<TrustlineRequirement>) => {
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const publicKey = useSelector(publicKeySelector);
  const { asset } = requirement;
  const separator = asset.indexOf(":");

  return (
    <ChangeTrustInternal
      asset={{
        code: asset.slice(0, separator),
        issuer: asset.slice(separator + 1),
        image: null,
        domain: null,
      }}
      addTrustline
      networkDetails={networkDetails}
      publicKey={publicKey}
      onCancel={onCancel}
      // The Done button, shown only after the trustline went through. It
      // loads the balances again before it calls this, so the action runs
      // on an account that already shows the new trustline.
      onSuccess={onResolved}
      // From its submit step on, a transaction may be on its way.
      onSubmitStepChange={onLockChange}
      onClose={onCancel}
    />
  );
};

export const trustlineViews: RequirementViews<TrustlineRequirement> = {
  PromptNote: TrustlinePromptNote,
  ResolveStep: TrustlineResolveStep,
};
