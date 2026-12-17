/**
 * E2E spec: Home's total, its tab panels and the offline notice
 *
 * Covers:
 *  1. Home renders before balances land, the total shimmering, then a figure.
 *  2. Switching account mid-load shows only the new account's data.
 *  3. A failed balances read shows the Tokens panel while positions land: the
 *     total is partial, and its sheet says why.
 *  4. A failed collectibles read shows the Collectibles panel, which clears on
 *     the next poll.
 *  5. Going offline shows the notice, coming back clears it.
 *
 * testid index:
 *  - account-view                    views/Account/index.tsx
 *  - account-view-total-balance      HomeTotal (`data-look` carries the look)
 *  - balance-info-sheet / -got-it    HomeTotal/BalanceInfoSheet.tsx
 *  - home-tab-error-<TAB>            HomeTabErrorPanel
 *  - home-offline-notice             HomeOfflineNotice
 *
 * Execution: `yarn test:e2e homeTotal.test.ts` from repo root.
 */

import { BrowserContext, Page } from "@playwright/test";

import { test, expect } from "./test-fixtures";
import { loginToTestAccount, switchToMainnet } from "./helpers/login";
import { expectHomeReady } from "./helpers/network";
import {
  positionsFixture,
  stubAccountBalancesV2,
  stubAmplitudeFlags,
  stubBlendEarn,
  stubTokenPrices,
  TEST_ACCOUNT_PUBLIC_KEY,
} from "./helpers/stubs";

const makeXlmBalances = (total: string) => ({
  balances: {
    native: {
      token: { type: "native", code: "XLM" },
      total,
      available: total,
      sellingLiabilities: "0",
      buyingLiabilities: "0",
      minimumBalance: "1",
    },
  },
  isFunded: true,
  subentryCount: 0,
});

const total = (page: Page) => page.getByTestId("account-view-total-balance");

// The balances stubs here (delays, per-address totals, a failure) are v2 ones,
// and v1 is the default source, so pin v2 on.
const flags = (context: BrowserContext) =>
  stubAmplitudeFlags(context, {
    use_balances_v2: true,
    positions_enabled: true,
    earn_deposit: true,
    earn_withdraw: false,
  });

// ---------------------------------------------------------------------------
// 1. Home renders before balances land
// ---------------------------------------------------------------------------
test("Home renders before balances land, shimmering the total", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();
  await flags(context);
  await loginToTestAccount({ page, extensionId, context });

  // Registered after login, so it wins; the reload then loads Home afresh.
  await stubAccountBalancesV2(context, makeXlmBalances("1000"), {
    delayMs: 3000,
  });
  await page.reload();

  await expect(page.getByTestId("account-view")).toBeVisible();
  await expect(total(page)).toHaveAttribute("data-look", "loading");
  await expect(page.getByTestId("Loading")).toHaveCount(0);

  await expectHomeReady(page, 15000);
  await expect(total(page)).toContainText("$");
  await expect(page.getByTestId("asset-amount")).toHaveText("1,000");
});

// ---------------------------------------------------------------------------
// 2. Switching account mid-load
// ---------------------------------------------------------------------------
test("switching account mid-load shows only the new account's data", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();
  await flags(context);
  await loginToTestAccount({ page, extensionId, context });

  await stubAccountBalancesV2(
    context,
    (address) =>
      makeXlmBalances(address === TEST_ACCOUNT_PUBLIC_KEY ? "111" : "222"),
    {
      delayMs: (address) => (address === TEST_ACCOUNT_PUBLIC_KEY ? 4000 : 0),
    },
  );
  await page.reload();
  await expect(total(page)).toHaveAttribute("data-look", "loading");

  await page.getByTestId("account-view-account-name").click();
  await page.getByText("Account 2").click();

  const amount = page.getByTestId("asset-amount");
  await expect(amount).toHaveText("222");
  await expect(page.getByTestId("account-view-account-name")).toContainText(
    "Account 2",
  );

  // Account 1's read lands about now; it must not replace Account 2's figure.
  const seen: string[] = [];
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    seen.push((await amount.textContent()) ?? "");
    await page.waitForTimeout(250);
  }
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every((text) => text === "222")).toBe(true);
});

