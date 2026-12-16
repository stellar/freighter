import React from "react";
import { useTranslation } from "react-i18next";

import "./styles.scss";

interface SignTitleRowProps {
  favicon: string;
  title: string;
  domain: string;
}

/**
 * The title of a sign request with its site, for the sheet's pinned header:
 * it stays put while the state changes scroll under it.
 */
export const SignTitleRow = ({ favicon, title, domain }: SignTitleRowProps) => {
  const { t } = useTranslation();

  return (
    <div className="SignTitleRow" data-testid="sign-title-row">
      <img
        className="PunycodedDomain__favicon"
        src={favicon}
        alt={t("Site favicon")}
      />
      <div className="SignTitleRow__Detail">
        <span className="SignTitleRow__Title">{title}</span>
        <span className="SignTitleRow__Domain">{domain}</span>
      </div>
    </div>
  );
};
