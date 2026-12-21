import React from "react";
import { Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { InfoBottomSheet } from "popup/components/InfoBottomSheet";
import { ADD_TOKEN_HELP_URL } from "popup/constants/externalLinks";
import { openTab } from "popup/helpers/navigate";

import "./styles.scss";

interface AddTokenPromptProps {
  isOpen: boolean;
  /** The token to add: its code names the button. */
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
 * words why; the prompt adds "Learn more", which opens the help center's
 * article on adding a token in a new tab, and "Add {code}", which the caller
 * answers with its add-token flow.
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

  return (
    <InfoBottomSheet
      isOpen={isOpen}
      title={title}
      actionLabel={t("Add {{code}}", { code })}
      actionSize="md"
      onAction={onAdd}
      onClose={onClose}
      data-testid="add-token-prompt"
      closeTestId="add-token-prompt-close"
      actionTestId="add-token-prompt-add"
    >
      <div className="AddTokenPrompt">
        <div>{body}</div>
        <button
          type="button"
          className="AddTokenPrompt__link"
          onClick={() => openTab(ADD_TOKEN_HELP_URL)}
          data-testid="add-token-prompt-learn-more"
        >
          {t("Learn more")}
          <Icon.LinkExternal01 />
        </button>
      </div>
    </InfoBottomSheet>
  );
};
