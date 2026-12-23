// See types.ts for where this folder is mirrored.
import {
  boolean,
  describe,
  list,
  literal,
  number,
  object,
  oneOf,
  optional,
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

// The whole payload of a `promo_banner_<id>` flag, version 1. validate.ts
// adds the rules that compare one part with another.
export const payload = object({
  schema_version: literal(1),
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
