import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { AssetIcon } from "popup/components/account/AccountAssets";
import { Shimmer } from "popup/components/Shimmer";
import { AssetIcons } from "@shared/api/types";
import { isNativeAssetPair } from "@shared/helpers/assetIdentity";
import { SecurityLevel } from "popup/constants/blockaid";
import { InputType } from "helpers/transaction";
import { formatAmountPreserveCursor } from "popup/helpers/formatters";
import { CLASSIC_ASSET_DECIMALS } from "popup/helpers/soroban";
import { useRunAfterUpdate } from "popup/helpers/useRunAfterUpdate";

import "./styles.scss";

const DEFAULT_INPUT_WIDTH = 25;

export interface AmountCardProps {
  label: string;
  availableBalanceText: string;
  availableBalanceFontSizePx: number;
  inputType: InputType;
  amount: string;
  amountUsd: string;
  amountFontSizeClass: "lg" | "med" | "small" | "xsmall";
  assetCode: string;
  assetIcon?: string | null;
  assetIcons: AssetIcons;
  assetIssuerKey?: string;
  securityLevel?: SecurityLevel;
  supportsUsd: boolean;
  /** Whether the token has a usable USD price. When false, the fiat amount is
   * shown as "--" (unknown) instead of "$0.00" — e.g. the read-only "You
   * receive" card for a token with no price. Defaults to true. */
  hasUsdPrice?: boolean;
  fiatLineText: string;
  isAmountTooHigh: boolean;
  /** Shows a placeholder instead of the amount and fiat line. */
  isAmountLoading?: boolean;
  /** Pre-formatted max-spendable amount shown in the insufficient-balance
   * error (e.g. "123.23"); the token code is taken from assetCode. */
  maxSpendableText?: string;
  /** Replaces the insufficient-balance sentence while isAmountTooHigh, for a
   * limit that isn't the balance: a withdrawal above the pool's liquidity. */
  invalidText?: string;
  /** Makes the available balance a button, with a warning (i) after it, that
   * explains the figure: a withdrawal's limited liquidity. Without it the
   * balance is plain text. */
  onAvailableBalanceClick?: () => void;
  /** A line under the fiat row, about the amount, e.g. a withdrawal's
   * "temporarily limited". Hidden while isAmountTooHigh shows its error. */
  notice?: React.ReactNode;
  /** False drops the fiat row and its toggle, for a token with no price.
   * Defaults to true. */
  hasFiatLine?: boolean;
  /**
   * The asset cannot be changed from this card, so the pill renders as a plain
   * label — no chevron, not focusable. Used by the Earn swap sheet, where the
   * receive token was chosen on the screen before and swapping it here would
   * buy something the pool does not accept.
   */
  isAssetLocked?: boolean;
  isReadOnly?: boolean;
  autoFocus?: boolean;
  /** Optional handle to the amount input so a parent can focus it (e.g. the
   * swap "Enter an amount" CTA focuses the sell card). */
  amountInputRef?: React.RefObject<HTMLInputElement | null>;
  /** Fired when the amount input gains/loses focus, so a parent can track it
   * (e.g. the swap CTA disables itself while the sell input is focused). */
  onInputFocus?: () => void;
  onInputBlur?: () => void;
  /** Input precision; a read-only card never uses it. */
  cryptoDecimals?: number;
  onAmountChange: (next: { amount: string; newCursor: number }) => void;
  onAmountUsdChange: (next: { amount: string; newCursor: number }) => void;
  onToggleInputType: () => void;
  onSelectAsset: () => void;
}

