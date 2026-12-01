import React from "react";
import { useTranslation } from "react-i18next";

import { BlockAidScanAssetResult } from "@shared/api/types";
import { SlideupModal } from "popup/components/SlideupModal";
import { BlockAidAssetScanExpanded } from "popup/components/WarningMessages";

import { SwapToAction, SwapToFooter } from "./SwapToFooter";

interface TokenScanSheetProps {
  isOpen: boolean;
  onClose: () => void;
  scanResult: BlockAidScanAssetResult | null | undefined;
  /** From a swap picker, the sheet ends in the footer's pick. */
  swapTo?: SwapToAction;
  isMalicious?: boolean;
  isSuspicious?: boolean;
}

/**
 * Why Blockaid flagged the token, opened from the details banner or from a
 * flagged "Swap to … anyway". Its Cancel only closes the sheet, as on mobile.
 */
export const TokenScanSheet = ({
  isOpen,
  onClose,
  scanResult,
  swapTo,
  isMalicious,
  isSuspicious,
}: TokenScanSheetProps) => {
  const { t } = useTranslation();
  return (
    <SlideupModal
      isModalOpen={isOpen}
      setIsModalOpen={onClose}
      ariaLabel={t("Security")}
    >
      {isOpen ? (
        <div data-testid="AssetDetail__scan-sheet">
          <BlockAidAssetScanExpanded
            scanResult={scanResult}
            onClose={onClose}
            // The banner's verdict; the scan supplies the reasons.
            severity={
              isMalicious
                ? "malicious"
                : isSuspicious
                  ? "suspicious"
                  : undefined
            }
          />
          {swapTo ? (
            <SwapToFooter
              {...swapTo}
              onCancel={onClose}
              isMalicious={isMalicious}
              isSuspicious={isSuspicious}
            />
          ) : null}
        </div>
      ) : (
        <></>
      )}
    </SlideupModal>
  );
};
