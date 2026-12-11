import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { InfoSheetContent } from "popup/components/InfoBottomSheet";
import { TrustlineInfoSheet } from "popup/components/InternalTransaction/ReviewTransaction/components/TrustlineInfoSheet";
import { SheetLayout } from "popup/components/SheetLayout";
import { SlideupModal } from "popup/components/SlideupModal";

import "./styles.scss";

interface AddTokenPromptProps {
  isOpen: boolean;
  /** The token to add: its code names the button and the trustline. */
  code: string;
  /** The caller's own words for why the token has to be added first. */
  title: string;
  body: string;
  /** "Add {code}" pressed. The caller closes the prompt and starts the add. */
  onAdd: () => void;
  /** The X, the backdrop or Escape. */
  onClose: () => void;
}

/**
 * Asks to add a token the account doesn't hold before an action that needs
 * it, such as withdrawing a token whose trustline was removed. The caller
 * words why; the prompt adds "What is a trustline?", which swaps the prompt
 * for the trustline explanation in place, as the swap review shows it, and
 * "Add {code}", which the caller answers with its add-token flow.
 */
export const AddTokenPrompt = ({
  isOpen,
  code,
  title,
  body,
  onAdd,
  onClose,
}: AddTokenPromptProps) => {
  const { t } = useTranslation();
  const [isOnTrustlineSheet, setIsOnTrustlineSheet] = useState(false);

  // Every opening starts on the prompt. The sheet keeps painting what it
  // showed while it slides out, so resetting here doesn't flash.
  useEffect(() => {
    if (!isOpen) {
      setIsOnTrustlineSheet(false);
    }
  }, [isOpen]);

  return (
    <SlideupModal
      isModalOpen={isOpen}
      setIsModalOpen={() => onClose()}
      ariaLabel={title}
    >
      {isOnTrustlineSheet ? (
        // In flow, not a nested SlideupModal (see SlideupModal).
        <SheetLayout>
          <TrustlineInfoSheet
            tokenCode={code}
            onClose={() => setIsOnTrustlineSheet(false)}
          />
        </SheetLayout>
      ) : (
        <InfoSheetContent
          title={title}
          actionLabel={t("Add {{code}}", { code })}
          actionSize="md"
          onAction={onAdd}
          onClose={onClose}
          data-testid="add-token-prompt"
          closeTestId="add-token-prompt-close"
          actionTestId="add-token-prompt-add"
        >
          {body}{" "}
          <button
            type="button"
            className="AddTokenPrompt__link"
            onClick={() => setIsOnTrustlineSheet(true)}
            data-testid="add-token-prompt-trustline-link"
          >
            {t("What is a trustline?")}
          </button>
        </InfoSheetContent>
      )}
    </SlideupModal>
  );
};