export const AmountCard = ({
  label,
  availableBalanceText,
  availableBalanceFontSizePx,
  inputType,
  amount,
  amountUsd,
  amountFontSizeClass,
  assetCode,
  assetIcon,
  assetIcons,
  assetIssuerKey,
  securityLevel,
  supportsUsd,
  hasUsdPrice = true,
  fiatLineText,
  isAmountTooHigh,
  isAmountLoading = false,
  maxSpendableText = "",
  invalidText,
  onAvailableBalanceClick,
  notice,
  hasFiatLine = true,
  isAssetLocked = false,
  isReadOnly = false,
  autoFocus = true,
  amountInputRef,
  onInputFocus,
  onInputBlur,
  cryptoDecimals = CLASSIC_ASSET_DECIMALS,
  onAmountChange,
  onAmountUsdChange,
  onToggleInputType,
  onSelectAsset,
}: AmountCardProps) => {
  const { t } = useTranslation();
  const runAfterUpdate = useRunAfterUpdate();

  // Input width is tracked locally so each card sizes its own input.
  const cryptoSpanRef = useRef<HTMLSpanElement>(null);
  const fiatSpanRef = useRef<HTMLSpanElement>(null);
  const localInputRef = useRef<HTMLInputElement>(null);
  // Use the caller's ref when provided so a parent can focus the input.
  const inputRef = amountInputRef ?? localInputRef;
  const [inputWidthCrypto, setInputWidthCrypto] = useState(0);
  const [inputWidthFiat, setInputWidthFiat] = useState(0);

  const measureInputs = useCallback(() => {
    if (cryptoSpanRef.current) {
      setInputWidthCrypto(cryptoSpanRef.current.offsetWidth + 2);
    }
    if (fiatSpanRef.current) {
      setInputWidthFiat(fiatSpanRef.current.offsetWidth + 4);
    }
  }, []);

  // Re-measure on font-class changes too (not just value changes): the
  // read-only receive card's inputType flips from the sell card's toggle
  // without its own value changing, so a font-size-bucket change would
  // otherwise leave a stale width and clip the value.
  useLayoutEffect(() => {
    measureInputs();
  }, [amount, amountUsd, amountFontSizeClass, measureInputs]);

  // And again whenever a mirror's size changes. Under a `display: none`
  // ancestor a mirror measures 0, so a value that changes there sizes the
  // input to nothing: Earn keeps its deposit screen mounted but hidden while a
  // swap resets the amount, and the screen came back with its "0" clipped to a
  // sliver until the next keystroke. Being shown again resizes the mirrors.
  useEffect(() => {
    const observer = new ResizeObserver(measureInputs);
    [cryptoSpanRef.current, fiatSpanRef.current].forEach((span) => {
      if (span) {
        observer.observe(span);
      }
    });
    return () => observer.disconnect();
  }, [measureInputs]);

  const isSuspicious =
    securityLevel === SecurityLevel.MALICIOUS ||
    securityLevel === SecurityLevel.SUSPICIOUS;
  const isMalicious = securityLevel === SecurityLevel.MALICIOUS;

  // The icon-plus-code pair is identical whether the pill is a button or the
  // locked label, and only the chevron differs.
  const assetPill = (
    <>
      <AssetIcon
        assetIcons={
          !isNativeAssetPair(assetCode, assetIssuerKey) ? assetIcons : {}
        }
        code={assetCode}
        issuerKey={assetIssuerKey}
        icon={assetIcon}
        isSuspicious={isSuspicious}
        isMalicious={isMalicious}
      />
      <span className="AmountCard__asset-code">{assetCode}</span>
    </>
  );

  const fontClass = `AmountCard__input-amount AmountCard__${amountFontSizeClass}`;

  const availableBalance = (
    <span
      className="AmountCard__available-balance"
      style={{ fontSize: `${availableBalanceFontSizePx}px` }}
    >
      {availableBalanceText}
    </span>
  );

  return (
    <div className="AmountCard">
      <div className="AmountCard__sending-label">
        <span>{label}</span>
        {onAvailableBalanceClick ? (
          <button
            type="button"
            className="AmountCard__available-balance-btn"
            onClick={onAvailableBalanceClick}
            data-testid="amount-card-available-balance-btn"
          >
            {availableBalance}
            <span
              className="AmountCard__available-balance-icon"
              data-testid="amount-card-available-balance-info-icon"
            >
              <Icon.InfoCircle />
            </span>
          </button>
        ) : (
          availableBalance
        )}
      </div>

      <div className="AmountCard__amount-row">
        {/* Focus the input when anywhere between the amount and the asset
            picker is clicked, not just the (content-width) input itself. */}
        <div
          className="AmountCard__amount-input-container"
          onClick={isReadOnly ? undefined : () => inputRef.current?.focus()}
          style={isReadOnly ? undefined : { cursor: "text" }}
        >
          {/* Hidden mirrors used to size each input to its content. BOTH are
              always rendered so the inactive input's width is measured before
              the first crypto<->fiat toggle — otherwise the toggled-in input
              briefly falls back to DEFAULT_INPUT_WIDTH and the value is clipped
              for a frame. */}
          <span
            ref={cryptoSpanRef}
            className={`${fontClass} AmountCard__hidden-mirror`}
          >
            {amount || "0"}
          </span>
          <span
            ref={fiatSpanRef}
            className={`${fontClass} AmountCard__hidden-mirror`}
          >
            {amountUsd || "0"}
          </span>
          {isAmountLoading && (
            <Shimmer
              width="6rem"
              height="1.5rem"
              data-testid="amount-card-amount-loading"
            />
          )}
          {!isAmountLoading && inputType === "crypto" && (
            <input
              ref={inputRef}
              className={fontClass}
              style={{
                width: `${inputWidthCrypto || DEFAULT_INPUT_WIDTH}px`,
              }}
              data-testid="send-amount-amount-input"
              name="amount"
              type="text"
              placeholder="0"
              value={amount}
              disabled={isReadOnly}
              onChange={(e) => {
                const input = e.target;
                const next = formatAmountPreserveCursor(
                  e.target.value,
                  amount,
                  cryptoDecimals,
                  e.target.selectionStart || 1,
                );
                onAmountChange(next);
                runAfterUpdate(() => {
                  input.selectionStart = next.newCursor;
                  input.selectionEnd = next.newCursor;
                });
              }}
              onFocus={onInputFocus}
              onBlur={onInputBlur}
              autoFocus={autoFocus}
              autoComplete="off"
            />
          )}
          {!isAmountLoading &&
            inputType === "fiat" &&
            (hasUsdPrice ? (
              <>
                <div
                  className={`AmountCard__amount-label-usd AmountCard__${amountFontSizeClass}`}
                >
                  $
                </div>
                <input
                  ref={inputRef}
                  className={fontClass}
                  style={{
                    width: `${inputWidthFiat || DEFAULT_INPUT_WIDTH}px`,
                  }}
                  data-testid="send-amount-amount-input"
                  name="amountUsd"
                  type="text"
                  value={amountUsd}
                  disabled={isReadOnly}
                  onChange={(e) => {
                    const input = e.target;
                    const next = formatAmountPreserveCursor(
                      e.target.value,
                      amountUsd,
                      2,
                      e.target.selectionStart || 1,
                    );
                    onAmountUsdChange(next);
                    runAfterUpdate(() => {
                      input.selectionStart = next.newCursor;
                      input.selectionEnd = next.newCursor;
                    });
                  }}
                  onFocus={onInputFocus}
                  onBlur={onInputBlur}
                  autoFocus={autoFocus}
                  autoComplete="off"
                />
              </>
            ) : (
              // No USD price for this token — show "--" rather than "$0.00".
              <div className={fontClass}>--</div>
            ))}
        </div>
        {isAssetLocked ? (
          <div
            className="AmountCard__asset-selector-inline AmountCard__asset-selector-inline--locked"
            data-testid="send-amount-dest-asset-locked"
          >
            {assetPill}
          </div>
        ) : (
          <button
            type="button"
            className={`AmountCard__asset-selector-inline${
              assetCode ? "" : " AmountCard__asset-selector-inline--empty"
            }`}
            onClick={onSelectAsset}
            data-testid="send-amount-edit-dest-asset"
            aria-label={assetCode ? t("Change asset") : t("Select")}
          >
            {assetCode ? (
              <>
                {assetPill}
                <Icon.ChevronRight />
              </>
            ) : (
              <>
                <span className="AmountCard__asset-code">{t("Select")}</span>
                <Icon.ChevronRight />
              </>
            )}
          </button>
        )}
      </div>

      {/* The fiat line is shown unless the caller drops it (callers pass
          "$0.00"/"--" when there is no value); only the input-type toggle
          depends on a usable USD price. */}
      {hasFiatLine && (
        <div className="AmountCard__balance-row">
          <div className="AmountCard__amount-price">
            {isAmountLoading ? (
              <Shimmer width="3.5rem" height="0.875rem" />
            ) : (
              fiatLineText
            )}
            {/* Read-only cards (e.g. the swap "You receive" card) show the fiat
                value but cannot toggle input type, so omit the toggle. The
                toggle also needs a usable USD price. */}
            {!isReadOnly && supportsUsd && (
              // A plain button: the design's 16px chip is smaller than any SDS
              // Button size.
              <button
                type="button"
                className="AmountCard__fiat-toggle"
                data-testid="amount-fiat-toggle"
                // Do not take focus from the amount input. Pressing this fires
                // a blur that a parent tracking focus reads as the user leaving
                // the field — the swap CTA disables itself only while the input
                // is focused, so it would flash enabled for a frame before the
                // re-mounted input (crypto and fiat are separate inputs, each
                // autoFocused) takes focus back.
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.preventDefault();
                  onToggleInputType();
                }}
              >
                <Icon.SwitchVertical01 />
              </button>
            )}
          </div>
        </div>
      )}

      {notice && !isAmountTooHigh && (
        <div className="AmountCard__notice" data-testid="amount-card-notice">
          {notice}
        </div>
      )}

      {isAmountTooHigh && (
        <div className="AmountCard__invalid-state">
          <Icon.AlertCircle />
          <span>
            {invalidText ??
              t(
                "Insufficient balance. Maximum spendable: {{amount}} {{symbol}}",
                {
                  amount: maxSpendableText,
                  symbol: assetCode,
                },
              )}
          </span>
        </div>
      )}
    </div>
  );
};
