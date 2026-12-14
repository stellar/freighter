import {
  BANNER_ID_ERROR,
  parseBannerFlagKey,
  validateBannerPayload,
} from "@shared/helpers/promoBanner/validate";
import { BannerNetwork, PromoBanner } from "@shared/helpers/promoBanner/types";

// A banner flag that is switched on and cannot be drawn. Kept for the
// failed-payload report.
export interface RejectedPromoBanner {
  flagKey: string;
  // Null when the flag's name breaks the naming rule, so it has no id.
  bannerId: string | null;
  schemaVersion: number | null;
  // Every failed rule as `path: message`.
  errors: string[];
}

export interface BannerFlags {
  banners: PromoBanner[];
  rejected: RejectedPromoBanner[];
}

interface FlagVariant {
  value?: string;
  payload?: unknown;
}

const readSchemaVersion = (payload: unknown): number | null => {
  if (typeof payload !== "object" || payload === null) {
    return null;
  }
  const version = (payload as { schema_version?: unknown }).schema_version;
  return typeof version === "number" ? version : null;
};

// Picks the banner flags out of everything Amplitude returned and validates
// each one alone, so a bad banner never affects another.
export const readBannerFlags = (
  variants: Record<string, FlagVariant | undefined>,
  isOn: (value: string) => boolean,
  allowedImageHosts: readonly string[],
): BannerFlags => {
  const flags: BannerFlags = { banners: [], rejected: [] };

  Object.entries(variants).forEach(([flagKey, variant]) => {
    const parsed = parseBannerFlagKey(flagKey);
    if (parsed.kind === "not_banner") {
      return;
    }
    if (variant?.value === undefined || !isOn(variant.value)) {
      return;
    }
    if (parsed.kind === "invalid_name") {
      flags.rejected.push({
        flagKey,
        bannerId: null,
        schemaVersion: readSchemaVersion(variant.payload),
        errors: [`${BANNER_ID_ERROR.path}: ${BANNER_ID_ERROR.message}`],
      });
      return;
    }

    const result = validateBannerPayload(parsed.id, variant.payload, {
      allowedImageHosts,
    });
    if (result.status === "valid") {
      flags.banners.push(result.banner);
    } else if (result.status === "invalid") {
      flags.rejected.push({
        flagKey,
        bannerId: parsed.id,
        schemaVersion: readSchemaVersion(variant.payload),
        errors: result.errors.map(({ path, message }) =>
          path ? `${path}: ${message}` : message,
        ),
      });
    }
    // unsupported_version: an older wallet meeting a newer schema is
    // expected, so the flag is dropped without a trace.
  });

  return flags;
};

// The banners that can show on a network, highest priority first. Ties are
// broken by id so the order is stable.
export const bannersForNetwork = (
  banners: PromoBanner[],
  network: string,
): PromoBanner[] =>
  banners
    .filter((banner) => banner.networks.includes(network as BannerNetwork))
    .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
