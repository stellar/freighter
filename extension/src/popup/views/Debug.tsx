import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Button, Card, Text } from "@stellar/design-system";
import { captureException } from "@sentry/browser";

import { isDev } from "@shared/helpers/dev";
import { SecurityLevel } from "popup/constants/blockaid";
import {
  DEV_LIQUIDITY_MODES,
  DevLiquidityMode,
  getDevLiquidityMode,
  setDevLiquidityMode,
} from "popup/helpers/devLiquiditySwitch";
import {
  getBlockaidOverrideState,
  saveBlockaidOverrideState,
} from "@shared/api/internal";

import "./Debug/styles.scss";

export const Debug = () => {
  const { t } = useTranslation();
  const [overriddenBlockaidResponse, setOverriddenBlockaidResponse] = useState<
    string | null
  >(null);
  // In memory, like the switch itself: kept while this page stays loaded.
  const [liquidityMode, setLiquidityMode] =
    useState<DevLiquidityMode>(getDevLiquidityMode);

  useEffect(() => {
    const loadSavedState = async () => {
      try {
        const saved = await getBlockaidOverrideState();
        setOverriddenBlockaidResponse(saved);
      } catch (error) {
        captureException(error);
        setOverriddenBlockaidResponse(null);
      }
    };

    loadSavedState();
  }, []);

  if (!isDev) {
    return (
      <div className="Debug">
        <h1 className="Debug__title">{t("Debug")}</h1>
        <p className="Debug__description">
          {t("Debug menu is only available in development mode.")}
        </p>
      </div>
    );
  }

  const handleSetOverride = async (level: SecurityLevel) => {
    try {
      const { overriddenBlockaidResponse: saved } =
        await saveBlockaidOverrideState({
          overriddenBlockaidResponse: level,
        });
      setOverriddenBlockaidResponse(saved);
    } catch (error) {
      captureException(error);
    }
  };

  const handleClearOverride = async () => {
    try {
      const { overriddenBlockaidResponse: saved } =
        await saveBlockaidOverrideState({
          overriddenBlockaidResponse: null,
        });
      setOverriddenBlockaidResponse(saved);
    } catch (error) {
      captureException(error);
    }
  };

  const liquidityModeLabels: Record<DevLiquidityMode, string> = {
    off: t("Off"),
    limited: t("Limited"),
    zero: t("Zero"),
    drops_at_review: t("Drops at Review"),
    refused_at_review: t("Refused at Review"),
  };

  const handleSetLiquidityMode = (mode: DevLiquidityMode) => {
    setDevLiquidityMode(mode);
    setLiquidityMode(mode);
  };

  return (
    <div className="Debug">
      <h1 className="Debug__title">{t("Debug")}</h1>
      <p className="Debug__description">
        {t("Use this page for development helpers")}
      </p>

      <div className="Debug__section">
        <Card>
          <div className="Debug__card">
            <Text
              as="h2"
              size="md"
              weight="medium"
              className="Debug__section-title"
            >
              {t("Blockaid Response Override")}
            </Text>
            <Text as="p" size="sm" className="Debug__section-description">
              {t(
                "Override Blockaid security responses for testing different security states (DEV only)",
              )}
            </Text>

            {overriddenBlockaidResponse && (
              <div className="Debug__override-banner">
                <Text as="p" size="sm" className="Debug__override-banner-text">
                  {t("Overridden response")}: {overriddenBlockaidResponse}
                </Text>
              </div>
            )}

            <div className="Debug__buttons-container">
              <Button
                variant={
                  overriddenBlockaidResponse === SecurityLevel.SAFE
                    ? "primary"
                    : "secondary"
                }
                size="sm"
                onClick={() => handleSetOverride(SecurityLevel.SAFE)}
              >
                {t("Safe")}
              </Button>
              <Button
                variant={
                  overriddenBlockaidResponse === SecurityLevel.SUSPICIOUS
                    ? "primary"
                    : "secondary"
                }
                size="sm"
                onClick={() => handleSetOverride(SecurityLevel.SUSPICIOUS)}
              >
                {t("Suspicious")}
              </Button>
              <Button
                variant={
                  overriddenBlockaidResponse === SecurityLevel.MALICIOUS
                    ? "primary"
                    : "secondary"
                }
                size="sm"
                onClick={() => handleSetOverride(SecurityLevel.MALICIOUS)}
              >
                {t("Malicious")}
              </Button>
              <Button
                variant={
                  overriddenBlockaidResponse === SecurityLevel.UNABLE_TO_SCAN
                    ? "primary"
                    : "secondary"
                }
                size="sm"
                onClick={() => handleSetOverride(SecurityLevel.UNABLE_TO_SCAN)}
              >
                {t("Unable to Scan")}
              </Button>
            </div>

            {overriddenBlockaidResponse && (
              <Button
                variant="tertiary"
                size="sm"
                onClick={handleClearOverride}
              >
                {t("Clear Override")}
              </Button>
            )}
          </div>
        </Card>
      </div>

      <div className="Debug__section" data-testid="debug-withdraw-liquidity">
        <Card>
          <div className="Debug__card">
            <Text
              as="h2"
              size="md"
              weight="medium"
              className="Debug__section-title"
            >
              {t("Withdraw liquidity override")}
            </Text>
            <Text as="p" size="sm" className="Debug__section-description">
              {t(
                "Changes the pool liquidity Withdraw reads, to test its states (DEV only). Kept on this page until it reloads.",
              )}
            </Text>

            <div className="Debug__buttons-container">
              {DEV_LIQUIDITY_MODES.map((mode) => (
                <Button
                  key={mode}
                  variant={mode === liquidityMode ? "primary" : "secondary"}
                  size="sm"
                  onClick={() => handleSetLiquidityMode(mode)}
                >
                  {liquidityModeLabels[mode]}
                </Button>
              ))}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
