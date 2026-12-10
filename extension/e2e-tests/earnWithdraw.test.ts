/**
 * E2E spec: withdrawal limits on Positions
 *
 * Covers:
 *  1. A token the pool can pay back only in part: its pool screen labels it
 *     "Limited withdrawals" in place of its APY, and its token screen's footer
 *     says "Withdrawals temporarily limited" under an enabled Deposit. The
 *     line opens a sheet that explains why, with the position's total and
 *     what can be withdrawn of it now; Got it only closes it. Each screen
 *     reads the token's liquidity once as it opens, and Home doesn't, since
 *     the pool isn't frozen.
 *  2. A frozen Earn pool with a limited token: Home reads it too, so the
 *     card's badge says Restricted in place of Frozen. The pool screen's
 *     restrictions alert takes the frozen notice's place over its disabled
 *     Deposit, and the token screen's alert, with its "View details" link,
 *     the footer line's. Both alerts open the restrictions sheet.
 *
 * Paths: tab -> pool card -> pool screen -> a supplied token -> token screen.
 * Both screens are sheets over Home, so closing them needs no navigation.
 *
 * Stubs: the positions, pool catalog and earn options come from stubBlendEarn
 * (see earnPositions.test.ts for those routes). The liquidity reads are
 * simulations of the pool's `get_reserve` through /simulate-tx, which the
 * popup fetches itself, so stubBlendSimulateTx answers them on the PAGE,
 * after stubAllExternalApis, with LIMITED_RESERVE for every token.
 *
 * Login lands on Testnet; both tests switch to Mainnet, the network the
 * fixture's pool is Earn's own on, as earnPositions.test.ts explains.
 * stubAmplitudeFlags pins `positions_enabled`, `earn_deposit` and
 * `earn_withdraw` on before login. These tests read the states; they never
 * press Withdraw.
 *
 * testid index:
 *  - account-tab-positions             AccountTabs/index.tsx
 *  - pool-card-<POOL_ID>               AccountPositions/PoolCard.tsx
 *  - pool-card-frozen-<POOL_ID>        AccountPositions/PoolCard.tsx
 *  - pool-card-restricted-<POOL_ID>    AccountPositions/PoolCard.tsx
 *  - pool-position-screen              AccountPositions/PoolPositionScreen.tsx
 *  - pool-position-deposit             AccountPositions/PoolPositionScreen.tsx
 *  - pool-position-restricted-alert(-title|-body)
 *                                      AccountPositions/PoolPositionScreen.tsx
 *  - position-row-<CODE>               AccountPositions/PoolPositionScreen.tsx
 *  - position-row-label-<CODE>         AccountPositions/PoolPositionScreen.tsx
 *  - position-apy-<CODE>               AccountPositions/PoolPositionScreen.tsx
 *  - token-position-screen             AccountPositions/TokenPositionScreen.tsx
 *  - token-position-restricted-alert(-title|-body|-link)
 *                                      AccountPositions/TokenPositionScreen.tsx
 *  - token-position-footer             AccountPositions/TokenPositionFooter.tsx
 *  - token-position-deposit            AccountPositions/TokenPositionFooter.tsx
 *  - token-position-withdraw-line      AccountPositions/TokenPositionScreen.tsx
 *  - earn-pool-frozen-notice           earn/PoolFrozen (both screens)
 *  - withdraw-info-sheet-<KIND>        earn/WithdrawLiquidity (the sheet)
 *  - withdraw-info-sheet-total         earn/WithdrawLiquidity (the sheet)
 *  - withdraw-info-sheet-available     earn/WithdrawLiquidity (the sheet)
 *  - withdraw-info-sheet-action        earn/WithdrawLiquidity (Got it)
 *
 * Execution: `yarn test:e2e earnWithdraw.test.ts` from repo root.
 */

import { PUBLIC_SACS } from "@shared/api/__tests__/fixtures/sac";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { NETWORKS } from "@shared/constants/stellar";

