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
    subtitle: "A banner for the Home slot test.",
    theme: { type: "color", background_color: "#070908", text: "light" },
  },
  action: { type: "url", url: "https://stellar.org/learn" },
});

test("Home shows the banner with the highest priority, then the next once it is closed", async ({
  page,
  extensionId,
  context,
}) => {
  await loginToTestAccount({ page, extensionId, context });

  await stubPromoBannerVariants(page, {
    first: makeBanner("First banner", 20),
    second: makeBanner("Second banner", 10),
  });

  const first = page.getByTestId("promo-banner-card-first");
  const second = page.getByTestId("promo-banner-card-second");

  await expect(first).toBeVisible();
  await expect(second).toHaveCount(0);

  await page.getByTestId("promo-banner-dismiss-first").click();

  await expect(second).toBeVisible();
  await expect(first).toHaveCount(0);
});

test("A single Home banner shows a card", async ({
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
});