// ---------------------------------------------------------------------------
// 3. A failed balances read
// ---------------------------------------------------------------------------
test("a failed balances read shows the Tokens panel while positions land", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();
  await flags(context);
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: async () => {
      await stubTokenPrices(context);
      await stubBlendEarn(page, context, { positions: positionsFixture() });
    },
  });
  await switchToMainnet(page);

  await context.route("**/accounts/balances*", async (route) => {
    await route.fulfill({ status: 500, json: { error: "unavailable" } });
  });
  await page.reload();

  const panel = page.getByTestId("home-tab-error-tokens");
  await expect(panel).toBeVisible({ timeout: 30000 });
  await expect(panel.getByRole("link", { name: /Add token/ })).toHaveAttribute(
    "aria-disabled",
    "true",
  );

  // Positions priced, tokens not: the total is partial, and says why.
  await expect(total(page)).toHaveAttribute("data-look", "partial", {
    timeout: 30000,
  });
  await total(page).getByRole("button").click();
  await expect(page.getByTestId("balance-info-sheet")).toBeVisible();
  await expect(page.getByText("Your tokens couldn't be loaded.")).toBeVisible();

  await page.getByTestId("balance-info-got-it").click();
  await expect(page.getByTestId("balance-info-sheet")).toBeHidden();
});

// ---------------------------------------------------------------------------
// 4. A failed collectibles read recovers on the next poll
// ---------------------------------------------------------------------------
// The popup's collectibles read goes background (the stored contract list),
// then the backend's /collectibles, whose own failures come back as an empty
// list rather than an error. What fails a read is the background's answer
// carrying an `error`, so the test answers GET_COLLECTIBLES that way, from the
// popup's side of the message, until it is switched off.
const FAIL_COLLECTIBLES_KEY = "e2e-fail-collectibles";

const failCollectiblesWhileFlagged = (page: Page) =>
  page.addInitScript(
    ({ key, type }) => {
      const original = chrome.runtime.sendMessage.bind(chrome.runtime);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) =>
        message?.type === type && sessionStorage.getItem(key)
          ? Promise.resolve({ error: "unavailable", collectiblesList: [] })
          : // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (original as any)(message, ...rest);
    },
    { key: FAIL_COLLECTIBLES_KEY, type: "GET_COLLECTIBLES" },
  );

test("a failed collectibles read shows the Collectibles panel and recovers on the next poll", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();
  await flags(context);
  await failCollectiblesWhileFlagged(page);
  await loginToTestAccount({ page, extensionId, context });

  await page.evaluate(
    (key) => sessionStorage.setItem(key, "1"),
    FAIL_COLLECTIBLES_KEY,
  );
  await page.clock.install();
  await page.reload();
  await expectHomeReady(page, 30000);

  await page.getByTestId("account-tab-collectibles").click();
  await expect(page.getByTestId("home-tab-error-collectibles")).toBeVisible({
    timeout: 30000,
  });

  // Fixed; the next poll (every 15 s while Home is shown) picks it up.
  await page.evaluate(
    (key) => sessionStorage.removeItem(key),
    FAIL_COLLECTIBLES_KEY,
  );
  await page.clock.runFor(15000);

  await expect(page.getByTestId("home-tab-error-collectibles")).toBeHidden();
});

// ---------------------------------------------------------------------------
// 5. Offline and back
// ---------------------------------------------------------------------------
test("goes offline and back", async ({ page, extensionId, context }) => {
  test.slow();
  await flags(context);
  await loginToTestAccount({ page, extensionId, context });

  await expect(page.getByTestId("home-offline-notice")).toHaveCount(0);

  await context.setOffline(true);
  await expect(page.getByTestId("home-offline-notice")).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByTestId("home-offline-notice")).toBeHidden();
});