import { test, expect } from "./test-fixtures";
import { loginToTestAccount, switchToMainnet } from "./helpers/login";
import {
  positionsFixture,
  ReserveFixture,
  stubAmplitudeFlags,
  stubBlendEarn,
  stubBlendSimulateTx,
} from "./helpers/stubs";

const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;

const WITHDRAW_FLAGS = {
  positions_enabled: true,
  earn_deposit: true,
  earn_withdraw: true,
};

// Rates of exactly 1 (12 decimals), so supply and debt read as raw units.
const RATE = "1000000000000";
// The pool holds 102,800,000,002 units and has lent 99,999,990,000: that's
// 9,999,999 x 10,000, so Blend's utilization rounding comes out exact, at
// 100,000,000,000. Less its 2-unit slack, 2,800,000,000 units (280.0000000
// USDC) can be withdrawn, under the fixture's 500.1223 USDC position.
const LIMITED_RESERVE: ReserveFixture = {
  bRate: RATE,
  bSupply: "102800000002",
  dRate: RATE,
  dSupply: "99999990000",
};

// ---------------------------------------------------------------------------
// 1. A limited token: the pool screen's label, the token screen's line, and
//    the sheet that explains it
// ---------------------------------------------------------------------------
test("a limited token says so on its pool and token screens, and explains why", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  const reads: string[] = [];
  await stubAmplitudeFlags(context, WITHDRAW_FLAGS);
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: async () => {
      await stubBlendEarn(page, context, { positions: positionsFixture() });
      await stubBlendSimulateTx(page, {
        reserves: (assetId) => {
          reads.push(assetId);
          return LIMITED_RESERVE;
        },
      });
    },
  });
  await switchToMainnet(page);
  const openSheet = page.locator(
    '.SlideupModal.open [data-testid="withdraw-info-sheet-limited"]',
  );

  await page.getByTestId("account-tab-positions").click();
  await expect(page.getByTestId(`pool-card-${POOL_ID}`)).toBeVisible();
  await page.getByTestId(`pool-card-${POOL_ID}`).click();

  // The label takes the APY's place; a pool that isn't frozen has no alert.
  await expect(page.getByTestId("position-row-label-USDC")).toHaveText(
    "Limited withdrawals",
  );
  await expect(page.getByTestId("position-apy-USDC")).toHaveCount(0);
  await expect(page.getByTestId("pool-position-restricted-alert")).toHaveCount(
    0,
  );
  await expect(page.getByTestId("pool-position-deposit")).toBeEnabled();

  await page.getByTestId("position-row-USDC").click();
  const footer = page.getByTestId("token-position-footer");
  const line = footer.getByTestId("token-position-withdraw-line");
  await expect(line).toHaveText("Withdrawals temporarily limited");
  await expect(footer.getByTestId("token-position-deposit")).toBeEnabled();
  await expect(page.getByTestId("token-position-restricted-alert")).toHaveCount(
    0,
  );
  // One read as each screen opened, none from Home.
  expect(reads).toEqual([PUBLIC_SACS.USDC, PUBLIC_SACS.USDC]);

  await line.click();
  await expect(openSheet).toContainText("Why is my withdrawal limited?");
  await expect(openSheet).toContainText(
    "The pool is currently experiencing high borrowing demand, limiting how much you can withdraw.",
  );
  await expect(openSheet).toContainText(
    "Your remaining balance continues to earn interest. More funds become available as borrowers repay loans or new deposits are made.",
  );
  await expect(openSheet).toContainText("Total position");
  await expect(openSheet.getByTestId("withdraw-info-sheet-total")).toHaveText(
    "500.1223 USDC",
  );
  await expect(openSheet).toContainText("Available to withdraw");
  await expect(
    openSheet.getByTestId("withdraw-info-sheet-available"),
  ).toHaveText("280.00 USDC");

  const gotIt = openSheet.getByTestId("withdraw-info-sheet-action");
  await expect(gotIt).toHaveText("Got it");
  await gotIt.click();
  await expect(page.locator(".SlideupModal.open")).toHaveCount(0);
  await expect(page.getByTestId("token-position-screen")).toBeVisible();
});

