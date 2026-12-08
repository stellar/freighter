import React, { useMemo, useState } from "react";
import { BlockAidScanAssetResult } from "@shared/api/types";
import { createPortal } from "react-dom";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";

import { getCanonicalFromAsset, isMainnet } from "helpers/stellar";
import { isContractId, isAssetSac } from "popup/helpers/soroban";
import { findAssetBalance, getIsRemovable } from "popup/helpers/balance";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import { Icon } from "@stellar/design-system";
import {
  VerifiedTokenInfoSheet,
  UnverifiedTokenInfoSheet,
} from "popup/components/TokenVerificationSheets";
import { AccountBalances } from "helpers/hooks/useGetBalances";
import { SlideupModal } from "popup/components/SlideupModal";
import { publicKeySelector } from "popup/ducks/accountServices";
import { AssetListRow } from "popup/components/AssetListRow";
import { tokenPriceHistoryEnabledSelector } from "popup/ducks/remoteConfig";
import { AssetDetailSheet } from "popup/components/account/AssetDetail/AssetDetailSheet";
import type { NonHeldAssetDescriptor } from "popup/components/account/AssetDetail/NonHeldAssetDetail";
import { TokenChartSource } from "popup/components/account/TokenPriceChart/constants";
import { ChangeTrustInternal } from "./ChangeTrustInternal";
import { ManageAssetRowButton } from "../ManageAssetRowButton";
import { ToggleTokenInternal } from "./ToggleTokenInternal";
import { NetworkDetails } from "@shared/constants/stellar";
import { getNativeContractDetails } from "popup/helpers/searchAsset";

import "./styles.scss";

export type ManageAssetCurrency = {
  code?: string;
  issuer?: string;
  domain: string | null;
  contract?: string;
  icon?: string;
  isSuspicious?: boolean;
  isMalicious?: boolean;
  isUnableToScan?: boolean;
  /** The scan behind the flags, for the details sheet's reasons. */
  blockaidData?: BlockAidScanAssetResult;
  decimals?: number;
  balance?: string;
  name?: string;
  image?: string | null;
  /** USD spot price, populated when available from asset search. */
  price?: number;
};

export interface NewAssetFlags {
  isInvalidDomain: boolean;
  isRevocable: boolean;
}

interface ManageAssetRowsProps {
  children?: React.ReactNode;
  header?: React.ReactNode;
  verifiedAssetRows: ManageAssetCurrency[];
  unverifiedAssetRows: ManageAssetCurrency[];
  isVerifiedToken?: boolean;
  isVerificationInfoShowing?: boolean;
  verifiedLists?: string[];
  balances: AccountBalances;
  shouldSplitAssetsByVerificationStatus?: boolean;
  /** Whether the account hid this held asset; its row then offers Unhide */
  isAssetHidden?: (canonicalAsset: string) => boolean;
  onUnhideAsset?: (asset: { code: string; canonicalAsset: string }) => void;
  /** Canonical of the asset whose unhide is in flight, if any */
  unhidingAsset?: string;
  /** A token was hidden or removed from the detail sheet; refresh the rows. */
  onBalancesChanged?: () => void;
}

