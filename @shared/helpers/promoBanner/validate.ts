// See types.ts for where this folder is mirrored.
//
// Checks the payload of a `promo_banner_<id>` Amplitude flag. Validation is
// all or nothing: one failed rule rejects the whole banner, and every failed
// rule is reported with the path to the bad value.
//
// The shape of the payload lives in `schema/`. This file adds the rules that
// compare one part of the payload with another, which a shape cannot hold.
// Nothing in the folder imports from outside it, so it stays identical in
// both wallets.
import {
  at,
  CheckContext,
  checkNode,
  createContext,
  fail,
  isObject,
} from "./check";
import {
  DEFAULT_BANNER_NETWORKS,
  payload as payloadShape,
  SCHEMA_VERSIONS,
} from "./schema/payload";
import { ID_PATTERN, LANGUAGE_PATTERN } from "./spec";
import {
  BannerFlagKey,
  BannerValidationError,
  BannerValidationOptions,
  BannerValidationResult,
  PromoBannerPayload,
} from "./types";

export { MAX_ADD_TOKEN_QUERY_LENGTH } from "./schema/action";
export { MAX_ITEM_BUTTONS, MAX_SHOWCASE_ITEMS } from "./schema/pages/showcase";
export { MAX_SPOTLIGHT_BUTTONS } from "./schema/pages/spotlight";
export { BANNER_NETWORKS, DEFAULT_BANNER_NETWORKS } from "./schema/payload";

export const PROMO_BANNER_FLAG_PREFIX = "promo_banner_";
// How a bad banner id is reported. The id comes from the flag's name, so the
// error points there.
export const BANNER_ID_ERROR: BannerValidationError = {
  path: "flag name",
  message:
    "must be promo_banner_ followed by 1 to 48 lowercase letters, digits or underscores",
};
export const SUPPORTED_SCHEMA_VERSIONS: readonly number[] = SCHEMA_VERSIONS;

// Runs last, once every piece of English text has been collected.
const checkTranslations = (ctx: CheckContext, translations: unknown) => {
  if (!isObject(translations)) {
    fail(ctx, "translations", "must be an object");
    return;
  }
  Object.keys(translations).forEach((language) => {
    const languagePath = at("translations", language);
    const block = translations[language];
    if (!LANGUAGE_PATTERN.test(language)) {
      fail(ctx, languagePath, "must be a two-letter language code");
      return;
    }
    if (!isObject(block)) {
      fail(ctx, languagePath, "must be an object");
      return;
    }
    Object.keys(block).forEach((english) => {
      const entryPath = `${languagePath}[${JSON.stringify(english)}]`;
      const translated = block[english];
      if (!ctx.texts.has(english)) {
        if (ctx.unreadText.size === 0) {
          fail(ctx, entryPath, "matches no text in the payload");
        }
      } else if (typeof translated !== "string" || translated.trim() === "") {
        fail(ctx, entryPath, "must be non-empty text");
      }
    });
  });
};

// Tells a banner flag from any other flag, and pulls the banner id out of
// its name. A name with the prefix and a bad id is reported, since it would
// otherwise be ignored without a trace.
export const parseBannerFlagKey = (key: string): BannerFlagKey => {
  if (!key.startsWith(PROMO_BANNER_FLAG_PREFIX)) {
    return { kind: "not_banner" };
  }
  const id = key.slice(PROMO_BANNER_FLAG_PREFIX.length);
  return ID_PATTERN.test(id)
    ? { kind: "banner", id }
    : { kind: "invalid_name" };
};

export const validateBannerPayload = (
  id: string,
  payload: unknown,
  options: BannerValidationOptions,
): BannerValidationResult => {
  // The id is checked here too, so a banner this returns as valid always
  // has an id every consumer can use. It does not depend on the schema
  // version, so it is judged before the version is.
  const idErrors = ID_PATTERN.test(id) ? [] : [BANNER_ID_ERROR];

  if (!isObject(payload)) {
    return {
      status: "invalid",
      errors: [...idErrors, { path: "", message: "must be an object" }],
    };
  }

  const version = payload.schema_version;
  if (
    typeof version === "number" &&
    Number.isInteger(version) &&
    version > Math.max(...SUPPORTED_SCHEMA_VERSIONS)
  ) {
    return idErrors.length > 0
      ? { status: "invalid", errors: idErrors }
      : { status: "unsupported_version" };
  }

  // A payload with no usable version is reported for that alone, and its
  // fields are checked as the newest version's.
  const newest = Math.max(...SUPPORTED_SCHEMA_VERSIONS);
  const ctx = createContext(
    options,
    SUPPORTED_SCHEMA_VERSIONS.includes(version as number)
      ? (version as number)
      : newest,
  );
  checkNode(ctx, payloadShape, payload, "");

  if (payload.page === undefined && payload.action === undefined) {
    fail(ctx, "", "needs a page or an action");
  }
  if (isObject(payload.action) && payload.action.type === "close") {
    fail(ctx, "action.type", "close only works on a page's buttons");
  }
  if (payload.translations !== undefined) {
    checkTranslations(ctx, payload.translations);
  }

  const errors = [...idErrors, ...ctx.errors];
  if (errors.length > 0) {
    return { status: "invalid", errors };
  }

  // Every field has been checked and unknown fields refused, so the payload
  // is exactly a PromoBannerPayload.
  const valid = payload as unknown as PromoBannerPayload;
  return {
    status: "valid",
    banner: {
      ...valid,
      id,
      priority: valid.priority ?? 0,
      networks: valid.networks ?? [...DEFAULT_BANNER_NETWORKS],
      dismissible: valid.dismissible ?? true,
      translations: valid.translations ?? {},
    },
  };
};