// ---------------------------------------------------------------------------
// 2. A frozen Earn pool with a limited token: Restricted on the card, and
//    the restrictions alerts on both screens
// ---------------------------------------------------------------------------
test("a frozen Earn pool with a limited token reads Restricted on its card and screens", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  await stubAmplitudeFlags(context, WITHDRAW_FLAGS);
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: async () => {
      await stubBlendEarn(page, context, {
        positions: positionsFixture(),
        isPoolFrozen: true,
      });
      await stubBlendSimulateTx(page, { reserves: () => LIMITED_RESERVE });
    },
  });
  await switchToMainnet(page);
  // Both screens mount the sheet: act on the open one.
  const openSheet = page.locator(
    '.SlideupModal.open [data-testid="withdraw-info-sheet-restricted"]',
  );
  const openSheetAction = page.locator(
    '.SlideupModal.open [data-testid="withdraw-info-sheet-action"]',
  );

  await page.getByTestId("account-tab-positions").click();
  await expect(page.getByTestId(`pool-card-restricted-${POOL_ID}`)).toHaveText(
    "Restricted",
  );
  await expect(page.getByTestId(`pool-card-frozen-${POOL_ID}`)).toHaveCount(0);
  await page.getByTestId(`pool-card-${POOL_ID}`).click();

  const poolAlert = page.getByTestId("pool-position-restricted-alert");
  await expect(
    poolAlert.getByTestId("pool-position-restricted-alert-title"),
  ).toHaveText("Deposits and withdrawals restrictions");
  await expect(
    poolAlert.getByTestId("pool-position-restricted-alert-body"),
  ).toHaveText(
    "Deposits are temporarily unavailable. Withdrawals may be limited or unavailable for some tokens.",
  );
  await expect(page.getByTestId("position-row-label-USDC")).toHaveText(
    "Limited withdrawals",
  );
  await expect(page.getByTestId("pool-position-deposit")).toBeDisabled();
  await expect(page.getByTestId("earn-pool-frozen-notice")).toHaveCount(0);

  await poolAlert.click();
  await expect(openSheet).toContainText(
    "Why are deposits and withdrawals restricted?",
  );
  await expect(openSheet).toContainText(
    "This pool is currently frozen and isn't accepting new deposits.",
  );
  await expect(openSheet).toContainText(
    "You can still withdraw a portion of your existing deposits subject to available liquidity.",
  );
  await expect(openSheet.getByTestId("withdraw-info-sheet-total")).toHaveCount(
    0,
  );
  await openSheetAction.click();
  await expect(page.locator(".SlideupModal.open")).toHaveCount(0);
  await expect(page.getByTestId("pool-position-screen")).toBeVisible();

  await page.getByTestId("position-row-USDC").click();
  const tokenAlert = page.getByTestId("token-position-restricted-alert");
  await expect(
    tokenAlert.getByTestId("token-position-restricted-alert-title"),
  ).toHaveText("Deposits and withdrawals restrictions");
  await expect(
    tokenAlert.getByTestId("token-position-restricted-alert-body"),
  ).toContainText(
    "Deposits are temporarily unavailable. Only partial withdrawals are available.",
  );
  await expect(
    tokenAlert.getByTestId("token-position-restricted-alert-link"),
  ).toHaveText("View details");
  const footer = page.getByTestId("token-position-footer");
  await expect(footer.getByTestId("token-position-deposit")).toBeDisabled();
  await expect(footer.getByTestId("token-position-withdraw-line")).toHaveCount(
    0,
  );
  await expect(page.getByTestId("earn-pool-frozen-notice")).toHaveCount(0);

  await tokenAlert.click();
  await expect(openSheet).toContainText(
    "Why are deposits and withdrawals restricted?",
  );
  await openSheetAction.click();
  await expect(page.locator(".SlideupModal.open")).toHaveCount(0);
  await expect(page.getByTestId("token-position-screen")).toBeVisible();
});
