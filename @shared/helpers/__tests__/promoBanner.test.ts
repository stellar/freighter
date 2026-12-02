import fs from "fs";
import { Schema, Validator } from "jsonschema";
import path from "path";

import {
  fixtureCases,
  FIXTURE_IMAGE_HOSTS,
  validPayload,
} from "../promoBanner/fixtures";
import { payloadJsonSchema } from "../promoBanner/jsonSchema";
import {
  parseBannerFlagKey,
  validateBannerPayload,
} from "../promoBanner/validate";

const options = { allowedImageHosts: FIXTURE_IMAGE_HOSTS };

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

// The JSON Schema is for checking a payload outside the wallet. It can
// express every rule except the ones that compare parts of the payload with
// each other or with the allowed image hosts.
describe("promoBannerPayload.v1.schema.json", () => {
  const file = path.join(
    __dirname,
    "../promoBanner/promoBannerPayload.v1.schema.json",
  );
  const generated = payloadJsonSchema();

  // See jsonSchema.ts for how to regenerate the file.
  it("is what jsonSchema.ts generates", () => {
    if (process.env.UPDATE_BANNER_SCHEMA) {
      fs.writeFileSync(file, `${JSON.stringify(generated, null, 2)}\n`);
    }

    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual(generated);
  });

  it.each(fixtureCases)("$name", ({ payload, expected, validatorOnly }) => {
    const validator = new Validator();
    const accepted = validator.validate(payload, generated as Schema).valid;

    expect(accepted).toBe(expected === "valid" || validatorOnly === true);
  });
});
