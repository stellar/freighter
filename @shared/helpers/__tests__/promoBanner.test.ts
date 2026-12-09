import { Keypair, StrKey } from "stellar-sdk";

import { isAccountId } from "../promoBanner/accountId";
import {
  fixtureCases,
  FIXTURE_IMAGE_HOSTS,
  validPayload,
} from "../promoBanner/fixtures";
import {
  BANNER_ID_ERROR,
  parseBannerFlagKey,
  validateBannerPayload,
} from "../promoBanner/validate";

const options = { allowedImageHosts: FIXTURE_IMAGE_HOSTS };

describe("isAccountId", () => {
  it("agrees with the SDK on generated keys", () => {
    for (let i = 0; i < 25; i += 1) {
      expect(isAccountId(Keypair.random().publicKey())).toBe(true);
    }
  });

  it("refuses a key with one character changed", () => {
    const key = Keypair.random().publicKey();
    const last = key[key.length - 1] === "A" ? "B" : "A";
    const changed = `${key.slice(0, -1)}${last}`;

    expect(StrKey.isValidEd25519PublicKey(changed)).toBe(false);
    expect(isAccountId(changed)).toBe(false);
  });

  it.each([
    ["a secret key", Keypair.random().secret()],
    [
      "a contract address",
      "CA6PUJLBYKZKUEKLZJMKBZLEKP2OTHANDEOWSFF44FTSYLKQPIICCJBE",
    ],
    ["a short key", "GABC"],
    ["lowercase", Keypair.random().publicKey().toLowerCase()],
    ["nothing", ""],
  ])("refuses %s", (_name, value) => {
    expect(isAccountId(value)).toBe(false);
  });
});

describe("validateBannerPayload", () => {
  it.each(fixtureCases)("$name", ({ payload, expected }) => {
    const result = validateBannerPayload("ethena", payload, options);

    if (result.status === "invalid") {
      expect(result.errors.map((error) => error.path).sort()).toEqual(expected);
    } else {
      expect(result.status).toBe(expected);
    }
  });

  it("returns the payload with its id", () => {
    const result = validateBannerPayload("ethena", validPayload, options);

    expect(result).toEqual({
      status: "valid",
      banner: { ...validPayload, id: "ethena" },
    });
  });

  it("refuses an id that is not a banner id", () => {
    expect(validateBannerPayload("Bad Id", validPayload, options)).toEqual({
      status: "invalid",
      errors: [BANNER_ID_ERROR],
    });
  });

  it("reports a bad id beside the payload's own mistakes", () => {
    const result = validateBannerPayload("Bad Id", {}, options);

    expect(result.status).toBe("invalid");
    if (result.status === "invalid") {
      expect(result.errors[0]).toEqual(BANNER_ID_ERROR);
      expect(result.errors.length).toBeGreaterThan(1);
    }
  });

  it("judges the id even when the schema_version is newer", () => {
    const newer = { ...validPayload, schema_version: 99 };

    expect(validateBannerPayload("Bad Id", newer, options)).toEqual({
      status: "invalid",
      errors: [BANNER_ID_ERROR],
    });
    expect(validateBannerPayload("ethena", newer, options)).toEqual({
      status: "unsupported_version",
    });
  });

  it("fills in the top-level defaults", () => {
    const payload = {
      schema_version: 1,
      card: { title: "Hello" },
      action: { type: "url", url: "https://example.org/" },
    };

    expect(validateBannerPayload("hello", payload, options)).toEqual({
      status: "valid",
      banner: {
        ...payload,
        id: "hello",
        priority: 0,
        networks: ["PUBLIC"],
        dismissible: true,
        translations: {},
      },
    });
  });

  it("gives every error a message", () => {
    const result = validateBannerPayload("ethena", {}, options);

    expect(result.status).toBe("invalid");
    if (result.status === "invalid") {
      expect(result.errors.length).toBeGreaterThan(1);
      result.errors.forEach((error) => expect(error.message).not.toBe(""));
    }
  });

  it("matches image hosts without regard to case", () => {
    const payload = JSON.parse(JSON.stringify(validPayload));
    payload.page.hero.image_url = "https://Banners.Example.ORG/hero.png";

    expect(validateBannerPayload("ethena", payload, options).status).toBe(
      "valid",
    );
  });

  it("refuses every image when no host is allowed", () => {
    const result = validateBannerPayload("ethena", validPayload, {
      allowedImageHosts: [],
    });

    expect(result.status).toBe("invalid");
  });
});

describe("parseBannerFlagKey", () => {
  it("reads the id from a banner flag", () => {
    expect(parseBannerFlagKey("promo_banner_ethena_2")).toEqual({
      kind: "banner",
      id: "ethena_2",
    });
  });

  it("ignores other flags", () => {
    expect(parseBannerFlagKey("swap_enabled")).toEqual({ kind: "not_banner" });
  });

  it.each([
    ["no id", "promo_banner_"],
    ["a capital letter", "promo_banner_Ethena"],
    ["a hyphen", "promo_banner_ethena-2"],
    ["an id over 48 characters", `promo_banner_${"a".repeat(49)}`],
  ])("reports a banner flag with %s", (_, key) => {
    expect(parseBannerFlagKey(key)).toEqual({ kind: "invalid_name" });
  });
});
