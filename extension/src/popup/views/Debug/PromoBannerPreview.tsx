import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card, Text } from "@stellar/design-system";

import { BannerAction, PromoBanner } from "@shared/helpers/promoBanner/types";
import {
  BANNER_ID_ERROR,
  SUPPORTED_SCHEMA_VERSIONS,
  validateBannerPayload,
} from "@shared/helpers/promoBanner/validate";
import { checkNode, createContext } from "@shared/helpers/promoBanner/check";
import { payload as payloadShape } from "@shared/helpers/promoBanner/schema/payload";
import { ID_PATTERN } from "@shared/helpers/promoBanner/spec";
import { BannerPage } from "popup/components/promoBanner/BannerPage";
import { PromoBannerCard } from "popup/components/promoBanner/PromoBannerCard";
import {
  PROMO_BANNER_IMAGE_HOSTS,
  PROMO_BANNER_MAX_PAYLOAD_BYTES,
} from "popup/constants/promoBanner";
import {
  missingBannerTranslations,
  registerBannerTranslations,
  removeBannerTranslations,
} from "popup/helpers/promoBanner/bannerTranslations";
import { bannerActionDestination } from "popup/helpers/promoBanner/runBannerAction";
import { BannerLanguageContext } from "popup/helpers/promoBanner/useBannerText";

// The previewed banner is drawn under an id no flag can have, since a flag's
// id holds no hyphen. Its translations then never replace a live banner's.
const PREVIEW_BANNER_ID = "debug-preview";
const ENGLISH = "en";

type PreviewResult =
  | { status: "empty" }
  | { status: "invalid"; errors: string[] }
  | { status: "unsupported_version" }
  | {
      status: "valid";
      banner: PromoBanner;
      sizeBytes: number;
      // Every English string the payload shows, without repeats.
      englishTexts: string[];
    };

// Every piece of English text in a payload. It runs the validator's own
// walk, so a text field added to the schema is picked up with no change
// here.
export const collectBannerTexts = (payload: unknown): string[] => {
  // Read as the version the payload declares, as the validator does. Only a
  // payload the validator accepted reaches here, so the version is usable.
  const declared =
    typeof payload === "object" && payload !== null
      ? (payload as { schema_version?: unknown }).schema_version
      : undefined;
  const ctx = createContext(
    { allowedImageHosts: PROMO_BANNER_IMAGE_HOSTS },
    typeof declared === "number"
      ? declared
      : Math.max(...SUPPORTED_SCHEMA_VERSIONS),
  );
  checkNode(ctx, payloadShape, payload, "");
  return Array.from(ctx.texts);
};

// Runs the checks the wallet runs on a flag: the naming rule, then the same
// validator with the same image hosts.
export const checkBannerPayload = (
  bannerId: string,
  json: string,
): PreviewResult => {
  if (json.trim() === "") {
    return { status: "empty" };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(json);
  } catch (error) {
    // There is no payload to hand the validator, which checks the id, so a
    // bad id is reported from here.
    const idErrors = ID_PATTERN.test(bannerId)
      ? []
      : [`${BANNER_ID_ERROR.path}: ${BANNER_ID_ERROR.message}`];
    return {
      status: "invalid",
      errors: [...idErrors, `JSON: ${(error as Error).message}`],
    };
  }
  const result = validateBannerPayload(bannerId, payload, {
    allowedImageHosts: PROMO_BANNER_IMAGE_HOSTS,
  });
  if (result.status === "unsupported_version") {
    return result;
  }
  if (result.status === "invalid") {
    return {
      status: "invalid",
      errors: result.errors.map(({ path, message }) =>
        path ? `${path}: ${message}` : message,
      ),
    };
  }
  return {
    status: "valid",
    banner: { ...result.banner, id: PREVIEW_BANNER_ID },
    // What Amplitude stores is the payload without the editor's spacing.
    sizeBytes: new TextEncoder().encode(JSON.stringify(payload)).length,
    englishTexts: collectBannerTexts(payload),
  };
};

interface ValidPreviewProps {
  banner: PromoBanner;
  sizeBytes: number;
  englishTexts: string[];
}

