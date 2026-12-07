import { Page } from "@playwright/test";

import { test, expect } from "./test-fixtures";
import { loginToTestAccount } from "./helpers/login";
import { stubPromoBannerVariants } from "./helpers/stubs";

// loginToTestAccount takes 20 to 40 s, longer than the default timeout.
test.describe.configure({ timeout: 120_000 });

// A banner with no images and no page, so the spec needs no allowed image
// host. loginToTestAccount ends on Testnet.
const makeBanner = (title: string, priority: number) => ({
  schema_version: 1,
  priority,
  networks: ["TESTNET"],
  dismissible: true,
  card: {
    title,
    subtitle: "A banner for the carousel test.",
    theme: { type: "color", background_color: "#070908", text: "light" },
  },
  action: { type: "url", url: "https://stellar.org/learn" },
});

const carouselParts = (page: Page) => ({
  track: page
    .getByTestId("promo-banner-carousel")
    .locator(".PromoBannerCarousel__track"),
  dots: page.getByTestId("promo-banner-dots").getByRole("button"),
  first: page.getByTestId("promo-banner-card-first"),
  second: page.getByTestId("promo-banner-card-second"),
});

test("Home banners swipe between cards and follow the dots", async ({
  page,
  extensionId,
  context,
}) => {
  await loginToTestAccount({ page, extensionId, context });

  await stubPromoBannerVariants(page, {
    first: makeBanner("First banner", 20),
    second: makeBanner("Second banner", 10),
  });

  const { track, dots, first, second } = carouselParts(page);

  await expect(dots).toHaveCount(2);
  await expect(first).toBeInViewport({ ratio: 0.9 });
  await expect(second).not.toBeInViewport();
  await expect(dots.nth(0)).toHaveAttribute("aria-current", "true");

  // Swipe one card to the left.
  const box = await track.boundingBox();
  expect(box).not.toBeNull();
  await track.hover();
  await page.mouse.wheel(box!.width, 0);

  await expect(second).toBeInViewport({ ratio: 0.9 });
  await expect(first).not.toBeInViewport();
  await expect(dots.nth(1)).toHaveAttribute("aria-current", "true");
  await expect(dots.nth(0)).toHaveAttribute("aria-current", "false");

  // The first dot brings the first card back.
  await dots.nth(0).click();

  await expect(first).toBeInViewport({ ratio: 0.9 });
  await expect(second).not.toBeInViewport();
  await expect(dots.nth(0)).toHaveAttribute("aria-current", "true");
});

test("A single Home banner shows a card with no dots", async ({
  page,
  extensionId,
  context,
}) => {
  await loginToTestAccount({ page, extensionId, context });

  await stubPromoBannerVariants(page, {
    first: makeBanner("First banner", 20),
  });

  await expect(page.getByTestId("promo-banner-card-first")).toBeVisible();
  await expect(page.getByText("First banner")).toBeVisible();
  await expect(page.getByTestId("promo-banner-dots")).toHaveCount(0);
});
