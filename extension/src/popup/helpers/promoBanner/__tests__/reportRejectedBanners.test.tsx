import React from "react";
import { render } from "@testing-library/react";
import * as Sentry from "@sentry/browser";

import { Wrapper } from "popup/__testHelpers__";
import { ROUTES } from "popup/constants/routes";
import {
  FIXTURE_IMAGE_HOSTS,
  validPayload,
} from "@shared/helpers/promoBanner/fixtures";
import {
  readBannerFlags,
  RejectedPromoBanner,
} from "popup/helpers/promoBanner/readBannerFlags";
import {
  reportRejectedBanner,
  resetRejectedBannerReports,
  useReportRejectedBanners,
} from "popup/helpers/promoBanner/reportRejectedBanners";

const scope = {
  setFingerprint: jest.fn(),
  setLevel: jest.fn(),
  setTag: jest.fn(),
  setExtras: jest.fn(),
};

jest.mock("@sentry/browser", () => ({
  ...jest.requireActual("@sentry/browser"),
  withScope: jest.fn(),
  captureMessage: jest.fn(),
  getClient: jest.fn(),
}));

const broken: RejectedPromoBanner = {
  flagKey: "promo_banner_ethena",
  bannerId: "ethena",
  schemaVersion: 1,
  errors: [
    "page.items[1].icon_url: host not allowed",
    'translations.pt["Swap to USD"]: matches no text in the payload',
  ],
};

const badName: RejectedPromoBanner = {
  flagKey: "promo_banner_Bad-Name",
  bannerId: null,
  schemaVersion: null,
  errors: ["flag name: must be promo_banner_ followed by an id"],
};

const Reporter = () => {
  useReportRejectedBanners();
  return null;
};

const renderReporter = (
  rejectedPromoBanners: RejectedPromoBanner[],
  isDataSharingAllowed = true,
) =>
  render(
    <Wrapper
      state={{
        settings: { isDataSharingAllowed },
        remoteConfig: { promoBanners: [], rejectedPromoBanners },
      }}
      routes={[ROUTES.account]}
    >
      <Reporter />
    </Wrapper>,
  );

describe("rejected banner reports", () => {
  beforeEach(() => {
    resetRejectedBannerReports();
    jest.clearAllMocks();
    (Sentry.withScope as jest.Mock).mockImplementation(
      (callback: (s: typeof scope) => void) => callback(scope),
    );
    (Sentry.getClient as jest.Mock).mockReturnValue({});
  });

  it("reports the banner, its schema version and every failed rule", () => {
    reportRejectedBanner(broken);

    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      "Promo banner payload rejected",
    );
    expect(scope.setExtras).toHaveBeenCalledWith({
      banner_id: "ethena",
      schema_version: 1,
      errors: broken.errors,
    });
    expect(scope.setTag).toHaveBeenCalledWith("banner_id", "ethena");
    expect(scope.setLevel).toHaveBeenCalledWith("error");
  });

  it("groups every report for a banner into one issue", () => {
    reportRejectedBanner(broken);
    resetRejectedBannerReports();
    reportRejectedBanner({ ...broken, errors: ["card.title: is required"] });

    const fingerprints = scope.setFingerprint.mock.calls.map(
      ([value]) => value,
    );
    expect(fingerprints).toEqual([
      ["promo-banner-payload-rejected", "ethena"],
      ["promo-banner-payload-rejected", "ethena"],
    ]);
  });

  it("reports a banner at most once per open", () => {
    reportRejectedBanner(broken);
    reportRejectedBanner(broken);
    reportRejectedBanner({ ...broken, errors: ["something else"] });
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
  });

  it("knows a badly named flag by its name", () => {
    reportRejectedBanner(badName);
    expect(scope.setFingerprint).toHaveBeenCalledWith([
      "promo-banner-payload-rejected",
      "promo_banner_Bad-Name",
    ]);
    expect(scope.setExtras).toHaveBeenCalledWith({
      banner_id: "promo_banner_Bad-Name",
      schema_version: null,
      errors: badName.errors,
    });
  });

  it("reports every rejected banner in the store, each on its own", () => {
    renderReporter([broken, badName]);
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(2);
  });

  it("sends nothing when data sharing is off", () => {
    renderReporter([broken], false);
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  it("sends nothing when no banner was rejected", () => {
    renderReporter([]);
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  it("waits for Sentry to start, then reports", () => {
    (Sentry.getClient as jest.Mock).mockReturnValue(undefined);
    reportRejectedBanner(broken);
    expect(Sentry.captureMessage).not.toHaveBeenCalled();

    (Sentry.getClient as jest.Mock).mockReturnValue({});
    reportRejectedBanner(broken);
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
  });

  it("reports what the flag reader rejected, and only the failed rules", () => {
    const brokenPayload = {
      ...validPayload,
      card: { ...validPayload.card, title: "" },
    };
    const { rejected } = readBannerFlags(
      {
        promo_banner_ethena: { value: "on", payload: brokenPayload },
        promo_banner_future: {
          value: "on",
          payload: { ...validPayload, schema_version: 99 },
        },
        promo_banner_off: { value: "off", payload: brokenPayload },
      },
      (value) => value === "on",
      FIXTURE_IMAGE_HOSTS,
    );

    rejected.forEach(reportRejectedBanner);

    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
    const [extras] = scope.setExtras.mock.calls[0];
    expect(Object.keys(extras).sort()).toEqual([
      "banner_id",
      "errors",
      "schema_version",
    ]);
    expect(extras.banner_id).toBe("ethena");
    expect(extras.errors.join()).toContain("card.title");
    expect(JSON.stringify(extras)).not.toContain(validPayload.card.subtitle);
  });
});