export const ManageAssetRows = ({
  children,
  header,
  verifiedAssetRows,
  unverifiedAssetRows,
  balances,
  shouldSplitAssetsByVerificationStatus = true,
  isAssetHidden,
  onUnhideAsset,
  unhidingAsset,
  onBalancesChanged,
}: ManageAssetRowsProps) => {
  const { t } = useTranslation();
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const publicKey = useSelector(publicKeySelector);
  const isDetailsOffered =
    useSelector(tokenPriceHistoryEnabledSelector) && isMainnet(networkDetails);
  const [detailsAsset, setDetailsAsset] =
    useState<NonHeldAssetDescriptor | null>(null);

  const [selectedAsset, setSelectedAsset] = useState<
    | {
        code: string;
        issuer: string;
        domain: string | null;
        image: string | null;
        isTrustlineActive: boolean;
        contract?: string;
        name?: string;
      }
    | undefined
  >(undefined);

  const shouldChangeTrust = useMemo(() => {
    if (selectedAsset && selectedAsset.contract) {
      return isAssetSac({
        asset: {
          code: selectedAsset.code,
          issuer: selectedAsset.issuer,
          contract: selectedAsset.contract,
        },
        networkDetails,
      });
    }
    return true;
  }, [selectedAsset, networkDetails]);

  return (
    <>
      <div className="ManageAssetRows__scrollbar">
        {header}
        <div className="ManageAssetRows__content">
          <AssetRows
            accountBalances={balances}
            verifiedAssetRows={verifiedAssetRows}
            unverifiedAssetRows={unverifiedAssetRows}
            networkDetails={networkDetails}
            shouldSplitAssetsByVerificationStatus={
              shouldSplitAssetsByVerificationStatus
            }
            renderAssetRow={({
              code,
              contract,
              domain,
              image,
              issuer,
              isSuspicious,
              isMalicious,
              isRemovable,
              isSac,
              isTrustlineActive,
              name,
              price,
              isUnableToScan,
              blockaidData,
            }) => {
              const canonicalAsset = getCanonicalFromAsset(code, issuer);
              // A held asset the user hid offers Unhide instead of the menu.
              const isHidden =
                !!isTrustlineActive && !!isAssetHidden?.(canonicalAsset);

              return (
                <AssetListRow
                  code={code}
                  issuer={issuer}
                  iconUrl={image}
                  domain={domain}
                  isSuspicious={isSuspicious}
                  isMalicious={isMalicious}
                  // Native (non-SAC) contract tokens display their name; classic
                  // assets and SAC-wrapped tokens display their code.
                  displayCode={name && contract && !isSac ? name : code}
                  onClick={
                    isDetailsOffered && (issuer || contract)
                      ? () =>
                          setDetailsAsset({
                            canonical: getCanonicalFromAsset(code, issuer),
                            code,
                            issuer,
                            contractId:
                              contract && !isSac ? contract : undefined,
                            name: contract && !isSac ? name : undefined,
                            iconUrl: image,
                            domain,
                            isSuspicious,
                            isMalicious,
                            spotPrice: price,
                            isUnableToScan,
                            blockaidData,
                          })
                      : undefined
                  }
                  bodyTestId={`ManageAssetRow-${code}-body`}
                  codeTestId="ManageAssetCode"
                  domainTestId="ManageAssetDomain"
                  rightElement={
                    <ManageAssetRowButton
                      code={code}
                      issuer={issuer}
                      isTrustlineActive={!!isTrustlineActive}
                      isRemovable={isRemovable}
                      isLoading={false}
                      isHidden={isHidden}
                      isUnhiding={unhidingAsset === canonicalAsset}
                      onUnhide={
                        onUnhideAsset
                          ? () => onUnhideAsset({ code, canonicalAsset })
                          : undefined
                      }
                      onClick={async () => {
                        setSelectedAsset({
                          code,
                          issuer,
                          domain,
                          name,
                          image,
                          isTrustlineActive,
                          contract,
                        });
                      }}
                    />
                  }
                />
              );
            }}
          />
        </div>
        {children}
        <AssetDetailSheet
          asset={detailsAsset}
          accountBalances={balances}
          source={TokenChartSource.AddToken}
          onClose={() => setDetailsAsset(null)}
          onBalancesChanged={onBalancesChanged}
          isAssetHidden={isAssetHidden}
        />
        {createPortal(
          <SlideupModal
            setIsModalOpen={() => setSelectedAsset(undefined)}
            isModalOpen={selectedAsset !== undefined}
            ariaLabel={t("Manage token")}
          >
            <>
              {selectedAsset && shouldChangeTrust && (
                <ChangeTrustInternal
                  asset={selectedAsset}
                  addTrustline={!selectedAsset.isTrustlineActive}
                  networkDetails={networkDetails}
                  publicKey={publicKey}
                  onCancel={() => setSelectedAsset(undefined)}
                />
              )}
              {selectedAsset && !shouldChangeTrust && (
                <ToggleTokenInternal
                  asset={selectedAsset || ""}
                  networkDetails={networkDetails}
                  publicKey={publicKey}
                  onCancel={() => setSelectedAsset(undefined)}
                />
              )}
            </>
          </SlideupModal>,
          // Portaled into the app's View rather than the body so the sheet
          // inherits the .View-scoped cascade that ChangeTrustInternal's
          // View.Content relies on for its padding and scroll region.
          // Geometry does not depend on this: .View is position:relative with
          // z-index:auto, so it is neither a containing block for the sheet's
          // position:fixed nor a stacking context. That invariant is load
          // bearing -- if #layout-view ever gains transform, filter or
          // contain:paint, the sheet starts positioning against it instead.
          document.getElementById("layout-view") ?? document.body,
        )}
      </div>
    </>
  );
};

