import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  FIXTURE_IMAGE_HOSTS,
  validPayload,
} from "@shared/helpers/promoBanner/fixtures";
import { ID_PATTERN } from "@shared/helpers/promoBanner/spec";
import { PromoBannerPayload } from "@shared/helpers/promoBanner/types";
import { ROUTES } from "popup/constants/routes";
import { Wrapper } from "popup/__testHelpers__";
import {
  checkBannerPayload,
  PromoBannerPreview,
} from "popup/views/Debug/PromoBannerPreview";

jest.mock("popup/constants/promoBanner", () => ({
  ...jest.requireActual("popup/constants/promoBanner"),
  PROMO_BANNER_IMAGE_HOSTS: ["banners.example.org"],
  PROMO_BANNER_MAX_PAYLOAD_BYTES: 4000,
}));

// The global mock returns keys verbatim. The size line needs its values.
jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values: Record<string, string | number> = {}) =>
      Object.entries(values).reduce(
        (text, [name, value]) => text.split(`{{${name}}}`).join(String(value)),
        key,
      ),
    i18n: { language: "en" },
  }),
}));

const samplePage = validPayload.page as NonNullable<PromoBannerPayload["page"]>;

const renderPreview = () =>
  render(
    <Wrapper state={{}} routes={[ROUTES.debug]}>
      <PromoBannerPreview />
    </Wrapper>,
  );

const paste = (id: string, payload: unknown) => {
  fireEvent.change(screen.getByTestId("promo-banner-preview-id"), {
    target: { value: id },
  });
  fireEvent.change(screen.getByTestId("promo-banner-preview-json"), {
    target: {
      value: typeof payload === "string" ? payload : JSON.stringify(payload),
    },
  });
};

describe("PromoBannerPreview", () => {
  it("uses the fixture's image host", () => {
    expect(FIXTURE_IMAGE_HOSTS).toEqual(["banners.example.org"]);
  });

  it("shows nothing until a payload is pasted", () => {
    renderPreview();
    expect(screen.queryByTestId("promo-banner-preview-errors")).toBeNull();
    expect(screen.queryByTestId("promo-banner-preview-valid")).toBeNull();
  });

  it("draws the card and the page from the sample payload", async () => {
    renderPreview();
    paste("ethena", validPayload);

    expect(screen.queryByTestId("promo-banner-preview-errors")).toBeNull();
    expect(
      screen.getByTestId("promo-banner-card-debug-preview"),
    ).toHaveTextContent(validPayload.card.title);

    await userEvent.click(
      screen.getByTestId("promo-banner-open-debug-preview"),
    );
    expect(
      screen.getByRole("heading", { name: samplePage.hero.title }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId("promo-banner-item")).toHaveLength(
      samplePage.items.length,
    );

    // Buttons do not leave the panel. It says what they would do.
    const button = samplePage.items[0].buttons[0];
    await userEvent.click(
      screen.getByTestId(`promo-banner-button-${button.id}`),
    );
    expect(screen.getByTestId("promo-banner-preview-action")).toHaveTextContent(
      button.id,
    );

    await userEvent.click(screen.getByTestId("promo-banner-page-close"));
    expect(screen.queryByTestId("promo-banner-preview-page")).toBeNull();
  });

  it("lists every failed path of a broken payload", () => {
    renderPreview();
    paste("ethena", {
      ...validPayload,
      card: { ...validPayload.card, title: "" },
      page: {
        ...samplePage,
        hero: {
          ...samplePage.hero,
          image_url: "https://evil.example.com/a.png",
        },
      },
      extra: true,
    });

    const errors = screen.getByTestId("promo-banner-preview-errors");
    expect(errors).toHaveTextContent("card.title:");
    expect(errors).toHaveTextContent("page.hero.image_url:");
    expect(errors).toHaveTextContent("extra:");
    expect(screen.queryByTestId("promo-banner-preview-valid")).toBeNull();
  });

  it("reports JSON that does not parse, and a bad id", () => {
    renderPreview();
    paste("Bad Id", "{ not json");
    const errors = screen.getByTestId("promo-banner-preview-errors");
    expect(errors).toHaveTextContent("JSON:");
    expect(errors).toHaveTextContent("flag name:");

    paste("Bad Id", validPayload);
    expect(screen.getByTestId("promo-banner-preview-errors")).toHaveTextContent(
      "flag name:",
    );
    expect(screen.queryByTestId("promo-banner-preview-valid")).toBeNull();
  });

  it("says when a newer schema version would be skipped", () => {
    renderPreview();
    paste("ethena", { ...validPayload, schema_version: 2 });
    expect(
      screen.getByTestId("promo-banner-preview-unsupported"),
    ).toBeInTheDocument();
  });

  it("shows the payload's size against the limit", () => {
    renderPreview();
    paste("ethena", JSON.stringify(validPayload, null, 4));
    // The size is of the payload without the editor's spacing.
    const size = new TextEncoder().encode(JSON.stringify(validPayload)).length;
    expect(screen.getByTestId("promo-banner-preview-size")).toHaveTextContent(
      `Payload size: ${size} of 4000 bytes`,
    );
  });

  it("lists, per language, the strings with no translation", () => {
    renderPreview();
    paste("ethena", {
      ...validPayload,
      translations: {
        pt: { [validPayload.card.title]: "Conheça a Ethena na Stellar" },
      },
    });

    const missing = screen.getByTestId("promo-banner-preview-missing-pt");
    expect(missing).toHaveTextContent(validPayload.card.subtitle as string);
    expect(missing).not.toHaveTextContent(validPayload.card.title);
    expect(
      screen.getByTestId("promo-banner-preview-language-en"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("promo-banner-preview-language-pt"),
    ).toBeInTheDocument();
  });
});

describe("checkBannerPayload", () => {
  it("draws a valid payload under the preview's own id", () => {
    const result = checkBannerPayload("ethena", JSON.stringify(validPayload));
    expect(result.status).toBe("valid");
    if (result.status === "valid") {
      expect(result.banner.id).toBe("debug-preview");
      // No flag can carry this id, so no live banner shares it.
      expect(ID_PATTERN.test(result.banner.id)).toBe(false);
    }
  });

  it("lists every English string the payload shows", () => {
    const result = checkBannerPayload("ethena", JSON.stringify(validPayload));
    if (result.status !== "valid") {
      throw new Error("expected a valid payload");
    }
    // The sample payload has a showcase page.
    const page = validPayload.page as unknown as {
      hero: { title: string };
      items: { title: string; buttons: { id: string; label: string }[] }[];
    };
    expect(result.englishTexts).toEqual(
      expect.arrayContaining([
        validPayload.card.title,
        validPayload.card.subtitle,
        page.hero.title,
        page.items[0].title,
        page.items[0].buttons[0].label,
      ]),
    );
    expect(new Set(result.englishTexts).size).toBe(result.englishTexts.length);
    // Ids, urls and colors are not text.
    expect(result.englishTexts).not.toContain(page.items[0].buttons[0].id);
  });

  it("is empty for blank input", () => {
    expect(checkBannerPayload("ethena", "  \n")).toEqual({ status: "empty" });
  });
});
