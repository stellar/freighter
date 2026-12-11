import React from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";

import { ChangeTrustInternal } from "popup/components/manageAssets/ManageAssetRows/ChangeTrustInternal";
import { SlideupModal } from "popup/components/SlideupModal";
import { publicKeySelector } from "popup/ducks/accountServices";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";

interface AddTrustlineSheetProps {
  isOpen: boolean;
  /** A classic token. No home domain: the callers' tokens carry none. */
  asset: { code: string; issuer: string; image: string | null };
  /** Cancel, the backdrop, and Done (or close) after the result. */
  onClose: () => void;
  /** Once, when the changeTrust transaction succeeds. */
  onAdded: () => void;
}

/**
 * Adds a classic token's trustline from a sheet, through Manage Assets' own
 * review: the Blockaid token scan and its gating, the fee, timeout and memo
 * settings, signing (hardware wallets included) and the result screens. Only
 * its summary is laid out as the add-token sheet's. The trustline is its own
 * transaction, signed for the account and network in view.
 */
export const AddTrustlineSheet = ({
  isOpen,
  asset,
  onClose,
  onAdded,
}: AddTrustlineSheetProps) => {
  const { t } = useTranslation();
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const publicKey = useSelector(publicKeySelector);

  return (
    <SlideupModal
      isModalOpen={isOpen}
      setIsModalOpen={() => onClose()}
      ariaLabel={t("Add token")}
    >
      {/* Gated on the open flag rather than always mounted: the review
          reports a rejection when it unmounts undecided, and SlideupModal
          keeps its children mounted while closed. Gated, it unmounts once,
          when the slide-out ends. As AssetDetail's remove flow. */}
      <>
        {isOpen && (
          <ChangeTrustInternal
            asset={{ ...asset, domain: null }}
            addTrustline
            networkDetails={networkDetails}
            publicKey={publicKey}
            onCancel={onClose}
            onSuccess={onClose}
            onClose={onClose}
            onTransactionSuccess={onAdded}
            hideCloseTabHint
            summaryLayout="addTrustline"
          />
        )}
      </>
    </SlideupModal>
  );
};