export interface AssetRowData {
  code?: string;
  domain: string | null;
  image?: string | null;
  issuer?: string;
  isSuspicious?: boolean;
  name?: string;
  contractId?: string;
}

const AssetRows = ({
  accountBalances,
  renderAssetRow,
  shouldSplitAssetsByVerificationStatus,
  unverifiedAssetRows,
  verifiedAssetRows,
  networkDetails,
}: {
  accountBalances: AccountBalances;
  shouldSplitAssetsByVerificationStatus?: boolean;
  unverifiedAssetRows: ManageAssetCurrency[];
  verifiedAssetRows: ManageAssetCurrency[];
  networkDetails: NetworkDetails;
  renderAssetRow: ({
    code,
    domain,
    image,
    issuer,
    name,
    contract,
    isContract,
    isTrustlineActive,
    isSuspicious,
    isMalicious,
    isRemovable,
    isSac,
    price,
    isUnableToScan,
  }: {
    code: string;
    domain: string | null;
    image: string | null;
    issuer: string;
    name: string;
    contract: string;
    isContract: boolean;
    isTrustlineActive: boolean;
    isSuspicious?: boolean;
    isMalicious?: boolean;
    isRemovable: boolean;
    isSac: boolean;
    price?: number;
    isUnableToScan?: boolean;
    blockaidData?: BlockAidScanAssetResult;
  }) => React.ReactNode;
}) => {
  const { t } = useTranslation();
  const [verifiedSheetOpen, setVerifiedSheetOpen] = useState(false);
  const [unverifiedSheetOpen, setUnverifiedSheetOpen] = useState(false);
  if (shouldSplitAssetsByVerificationStatus) {
    return (
      <>
        {verifiedAssetRows.length > 0 && (
          <button
            type="button"
            className="ManageAssetRows__list-header"
            data-testid="asset-on-list"
            aria-label={t("About verified tokens")}
            onClick={() => setVerifiedSheetOpen(true)}
          >
            <span>{t("Verified")}</span>
            <Icon.InfoCircle />
          </button>
        )}
        {verifiedAssetRows.map(
          ({
            code = "",
            domain,
            image = "",
            issuer = "",
            name = "",
            contract = "",
            isSuspicious,
            isMalicious,
            price,
            isUnableToScan,
            blockaidData,
          }) => {
            if (!accountBalances.balances) {
              return null;
            }
            const nativeContract = getNativeContractDetails(networkDetails);
            const isContract = isContractId(contract);
            const canonicalAsset = getCanonicalFromAsset(code, issuer);
            const isTrustlineActive = findAssetBalance(
              accountBalances.balances,
              { code, issuer },
            );
            const isSac = isAssetSac({
              asset: {
                code,
                issuer,
                contract,
              },
              networkDetails,
            });
            return (
              <div
                className="ManageAssetRows__row"
                key={canonicalAsset}
                data-testid="ManageAssetRow"
              >
                {renderAssetRow({
                  code,
                  contract,
                  domain,
                  image,
                  isContract,
                  issuer,
                  isSuspicious,
                  isMalicious,
                  isRemovable: getIsRemovable({
                    contract,
                    isSac,
                    localOnlyTokenIds: accountBalances.localOnlyTokenIds,
                  }),
                  isSac,
                  isTrustlineActive:
                    isTrustlineActive !== undefined ||
                    contract === nativeContract.contract,
                  name,
                  price,
                  isUnableToScan,
                  blockaidData,
                })}
              </div>
            );
          },
        )}
        {unverifiedAssetRows.length > 0 && (
          <button
            type="button"
            className="ManageAssetRows__list-header"
            data-testid="not-asset-on-list"
            aria-label={t("About unverified tokens")}
            onClick={() => setUnverifiedSheetOpen(true)}
          >
            <span>{t("Unverified")}</span>
            <Icon.InfoCircle />
          </button>
        )}
        {unverifiedAssetRows.map(
          ({
            code = "",
            domain,
            image = "",
            issuer = "",
            name = "",
            contract = "",
            isSuspicious,
            isMalicious,
            price,
            isUnableToScan,
            blockaidData,
          }) => {
            if (!accountBalances.balances) {
              return null;
            }
            const nativeContract = getNativeContractDetails(networkDetails);
            const isContract = isContractId(contract);
            const canonicalAsset = getCanonicalFromAsset(code, issuer);
            const isTrustlineActive = findAssetBalance(
              accountBalances.balances,
              { code, issuer },
            );
            const isSac = isAssetSac({
              asset: {
                code,
                issuer,
                contract,
              },
              networkDetails,
            });

            return (
              <div
                className="ManageAssetRows__row"
                key={canonicalAsset}
                data-testid="ManageAssetRow"
              >
                {renderAssetRow({
                  code,
                  contract,
                  domain,
                  image,
                  isContract,
                  issuer,
                  isSuspicious,
                  isMalicious,
                  isRemovable: getIsRemovable({
                    contract,
                    isSac,
                    localOnlyTokenIds: accountBalances.localOnlyTokenIds,
                  }),
                  isSac,
                  isTrustlineActive:
                    isTrustlineActive !== undefined ||
                    contract === nativeContract.contract,
                  name,
                  price,
                  isUnableToScan,
                  blockaidData,
                })}
              </div>
            );
          },
        )}
        <VerifiedTokenInfoSheet
          isOpen={verifiedSheetOpen}
          onClose={() => setVerifiedSheetOpen(false)}
        />
        <UnverifiedTokenInfoSheet
          isOpen={unverifiedSheetOpen}
          onClose={() => setUnverifiedSheetOpen(false)}
        />
      </>
    );
  }
  const combinedAssets = [...verifiedAssetRows, ...unverifiedAssetRows];
  return (
    <>
      {combinedAssets.map(
        ({
          code = "",
          domain,
          image = "",
          issuer = "",
          name = "",
          contract = "",
          isSuspicious,
          isMalicious,
          price,
          isUnableToScan,
          blockaidData,
        }) => {
          if (!accountBalances.balances) {
            return null;
          }
          const nativeContract = getNativeContractDetails(networkDetails);
          const isContract = isContractId(contract);
          const canonicalAsset = getCanonicalFromAsset(code, issuer);
          const isTrustlineActive = findAssetBalance(accountBalances.balances, {
            code,
            issuer,
          });
          const isSac = isAssetSac({
            asset: {
              code,
              issuer,
              contract,
            },
            networkDetails,
          });
          return (
            <div
              className="ManageAssetRows__row"
              key={canonicalAsset}
              data-testid="ManageAssetRow"
            >
              {renderAssetRow({
                code,
                contract,
                domain,
                image,
                isContract,
                issuer,
                isSuspicious,
                isMalicious,
                isRemovable: getIsRemovable({
                  contract,
                  isSac,
                  localOnlyTokenIds: accountBalances.localOnlyTokenIds,
                }),
                isSac,
                isTrustlineActive:
                  isTrustlineActive !== undefined ||
                  contract === nativeContract.contract,
                name,
                price,
                isUnableToScan,
                blockaidData,
              })}
            </div>
          );
        },
      )}
    </>
  );
};
