import StellarHDWallet from "stellar-hd-wallet";
import { Page, BrowserContext } from "@playwright/test";
import { expect } from "../test-fixtures";
import { stubAllExternalApis } from "./stubs";
import { expectHomeReady, switchNetwork } from "./network";

const { generateMnemonic } = StellarHDWallet;

export const PASSWORD = "My-password123";

/**
 * Creates a new wallet and logs into the extension on Testnet.
 */
export const login = async ({
  page,
  extensionId,
}: {
  page: Page;
  extensionId: string;
}) => {
  await page.goto(`chrome-extension://${extensionId}/index.html`);
  await page.getByText("Import wallet").click();

  await expect(page.getByText("Create a Password")).toBeVisible();

  await page.locator("#new-password-input").fill("My-password123");
  await page.locator("#confirm-password-input").fill("My-password123");
  await page.locator("#termsOfUse-input").check({ force: true });
  await page.getByText("Confirm").click();

  await expect(
    page.getByText("Import wallet from recovery phrase"),
  ).toBeVisible();
  await expect(
    page.getByText("You can also paste the phrase in the first box."),
  ).toBeVisible();

  const TEST_WORDS = generateMnemonic({ entropyBits: 128 }).split(" ");

  for (let i = 1; i <= TEST_WORDS.length; i++) {
    await page.locator(`#MnemonicPhrase-${i}`).fill(TEST_WORDS[i - 1]);
  }

  await page.getByRole("button", { name: "Import" }).click();

  await expect(page.getByText("You’re all set!")).toBeVisible({
    timeout: 20000,
  });

  await page.goto(`chrome-extension://${extensionId}/index.html#/`);
  await expect(page.getByTestId("account-chip")).toBeVisible({
    timeout: 10000,
  });
  // Home shows once the account is known; let its sections land before
  // switchNetwork opens the account sheet, which reads the same accounts.
  await expectHomeReady(page, 10000);
  // Register the balances-response listener BEFORE the network-selection
  // clicks: clicking "Test Net" starts the request, and a context-routed v2
  // stub can respond before a later-registered waitForEvent exists, leaving
  // this helper blocked forever. Matches both the v1 GET (/account-balances/)
  // and the v2 POST (/accounts/balances); v2 is fetched from the background
  // service worker, whose responses only surface on the context, not the page.
  const balancesPromise = page
    .context()
    .waitForEvent(
      "response",
      (response) =>
        (response.url().includes("/account-balances/") ||
          response.url().includes("/accounts/balances")) &&
        response.url().includes("network=TESTNET"),
    );

  await switchNetwork(page, "Testnet");

  // Wait for the balances API call to complete
  await balancesPromise;

  await expectHomeReady(page, 10000);
};

/**
 * Logs in using `login()` and funds the account via Friendbot.
 */
export const loginAndFund = async ({
  page,
  extensionId,
}: {
  page: Page;
  extensionId: string;
}) => {
  await login({ page, extensionId });

  await expect(page.getByTestId("not-funded")).toBeVisible({
    timeout: 10000,
  });

  await page.getByRole("button", { name: "Fund with Friendbot" }).click();

  await expect(page.getByTestId("account-assets")).toBeVisible({
    timeout: 30000,
  });
};

/**
 * Logs into a deterministic test account, optionally stubbing external APIs.
 *
 * @param stubOverrides - Optional function to add custom stub routes after `stubAllExternalApis` runs.
 * @param isIntegrationMode - Set true to skip all stubbing for integration tests.
 */
export const loginToTestAccount = async ({
  page,
  extensionId,
  context,
  stubOverrides,
  isIntegrationMode = false,
}: {
  page: Page;
  extensionId: string;
  context: BrowserContext;
  stubOverrides?: () => Promise<void>;
  isIntegrationMode?: boolean;
}) => {
  await page.goto(`chrome-extension://${extensionId}/index.html`);
  if (context && !isIntegrationMode) {
    // Wait for any background activity to complete
    await stubAllExternalApis(page, context);
    if (stubOverrides) {
      await stubOverrides();
    }
  }
  await page.getByText("Import wallet").click();

  await page.locator("#new-password-input").fill("My-password123");
  await page.locator("#confirm-password-input").fill("My-password123");
  await page.locator("#termsOfUse-input").check({ force: true });
  await page.getByText("Confirm").click();

  // GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY

  const TEST_ACCOUNT_WORDS = [
    "card",
    "whip",
    "erosion",
    "fatal",
    "reunion",
    "foil",
    "doctor",
    "embark",
    "plug",
    "note",
    "thank",
    "company",
  ];

  for (let i = 1; i <= TEST_ACCOUNT_WORDS.length; i++) {
    await page.locator(`#MnemonicPhrase-${i}`).fill(TEST_ACCOUNT_WORDS[i - 1]);
  }

  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByText("You’re all set!")).toBeVisible({
    timeout: 20000,
  });

  await page.goto(`chrome-extension://${extensionId}/index.html#/`);
  await expect(page.getByTestId("account-chip")).toBeVisible({
    timeout: 50000,
  });
  // Home shows once the account is known; let its sections land before
  // switchNetwork opens the account sheet, which reads the same accounts.
  await expectHomeReady(page, 50000);
  await switchNetwork(page, "Testnet");
  await expectHomeReady(page, 30000);
};

export const switchToMainnet = async (page: Page) => {
  await switchNetwork(page, "Mainnet");
  // Nothing in the header names the active network any more, so Home coming
  // back is the observable signal that the switch landed.
  await expectHomeReady(page, 30000);
};
