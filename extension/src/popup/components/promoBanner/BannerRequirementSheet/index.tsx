import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSelector } from "react-redux";
import { Button } from "@stellar/design-system";

import {
  BannerAction,
  BannerRequirement,
  PromoBanner,
} from "@shared/helpers/promoBanner/types";
import { getRequirementViews } from "popup/components/promoBanner/requirementViews";
import { SheetHeader } from "popup/components/SheetHeader";
import { SlideupModal } from "popup/components/SlideupModal";
import { publicKeySelector } from "popup/ducks/accountServices";
import { balancesSelector } from "popup/ducks/cache";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import {
  canResolveRequirement,
  RequirementAccount,
} from "popup/helpers/promoBanner/requirements";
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
  Resolve = "resolve",
}

interface BannerRequirementSheetProps {
  request: RequirementRequest;
  step: Step;
  onContinue: () => void;
  onClose: () => void;
  onMet: () => void;
  onLockChange: (isLocked: boolean) => void;
}

// The sheet's two steps, in one modal: the payload's prompt, then the
// wallet's own step for this kind of requirement. Both parts that depend
// on the kind come from its views: the note the wallet adds under the
// prompt, and the step itself.
const BannerRequirementSheet = ({
  request,
  step,
  onContinue,
  onClose,
  onMet,
  onLockChange,
}: BannerRequirementSheetProps) => {
  const text = useBannerText(request.banner);
  const { requirement } = request;
  const { prompt } = requirement;
  const { PromptNote, ResolveStep } = getRequirementViews(requirement);

  if (step === Step.Resolve) {
    return (
      <ResolveStep
        requirement={requirement}
        onResolved={onMet}
        onCancel={onClose}
        onLockChange={onLockChange}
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
        {text(prompt.body)}
        {PromptNote ? (
          <>
            {" "}
            <PromptNote requirement={requirement} />
          </>
        ) : null}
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
// requires. This is the same for every kind of requirement. What differs
// by kind is in two places: its rules (helpers/promoBanner/requirements)
// say when it is met and whether this account can put it right, and its
// views (components/promoBanner/requirementViews) draw the wallet's step.
// A new kind adds one of each and changes nothing here.
//
// `runWhenMet` runs an action at once when nothing is missing. Otherwise it
// opens a sheet with the payload's prompt, which leads to the wallet's own
// step, and the action runs after that step succeeds. Leaving the sheet at
// either step runs nothing.
//
// A step can lock the sheet while work is under way, such as a transaction
// being submitted. From then on only the step's own buttons close it: a
// click on the backdrop or Esc would lose track of that work, and the next
// press would ask for the requirement again.
//
// When the kind's step cannot work for this account, the press is dropped.
// A page draws such a button disabled.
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
  const account: RequirementAccount = {
    heldAssets: accountBalances?.balances
      ? Object.keys(accountBalances.balances)
      : undefined,
    isFunded: accountBalances?.isFunded ?? undefined,
  };
  // True while the kind's step must not be closed from outside it.
  const isLocked = useRef(false);

  const runWhenMet = (
    action: BannerAction,
    banner: PromoBanner,
    run: () => void,
  ) => {
    const requirement = unmetBannerRequirement(action, account);
    if (!requirement) {
      run();
      return;
    }
    if (!canResolveRequirement(requirement, account)) {
      return;
    }
    isLocked.current = false;
    setStep(Step.Prompt);
    setRequest({ banner, requirement, run });
  };

  const close = () => {
    isLocked.current = false;
    setRequest(null);
  };
  // The backdrop and Esc.
  const dismiss = () => {
    if (!isLocked.current) {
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
            onContinue={() => setStep(Step.Resolve)}
            onClose={close}
            onMet={() => {
              close();
              request.run();
            }}
            onLockChange={(locked) => {
              isLocked.current = locked;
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