const ValidPreview = ({
  banner,
  sizeBytes,
  englishTexts,
}: ValidPreviewProps) => {
  const { t } = useTranslation();
  const [language, setLanguage] = useState(ENGLISH);
  const [isPageOpen, setIsPageOpen] = useState(false);
  const [lastAction, setLastAction] = useState("");

  const languages = Object.keys(banner.translations);
  const missing = useMemo(
    () => missingBannerTranslations(banner, englishTexts),
    [banner, englishTexts],
  );

  // The pasted payload changes while the id stays, so its translations are
  // replaced on every change and removed when the panel closes.
  useEffect(() => {
    registerBannerTranslations(banner);
    return () => removeBannerTranslations(banner.id);
  }, [banner]);

  const describeAction = (action: BannerAction, ctaId: string) =>
    setLastAction(
      `${ctaId}: ${action.type} ${bannerActionDestination(action)}`,
    );

  const handleOpen = () => {
    if (banner.page) {
      setIsPageOpen(true);
    } else if (banner.action) {
      describeAction(banner.action, "card");
    }
  };

  const isOverLimit = sizeBytes > PROMO_BANNER_MAX_PAYLOAD_BYTES;

  return (
    <div data-testid="promo-banner-preview-valid">
      <Text
        as="p"
        size="sm"
        className={
          isOverLimit ? "Debug__preview-error" : "Debug__section-description"
        }
        data-testid="promo-banner-preview-size"
      >
        {t("Payload size: {{size}} of {{limit}} bytes", {
          size: sizeBytes,
          limit: PROMO_BANNER_MAX_PAYLOAD_BYTES,
        })}
      </Text>

      <div className="Debug__buttons-container">
        {[ENGLISH, ...languages.filter((code) => code !== ENGLISH)].map(
          (code) => (
            <Button
              key={code}
              variant={code === language ? "primary" : "secondary"}
              size="sm"
              onClick={() => setLanguage(code)}
              data-testid={`promo-banner-preview-language-${code}`}
            >
              {code}
            </Button>
          ),
        )}
      </div>

      {languages.map((code) =>
        missing[code]?.length ? (
          <div key={code} data-testid={`promo-banner-preview-missing-${code}`}>
            <Text as="p" size="sm" className="Debug__section-description">
              {t("{{language}} has no translation for:", { language: code })}
            </Text>
            <ul className="Debug__preview-list">
              {missing[code].map((english) => (
                <li key={english}>{english}</li>
              ))}
            </ul>
          </div>
        ) : null,
      )}

      <BannerLanguageContext.Provider value={language}>
        <div className="Debug__preview-card">
          <PromoBannerCard
            banner={banner}
            onOpen={handleOpen}
            onDismiss={() => setLastAction("dismiss")}
          />
        </div>
        {banner.page ? (
          <Button
            variant="tertiary"
            size="sm"
            onClick={() => setIsPageOpen((isOpen) => !isOpen)}
            data-testid="promo-banner-preview-toggle-page"
          >
            {isPageOpen ? t("Hide expanded page") : t("Show expanded page")}
          </Button>
        ) : null}
        {lastAction ? (
          <Text
            as="p"
            size="sm"
            className="Debug__section-description"
            data-testid="promo-banner-preview-action"
          >
            {t("Last action")}: {lastAction}
          </Text>
        ) : null}
        {banner.page && isPageOpen ? (
          // The page fills its frame as it fills the popup.
          <div
            className="Debug__preview-page"
            data-testid="promo-banner-preview-page"
          >
            <BannerPage
              banner={banner}
              onClose={() => setIsPageOpen(false)}
              onAction={describeAction}
            />
          </div>
        ) : null}
      </BannerLanguageContext.Provider>
    </div>
  );
};

// Checks a banner payload before it is published: pasted JSON goes through
// the wallet's validator, and a valid payload is drawn with the real card
// and page components. Development builds only (see Debug).
export const PromoBannerPreview = () => {
  const { t } = useTranslation();
  const [bannerId, setBannerId] = useState("");
  const [json, setJson] = useState("");

  const result = useMemo(
    () => checkBannerPayload(bannerId, json),
    [bannerId, json],
  );

  return (
    <div className="Debug__section">
      <Card>
        <div className="Debug__card">
          <Text
            as="h2"
            size="md"
            weight="medium"
            className="Debug__section-title"
          >
            {t("Remote banner preview")}
          </Text>
          <Text as="p" size="sm" className="Debug__section-description">
            {t(
              "Paste a promo_banner flag's payload to validate it and draw its card and page (DEV only)",
            )}
          </Text>

          <label className="Debug__preview-field" htmlFor="promo-banner-id">
            <Text as="span" size="sm">
              {t("Banner id")}
            </Text>
            <input
              id="promo-banner-id"
              className="Debug__preview-input"
              value={bannerId}
              onChange={(event) => setBannerId(event.target.value)}
              placeholder="ethena"
              spellCheck={false}
              data-testid="promo-banner-preview-id"
            />
          </label>
          <label className="Debug__preview-field" htmlFor="promo-banner-json">
            <Text as="span" size="sm">
              {t("Payload JSON")}
            </Text>
            <textarea
              id="promo-banner-json"
              className="Debug__preview-input Debug__preview-input--json"
              value={json}
              onChange={(event) => setJson(event.target.value)}
              spellCheck={false}
              data-testid="promo-banner-preview-json"
            />
          </label>

          {result.status === "invalid" ? (
            <div data-testid="promo-banner-preview-errors">
              <Text as="p" size="sm" className="Debug__preview-error">
                {t("This payload would be rejected:")}
              </Text>
              <ul className="Debug__preview-list Debug__preview-error">
                {result.errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {result.status === "unsupported_version" ? (
            <Text
              as="p"
              size="sm"
              className="Debug__section-description"
              data-testid="promo-banner-preview-unsupported"
            >
              {t(
                "This build does not know the payload's schema_version, so it would hide the banner without reporting it.",
              )}
            </Text>
          ) : null}
          {result.status === "valid" ? (
            <ValidPreview
              banner={result.banner}
              sizeBytes={result.sizeBytes}
              englishTexts={result.englishTexts}
            />
          ) : null}
        </div>
      </Card>
    </div>
  );
};
