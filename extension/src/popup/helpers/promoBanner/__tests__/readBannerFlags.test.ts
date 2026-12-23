import {
  FIXTURE_IMAGE_HOSTS,
  validPayload,
} from "@shared/helpers/promoBanner/fixtures";
import {
  bannersForNetwork,
  readBannerFlags,
} from "popup/helpers/promoBanner/readBannerFlags";

const isOn = (value: string) => value === "on";
const read = (variants: Parameters<typeof readBannerFlags>[0]) =>
  readBannerFlags(variants, isOn, FIXTURE_IMAGE_HOSTS);

describe("readBannerFlags", () => {
  it("returns a valid banner with its id and defaults", () => {
    const { banners, rejected } = read({
      promo_banner_ethena: { value: "on", payload: validPayload },
    });
    expect(rejected).toEqual([]);
    expect(banners).toHaveLength(1);
    expect(banners[0].id).toBe("ethena");
    expect(banners[0].card.title).toBe(validPayload.card.title);
  });

  it("ignores flags that are not banners", () => {
    expect(
      read({ maintenance_banner: { value: "on", payload: validPayload } }),
    ).toEqual({ banners: [], rejected: [] });
  });

  it("ignores a banner flag that is switched off", () => {
    expect(
      read({
        promo_banner_ethena: { value: "off", payload: validPayload },
        promo_banner_Bad: { value: "off", payload: {} },
        promo_banner_other: { payload: validPayload },
      }),
    ).toEqual({ banners: [], rejected: [] });
  });

  it("rejects a broken payload and keeps the other banners", () => {
    const broken = {
      ...validPayload,
      card: { ...validPayload.card, title: "" },
      extra: true,
    };
    const { banners, rejected } = read({
      promo_banner_broken: { value: "on", payload: broken },
      promo_banner_ethena: { value: "on", payload: validPayload },
    });
    expect(banners.map((banner) => banner.id)).toEqual(["ethena"]);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].flagKey).toBe("promo_banner_broken");
    expect(rejected[0].bannerId).toBe("broken");
    expect(rejected[0].schemaVersion).toBe(1);
    expect(rejected[0].errors.length).toBeGreaterThanOrEqual(2);
    expect(rejected[0].errors.some((e) => e.startsWith("card.title: "))).toBe(
      true,
    );
  });

  it("reports a banner flag with a bad name", () => {
    const { banners, rejected } = read({
      "promo_banner_Bad-Name": { value: "on", payload: validPayload },
    });
    expect(banners).toEqual([]);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].bannerId).toBeNull();
    expect(rejected[0].errors[0]).toMatch(/^flag name: /);
  });

  it("drops a newer schema version without a trace", () => {
    expect(
      read({
        promo_banner_future: {
          value: "on",
          payload: { ...validPayload, schema_version: 2 },
        },
      }),
    ).toEqual({ banners: [], rejected: [] });
  });

  it("rejects a payload that is not an object", () => {
    const { rejected } = read({
      promo_banner_empty: { value: "on", payload: undefined },
    });
    expect(rejected).toHaveLength(1);
    expect(rejected[0].schemaVersion).toBeNull();
    expect(rejected[0].errors).toEqual(["must be an object"]);
  });
});

describe("bannersForNetwork", () => {
  const { banners } = read({
    promo_banner_b: { value: "on", payload: { ...validPayload, priority: 5 } },
    promo_banner_a: { value: "on", payload: { ...validPayload, priority: 5 } },
    promo_banner_top: {
      value: "on",
      payload: { ...validPayload, priority: 9 },
    },
    promo_banner_test: {
      value: "on",
      payload: { ...validPayload, priority: 99, networks: ["TESTNET"] },
    },
    promo_banner_default: {
      value: "on",
      payload: { ...validPayload, priority: undefined, networks: undefined },
    },
  });

  it("keeps the banners for the network, by priority then id", () => {
    expect(
      bannersForNetwork(banners, "PUBLIC").map((banner) => banner.id),
    ).toEqual(["top", "a", "b", "default"]);
    expect(
      bannersForNetwork(banners, "TESTNET").map((banner) => banner.id),
    ).toEqual(["test"]);
  });

  it("returns nothing on a network no banner names", () => {
    expect(bannersForNetwork(banners, "STANDALONE")).toEqual([]);
  });

  it("does not reorder the list it was given", () => {
    const before = banners.map((banner) => banner.id);
    bannersForNetwork(banners, "PUBLIC");
    expect(banners.map((banner) => banner.id)).toEqual(before);
  });
});
