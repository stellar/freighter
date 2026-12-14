import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSelector } from "react-redux";
import { Button, Link } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { BASE_RESERVE } from "@shared/constants/stellar";

import {
  BannerAction,
  BannerRequirement,
  PromoBanner,
} from "@shared/helpers/promoBanner/types";
import { ChangeTrustInternal } from "popup/components/manageAssets/ManageAssetRows/ChangeTrustInternal";
import { SheetHeader } from "popup/components/SheetHeader";
import { SlideupModal } from "popup/components/SlideupModal";
import { TRUSTLINES_HELP_URL } from "popup/constants/externalLinks";
import { publicKeySelector } from "popup/ducks/accountServices";
import { balancesSelector } from "popup/ducks/cache";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import { unmetBannerRequirement } from "popup/helpers/promoBanner/runBannerAction";
import { useBannerText } from "popup/helpers/promoBanner/useBannerText";

import "./styles.scss";

interface RequirementRequest {
  banner: PromoBanner;
  requirement: BannerRequirement;
  // Runs the action once the requirement is met.
  run: () => void;
}

enum Step {
  Prompt = "prompt",
  Trustline = "trustline",
}

interface BannerRequirementSheetProps {
  request: RequirementRequest;
  step: Step;
  onContinue: () => void;
  onClose: () => void;
  onMet: () => void;
  onSubmitStepChange: (isOnSubmitStep: boolean) => void;
}

// The sheet's two steps, in one modal: the payload's prompt, then the
// wallet's own trustline review. The prompt ends with a line the wallet
// writes itself: the reserve a trustline holds and a link to what a
// trustline is. Those are facts about the wallet's step and the same for
// every banner, so a payload neither states them nor supplies the link. The second is the component every other
// Add token flow uses, so the fee, the asset scan and the signing step are
// the wallet's and not the banner's.
const BannerRequirementSheet = ({
  request,
  step,
  onContinue,
  onClose,
  onMet,
  onSubmitStepChange,
}: BannerRequirementSheetProps) => {
  const text = useBannerText(request.banner);
  const { t } = useTranslation();
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const publicKey = useSelector(publicKeySelector);
  const { prompt, asset: trustline } = request.requirement;

  if (step === Step.Trustline) {
    const separator = trustline.indexOf(":");
    return (
      <ChangeTrustInternal
        asset={{
          code: trustline.slice(0, separator),
          issuer: trustline.slice(separator + 1),
          image: null,
          domain: null,
        }}
        addTrustline
        networkDetails={networkDetails}
        publicKey={publicKey}
        onCancel={onClose}
        // The Done button, shown only after the trustline went through. It
        // loads the balances again before it calls this, so the action
        // runs on an account that already shows the new trustline.
        onSuccess={onMet}
        onSubmitStepChange={onSubmitStepChange}
        onClose={onClose}
      />
    );
  }

  return (
    <div
      className="BannerRequirementSheet"
      data-testid="promo-banner-requirement-prompt"
    >
      <SheetHeader title={text(prompt.title)} onClose={onClose} />
      <div className="BannerRequirementSheet__body">
        {text(prompt.body)}{" "}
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
      </div>
      <div className="BannerRequirementSheet__action">
        <Button
          size="lg"
          variant="secondary"
          isFullWidth
          isRounded
          onClick={onContinue}
          data-testid="promo-banner-requirement-confirm"
        >
          {text(prompt.button)}
        </Button>
      </div>
    </div>
  );
};

// Holds back a banner action until the account has what the action
// requires. So far that is a trustline.
//
// `runWhenMet` runs an action at once when nothing is missing. Otherwise it
// opens a sheet with the payload's prompt, which leads to the wallet's
// trustline review, and the action runs after the trustline is confirmed.
// Leaving the sheet at either step runs nothing.
//
// Once the user confirms the review, the transaction may be on its way.
// From then on only the review's own buttons close the sheet: a click on
// the backdrop or Esc would leave a trustline the wallet has not read back
// yet, and the next press would ask for it again.
//
// An account that is not funded cannot add a trustline, so its press is
// dropped. A page draws such a button disabled.
//
// `sheet` must be rendered by the component that calls `runWhenMet`.
// `isSheetOpen` lets that component keep Esc for the sheet.
export const useBannerRequirementGate = () => {
  const [request, setRequest] = useState<RequirementRequest | null>(null);
  const [step, setStep] = useState(Step.Prompt);
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const publicKey = useSelector(publicKeySelector);
  const accountBalances =
    useSelector(balancesSelector)[networkDetails.network]?.[publicKey];
  const balances = accountBalances?.balances;
  const isUnfunded = accountBalances?.isFunded === false;
  // True while the trustline review is on its submit step.
  const isSubmitting = useRef(false);

  const runWhenMet = (
    action: BannerAction,
    banner: PromoBanner,
    run: () => void,
  ) => {
    const requirement = unmetBannerRequirement(
      action,
      balances ? Object.keys(balances) : undefined,
    );
    if (!requirement) {
      run();
      return;
    }
    if (isUnfunded) {
      return;
    }
    isSubmitting.current = false;
    setStep(Step.Prompt);
    setRequest({ banner, requirement, run });
  };

  const close = () => {
    isSubmitting.current = false;
    setRequest(null);
  };
  // The backdrop and Esc.
  const dismiss = () => {
    if (!isSubmitting.current) {
      close();
    }
  };

  const sheet = createPortal(
    <SlideupModal
      isModalOpen={request !== null}
      setIsModalOpen={dismiss}
      ariaLabel={request?.requirement.prompt.title}
    >
      <>
        {request ? (
          <BannerRequirementSheet
            request={request}
            step={step}
            onContinue={() => setStep(Step.Trustline)}
            onClose={close}
            onMet={() => {
              close();
              request.run();
            }}
            onSubmitStepChange={(isOnSubmitStep) => {
              isSubmitting.current = isOnSubmitStep;
            }}
          />
        ) : null}
      </>
    </SlideupModal>,
    // Into the app's View, as the Add token list does, so the trustline
    // review gets the cascade its layout relies on.
    document.getElementById("layout-view") ?? document.body,
  );

  return { runWhenMet, sheet, isSheetOpen: request !== null };
};
