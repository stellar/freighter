// See types.ts for where this folder is mirrored.
import {
  boolean,
  describe,
  list,
  number,
  object,
  oneOf,
  optional,
  schemaVersion,
  text,
  translations,
} from "../spec";
import { action } from "./action";
import { page } from "./pages";
import { theme } from "./themes";

export const BANNER_NETWORKS = ["PUBLIC", "TESTNET", "FUTURENET"] as const;
export const DEFAULT_BANNER_NETWORKS = ["PUBLIC"] as const;

export const card = object({
  title: text(),
  subtitle: optional(text()),
  theme: optional(theme),
});

// Every schema version this build can draw. Version 2 added the fields
// marked `since(2, ...)`: an amount and a recipient for the Send screen.
export const SCHEMA_VERSIONS = [1, 2] as const;

// The whole payload of a `promo_banner_<id>` flag. validate.ts adds the
// rules that compare one part with another.
export const payload = object({
  schema_version: schemaVersion(SCHEMA_VERSIONS),
  priority: optional(
    describe(number(), "The highest of the live banners shows. Default 0."),
  ),
  networks: optional(
    describe(
      list(oneOf(BANNER_NETWORKS), { unique: true }),
      "Default: PUBLIC only.",
    ),
  ),
  dismissible: optional(describe(boolean(), "Default true.")),
  card,
  page: optional(page),
  action: optional(action),
  translations: optional(translations()),
});
