/**
 * E2E spec: withdrawing from a position, and its limits on Positions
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
 *  3. Withdrawing a whole position: Max, then Review, whose transaction asks
 *     for 0.5% more so the interest accrued since the read comes out too.
 *     Only Review's Transaction details, decoded from that transaction,
 *     shows the larger figure; every other screen shows the position. Confirm
 *     signs and submits it, and Done returns Home.
 *  4. Liquidity that dropped under the amount before the Review tap: Review
 *     opens in its warning state, with nothing built and Confirm disabled,
 *     and Back to edit shows the new figure.
 *  5. The pool refusing the withdrawal at Review (Blend's #1207, its
 *     utilization cap) when a fresh read can't say why: the banner asks for
 *     a smaller amount, and Review stays closed.
 *  6. A submission the network rejects: back to the amount, which is kept,
 *     under "Transaction failed. Try again."
 *  7. A submission the pool refuses on liquidity after Confirm: the network
 *     only says the call trapped, so the pool's liquidity is read again, and
 *     it now covers less than the amount. Back to the amount, which is kept,
 *     under the liquidity sentence, with the fresh figure and the CTA
 *     disabled. The above-limit sentence waits for the first edit, which
 *     clears the banner: one message at a time.
 *  8. A token whose trustline was removed: the pool pays a withdrawal out to
 *     it, so the token screen's footer says to add USDC, under a disabled
 *     Withdraw. The line opens a prompt, whose link explains a trustline in
 *     place; its Add opens the add-token review: the token, the trustline
 *     it creates, the reserve (which explains the trustline in place too),
 *     the account, the fee, the token's contract, and the scan's banner.
 *     Cancel leaves it; the test never confirms, which would submit a
 *     changeTrust.
 *  9. The dev liquidity switch (dev builds only): Limited, picked on the
 *     Debug page, marks a token the pool could pay in full as limited. The
 *     switch lives in the page's memory, so the test moves between the Debug
 *     page and Home by the hash, which keeps the page.
 *
 * Paths: tab -> pool card -> pool screen -> a supplied token -> token screen.
 * Both screens are sheets over Home, so closing them needs no navigation.
 * Tests 3-7 then press the token screen's Withdraw, which opens the
 * withdrawal's own route.
 *
 * Stubs: the positions, pool catalog and earn options come from stubBlendEarn
 * (see earnPositions.test.ts for those routes). The liquidity reads are
 * simulations of the pool's `get_reserve` through /simulate-tx, which the
 * popup fetches itself, so stubBlendSimulateTx answers them on the PAGE,
 * after stubAllExternalApis, with the reserve each test gives. It answers the
 * withdrawal's own simulation, the pool's `submit`, too: with a prepared
 * envelope made from the posted transaction, or with the error a test gives,
 * and it records each one's requests. The signed withdrawal goes to the
 * shared stubBackendSubmitTx, except in tests 6 and 7, which override
 * /submit-tx.
 *
 * Balances: tests 1-7 and 9 serve XLM and the USDC trustline the position
 * pays out to (stubUsdcTrustline); without it, the token screen asks to add
 * USDC before it offers Withdraw. Test 8 keeps the shared stub's XLM alone,
 * and scans USDC as suspicious (stubScanAssetSuspicious).
 *
 * Login lands on Testnet; every test switches to Mainnet, the network the
 * fixture's pool is Earn's own on, as earnPositions.test.ts explains.
 * stubAmplitudeFlags pins `positions_enabled`, `earn_deposit` and
 * `earn_withdraw` on before login.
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
 *  - token-position-withdraw           AccountPositions/TokenPositionFooter.tsx
 *  - token-position-withdraw-line      AccountPositions/TokenPositionScreen.tsx
 *  - add-token-prompt(-trustline-link|-add)
 *                                      AddTokenPrompt
 *  - trustline-info-sheet              ReviewTransaction/components/TrustlineInfoSheet.tsx
 *  - ChangeTrustInternal__AddTrustline(__Title|__Code|__CreateTrustline|
 *    __Reserve|__Account|__Fee|__TokenAddress)
 *                                      manageAssets/ManageAssetRows/ChangeTrustInternal
 *  - blockaid-banner-change-trust      manageAssets/ManageAssetRows/ChangeTrustInternal
 *  - earn-pool-frozen-notice           earn/PoolFrozen (both screens)
 *  - withdraw-info-sheet-<KIND>        earn/WithdrawLiquidity (the sheet)
 *  - withdraw-info-sheet-total         earn/WithdrawLiquidity (the sheet)
 *  - withdraw-info-sheet-available     earn/WithdrawLiquidity (the sheet)
 *  - withdraw-info-sheet-action        earn/WithdrawLiquidity (Got it)
 *  - earn-withdraw-amount              earn/EarnWithdrawAmount
 *  - earn-withdraw-amount-btn-continue earn/EarnWithdrawAmount (Review)
 *  - earn-withdraw-amount-fail-banner  earn/EarnWithdrawAmount
 *  - earn-withdraw-amount-notice       earn/EarnWithdrawAmount
 *  - send-amount-amount-input          amount/AmountCard
 *  - SendAmountSetMax                  amount/PercentageButtons (Max)
 *  - earn-review                       earn/EarnReview (its summary)
 *  - earn-review-amount                earn/EarnReview
 *  - earn-review-position              earn/EarnReview
 *  - earn-review-details-btn           earn/EarnReview
 *  - earn-review-details-body          earn/EarnTransactionDetails
 *  - earn-review-details-close         earn/EarnTransactionDetails
 *  - earn-review-liquidity-alert       earn/EarnReview
 *  - earn-review-cancel                earn/EarnReview (Back to edit)
 *  - earn-review-confirm               earn/EarnReview
 *  - earn-withdraw-submit              earn/EarnWithdrawSubmit
 *  - earn-withdraw-submit-caption      earn/EarnWithdrawSubmit
 *  - earn-withdraw-submit-done         earn/EarnWithdrawSubmit
 *  - debug-withdraw-liquidity          views/Debug.tsx (the switch's card)
 *
 * Execution: `yarn test:e2e earnWithdraw.test.ts` from repo root.
 */

import { Page } from "@playwright/test";

import { PUBLIC_SACS } from "@shared/api/__tests__/fixtures/sac";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { NETWORKS } from "@shared/constants/stellar";

import { test, expect } from "./test-fixtures";
import { loginToTestAccount, switchToMainnet } from "./helpers/login";
import { expectHomeReady } from "./helpers/network";
import {
  BlendSubmitRequest,
  positionsFixture,
  ReserveFixture,
  stubAccountBalancesV2,
  stubAmplitudeFlags,
  stubBlendEarn,
  stubBlendSimulateTx,
  stubScanAssetSuspicious,
} from "./helpers/stubs";

const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;

const WITHDRAW_FLAGS = {
  positions_enabled: true,
  earn_deposit: true,
  earn_withdraw: true,
};

// Rates of exactly 1 (12 decimals), so supply and debt read as raw units.
const RATE = "1000000000000";
// The pool holds 102,801,000,002 units and has lent 99,999,990,000: that's
// 9,999,999 x 10,000, so Blend's utilization rounding comes out exact, at
// 100,000,000,000. Less its 2-unit slack, it can pay 2,801,000,000 units. The
// app offers 1,000,000 fewer (10 ppm of the debt, for the interest that
// lowers that every ledger): 2,800,000,000 units (280.0000000 USDC) can be
// withdrawn, under the fixture's 500.1223 USDC position.
const LIMITED_RESERVE: ReserveFixture = {
  bRate: RATE,
  bSupply: "102801000002",
  dRate: RATE,
  dSupply: "99999990000",
};
// Nothing lent: the pool can pay out all 10,000 USDC it holds, far more than
// the position.
const PLENTY_RESERVE: ReserveFixture = {
  bRate: RATE,
  bSupply: "100000000000",
  dRate: RATE,
  dSupply: "0",
};

// Blend's request type for taking collateral out (BlendRequestType in
// @shared/helpers/soroban/blend), the bucket the fixture's position is in.
const WITHDRAW_COLLATERAL = 3;
// Withdrawing everything asks for 0.5% more than the position, so the
// interest accrued since the read comes out too: ceil(5,001,223,000 x 1.005).
const WITHDRAW_ALL_REQUEST_AMOUNT = "5026229115";
// That request as a screen would show it, 502.6229115 USDC, cut to two
// decimals so it matches however many decimals the screen keeps.
const WITHDRAW_ALL_REQUEST_SHOWN = "502.62";

const LOWER_AMOUNT_BANNER =
  "The pool can't process this withdrawal right now. Please try again with a smaller amount.";
const LIQUIDITY_FAILURE_BANNER =
  "Transaction failed due to liquidity change, please try again with a smaller amount.";
const OVER_LIMIT_280 =
  "Only 280.00 USDC is available to withdraw right now. Please try a smaller amount.";

/** Home -> Positions -> the pool -> USDC's screen -> Withdraw. */
const openWithdraw = async (page: Page) => {
  await page.getByTestId("account-tab-positions").click();
  await page.getByTestId(`pool-card-${POOL_ID}`).click();
  await page.getByTestId("position-row-USDC").click();
  await page
    .getByTestId("token-position-footer")
    .getByTestId("token-position-withdraw")
    .click();
  const amountScreen = page.getByTestId("earn-withdraw-amount");
  // The screen's own read has landed.
  await expect(amountScreen.getByText("500.1223 USDC available")).toBeVisible();
  return amountScreen;
};

/** A test id inside whichever sheet is open. */
const inOpenSheet = (page: Page, testId: string) =>
  page.locator(`.SlideupModal.open [data-testid="${testId}"]`);

// The fixture's USDC: Circle's, whose SAC is PUBLIC_SACS.USDC.
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

const BENIGN_SCAN = {
  result_type: "Benign",
  malicious_score: "0.0",
  attack_types: {},
  chain: "stellar",
  address: "",
  metadata: { type: "" },
  fees: {},
  features: [],
  trading_limits: {},
  financial_stats: {},
};

/**
 * Balances with XLM and the USDC trustline the position pays out to, all of
 * its USDC deposited. Both balance endpoints, as the shared stub serves them.
 */
const stubUsdcTrustline = async (page: Page) => {
  const json = {
    balances: {
      native: {
        token: { type: "native", code: "XLM" },
        total: "10000.0000000",
        available: "10000.0000000",
        sellingLiabilities: "0",
        buyingLiabilities: "0",
        minimumBalance: "1",
        blockaidData: BENIGN_SCAN,
      },
      [`USDC:${USDC_ISSUER}`]: {
        token: {
          type: "credit_alphanum4",
          code: "USDC",
          issuer: { key: USDC_ISSUER },
        },
        total: "0",
        available: "0",
        sellingLiabilities: "0",
        buyingLiabilities: "0",
        limit: "922337203685.4775807",
        blockaidData: { ...BENIGN_SCAN, address: `USDC-${USDC_ISSUER}` },
      },
    },
    isFunded: true,
    subentryCount: 1,
    error: { horizon: null, soroban: null },
  };
  await page.route("**/account-balances/**", (route) =>
    route.fulfill({ json }),
  );
  await stubAccountBalancesV2(page, json);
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
      await stubUsdcTrustline(page);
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
      await stubUsdcTrustline(page);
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
    "You can still withdraw a portion of your existing deposits, subject to available liquidity.",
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

// ---------------------------------------------------------------------------
// 3. Withdrawing a whole position, from Max to Home
// ---------------------------------------------------------------------------
test("Withdraw everything from a token's position", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  let submits: BlendSubmitRequest[][] = [];
  await stubAmplitudeFlags(context, WITHDRAW_FLAGS);
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: async () => {
      await stubUsdcTrustline(page);
      await stubBlendEarn(page, context, { positions: positionsFixture() });
      ({ submits } = await stubBlendSimulateTx(page, {
        reserves: () => PLENTY_RESERVE,
        submit: "ok",
      }));
    },
  });
  await switchToMainnet(page);
  const amountScreen = await openWithdraw(page);

  await amountScreen.getByTestId("SendAmountSetMax").click();
  await expect(
    amountScreen.getByTestId("send-amount-amount-input"),
  ).toHaveValue("500.1223");
  await amountScreen.getByTestId("earn-withdraw-amount-btn-continue").click();

  const review = inOpenSheet(page, "earn-review");
  await expect(review).toContainText("You are withdrawing");
  await expect(review.getByTestId("earn-review-amount")).toContainText(
    "500.1223 USDC",
  );
  await expect(review.getByTestId("earn-review-position")).toContainText(
    "500.1223 → 0.00 USDC",
  );
  expect(submits).toEqual([
    [
      {
        address: PUBLIC_SACS.USDC,
        amount: WITHDRAW_ALL_REQUEST_AMOUNT,
        requestType: WITHDRAW_COLLATERAL,
      },
    ],
  ]);
  await expect(review).not.toContainText(WITHDRAW_ALL_REQUEST_SHOWN);

  // Only the transaction itself carries the larger figure.
  await review.getByTestId("earn-review-details-btn").click();
  await expect(inOpenSheet(page, "earn-review-details-body")).toContainText(
    WITHDRAW_ALL_REQUEST_AMOUNT,
  );
  await inOpenSheet(page, "earn-review-details-close").click();
  await expect(review).toBeVisible();

  await inOpenSheet(page, "earn-review-confirm").click();

  const submitScreen = page.getByTestId("earn-withdraw-submit");
  const done = submitScreen.getByTestId("earn-withdraw-submit-done");
  await expect(done).toBeVisible({ timeout: 30000 });
  await expect(submitScreen).toContainText("Withdraw complete");
  await expect(
    submitScreen.getByTestId("earn-withdraw-submit-caption"),
  ).toHaveText("Withdrew 500.1223 USDC from Fixed Pool");

  await done.click();
  await expectHomeReady(page);
});

// ---------------------------------------------------------------------------
// 4. Liquidity that dropped before the Review tap: the warning state
// ---------------------------------------------------------------------------
test("Review opens in its warning state when liquidity dropped", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  let reserve = PLENTY_RESERVE;
  let submits: BlendSubmitRequest[][] = [];
  await stubAmplitudeFlags(context, WITHDRAW_FLAGS);
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: async () => {
      await stubUsdcTrustline(page);
      await stubBlendEarn(page, context, { positions: positionsFixture() });
      ({ submits } = await stubBlendSimulateTx(page, {
        reserves: () => reserve,
        submit: "ok",
      }));
    },
  });
  await switchToMainnet(page);
  const amountScreen = await openWithdraw(page);
  const amountInput = amountScreen.getByTestId("send-amount-amount-input");

  await amountInput.fill("400");
  // Borrowers take more out before the tap reads the pool again.
  reserve = LIMITED_RESERVE;
  await amountScreen.getByTestId("earn-withdraw-amount-btn-continue").click();

  const alert = inOpenSheet(page, "earn-review-liquidity-alert");
  await expect(alert).toContainText("Available liquidity changed");
  await expect(alert).toContainText(
    "Only 280.00 USDC is available to withdraw right now. Please try a smaller amount.",
  );
  await expect(inOpenSheet(page, "earn-review-confirm")).toBeDisabled();
  // Nothing was built.
  expect(submits).toEqual([]);

  const backToEdit = inOpenSheet(page, "earn-review-cancel");
  await expect(backToEdit).toHaveText("Back to edit");
  await backToEdit.click();

  await expect(page.locator(".SlideupModal.open")).toHaveCount(0);
  await expect(amountScreen.getByText("280.00 USDC available")).toBeVisible();
  await expect(amountInput).toHaveValue("400");
});

// ---------------------------------------------------------------------------
// 5. The pool refusing a withdrawal at Review
// ---------------------------------------------------------------------------
test("the pool refusing a withdrawal at Review says why", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  let submits: BlendSubmitRequest[][] = [];
  await stubAmplitudeFlags(context, WITHDRAW_FLAGS);
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: async () => {
      await stubUsdcTrustline(page);
      await stubBlendEarn(page, context, { positions: positionsFixture() });
      ({ submits } = await stubBlendSimulateTx(page, {
        // Plenty for every read up to the tap's own; the read after the pool
        // refused fails, so nothing says liquidity dropped.
        reserves: () => (submits.length > 0 ? "fail" : PLENTY_RESERVE),
        submit: { error: "HostError: Error(Contract, #1207)" },
      }));
    },
  });
  await switchToMainnet(page);
  const amountScreen = await openWithdraw(page);

  await amountScreen.getByTestId("send-amount-amount-input").fill("400");
  await amountScreen.getByTestId("earn-withdraw-amount-btn-continue").click();

  await expect(
    amountScreen.getByTestId("earn-withdraw-amount-fail-banner"),
  ).toContainText(LOWER_AMOUNT_BANNER);
  expect(submits).toHaveLength(1);
  await expect(page.locator(".SlideupModal.open")).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// 6. A submission the network rejects
// ---------------------------------------------------------------------------
test("a failed submission returns to the amount with the amount kept", async ({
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
      await stubUsdcTrustline(page);
      await stubBlendEarn(page, context, { positions: positionsFixture() });
      await stubBlendSimulateTx(page, {
        reserves: () => PLENTY_RESERVE,
        submit: "ok",
      });
      // Registered after the shared stub, so it wins the match.
      await page.route("**/submit-tx**", (route) =>
        route.fulfill({
          status: 400,
          json: {
            extras: { result_codes: { transaction: "tx_failed" } },
          },
        }),
      );
    },
  });
  await switchToMainnet(page);
  const amountScreen = await openWithdraw(page);
  const amountInput = amountScreen.getByTestId("send-amount-amount-input");

  await amountInput.fill("100");
  await amountScreen.getByTestId("earn-withdraw-amount-btn-continue").click();
  await inOpenSheet(page, "earn-review-confirm").click();

  await expect(
    amountScreen.getByTestId("earn-withdraw-amount-fail-banner"),
  ).toContainText("Transaction failed. Try again.", { timeout: 30000 });
  await expect(amountInput).toHaveValue("100");
});

// ---------------------------------------------------------------------------
// 7. A liquidity failure after Confirm
// ---------------------------------------------------------------------------
test("a liquidity failure after Confirm keeps the amount and says why", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  let hasSubmitted = false;
  await stubAmplitudeFlags(context, WITHDRAW_FLAGS);
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: async () => {
      await stubUsdcTrustline(page);
      await stubBlendEarn(page, context, { positions: positionsFixture() });
      await stubBlendSimulateTx(page, {
        // Plenty for every read up to the Review tap's own; the read after
        // the network refused the withdrawal finds only 280.
        reserves: () => (hasSubmitted ? LIMITED_RESERVE : PLENTY_RESERVE),
        submit: "ok",
      });
      // Registered after the shared stub, so it wins the match. A failed
      // contract call: the network says only that it trapped.
      await page.route("**/submit-tx**", (route) => {
        hasSubmitted = true;
        return route.fulfill({
          status: 400,
          json: {
            extras: {
              result_codes: {
                transaction: "tx_failed",
                operations: ["function_trapped"],
              },
            },
          },
        });
      });
    },
  });
  await switchToMainnet(page);
  const amountScreen = await openWithdraw(page);
  const amountInput = amountScreen.getByTestId("send-amount-amount-input");
  const banner = amountScreen.getByTestId("earn-withdraw-amount-fail-banner");
  const cta = amountScreen.getByTestId("earn-withdraw-amount-btn-continue");

  await amountInput.fill("400");
  await cta.click();
  await inOpenSheet(page, "earn-review-confirm").click();

  await expect(banner).toContainText(LIQUIDITY_FAILURE_BANNER, {
    timeout: 30000,
  });
  await expect(amountInput).toHaveValue("400");
  await expect(amountScreen.getByText("280.00 USDC available")).toBeVisible();
  await expect(cta).toBeDisabled();
  // One message at a time: the card reads as limited, but the sentence about
  // the amount waits for an edit.
  await expect(
    amountScreen.getByTestId("earn-withdraw-amount-notice"),
  ).toHaveText("Withdrawals temporarily limited");
  await expect(amountScreen.getByText(OVER_LIMIT_280)).toHaveCount(0);

  await amountInput.fill("401");

  await expect(banner).toHaveCount(0);
  await expect(amountScreen.getByText(OVER_LIMIT_280)).toBeVisible();
  await expect(cta).toBeDisabled();
});

// ---------------------------------------------------------------------------
// 8. A token whose trustline was removed: the line, the prompt, and the
//    add-token review, left without confirming
// ---------------------------------------------------------------------------
test("a token without its trustline offers to add it", async ({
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
      // The shared balances: XLM alone, no USDC trustline.
      await stubBlendEarn(page, context, { positions: positionsFixture() });
      await stubBlendSimulateTx(page, { reserves: () => PLENTY_RESERVE });
      await stubScanAssetSuspicious(page);
    },
  });
  await switchToMainnet(page);

  await page.getByTestId("account-tab-positions").click();
  await page.getByTestId(`pool-card-${POOL_ID}`).click();
  await page.getByTestId("position-row-USDC").click();

  const footer = page.getByTestId("token-position-footer");
  const line = footer.getByTestId("token-position-withdraw-line");
  await expect(line).toHaveText("Add USDC to your wallet to withdraw it.");
  await expect(footer.getByTestId("token-position-withdraw")).toBeDisabled();
  await expect(footer.getByTestId("token-position-deposit")).toBeEnabled();

  // The prompt, and its link's explanation in its place.
  await line.click();
  const prompt = inOpenSheet(page, "add-token-prompt");
  await expect(prompt).toContainText("Add USDC to withdraw it");
  await expect(prompt).toContainText(
    "You need to add USDC to your wallet before you can withdraw it. This requires a 0.5 XLM reserve.",
  );
  await prompt.getByTestId("add-token-prompt-trustline-link").click();
  const promptExplanation = inOpenSheet(page, "trustline-info-sheet");
  await expect(promptExplanation).toContainText(
    "This will add a trustline to USDC",
  );
  await promptExplanation.getByRole("button", { name: "Got it" }).click();
  const add = prompt.getByTestId("add-token-prompt-add");
  await expect(add).toHaveText("Add USDC");
  await add.click();

  // The add-token review, with the scan's banner.
  const summary = inOpenSheet(page, "ChangeTrustInternal__AddTrustline");
  await expect(
    summary.getByTestId("ChangeTrustInternal__AddTrustline__Title"),
  ).toHaveText("Add token");
  await expect(
    summary.getByTestId("ChangeTrustInternal__AddTrustline__Code"),
  ).toHaveText("USDC");
  const createTrustline = summary.getByTestId(
    "ChangeTrustInternal__AddTrustline__CreateTrustline",
  );
  await expect(createTrustline).toContainText("Create trustline");
  await expect(createTrustline).toContainText("USDC");
  await expect(
    summary.getByTestId("ChangeTrustInternal__AddTrustline__Reserve"),
  ).toHaveText("0.5 XLM is required as a reserve");
  await expect(
    summary.getByTestId("ChangeTrustInternal__AddTrustline__Account"),
  ).toContainText("Account");
  await expect(
    summary.getByTestId("ChangeTrustInternal__AddTrustline__Fee"),
  ).toContainText("0.00001 XLM");
  const tokenAddress = summary.getByTestId(
    "ChangeTrustInternal__AddTrustline__TokenAddress",
  );
  await expect(tokenAddress).toContainText("Token address");
  await expect(tokenAddress).toContainText("CCW6…MI75");
  await expect(
    summary.getByTestId("blockaid-banner-change-trust"),
  ).toContainText("This token was flagged as suspicious");
  const review = page.locator(".SlideupModal.open");
  await expect(
    review.getByRole("button", { name: "Confirm anyway" }),
  ).toBeVisible();

  // The reserve explains the trustline in place of the review, and comes
  // back to it.
  await summary
    .getByTestId("ChangeTrustInternal__AddTrustline__Reserve")
    .click();
  const reviewExplanation = inOpenSheet(page, "trustline-info-sheet");
  await expect(reviewExplanation).toContainText(
    "This will add a trustline to USDC",
  );
  await expect(summary).toHaveCount(0);
  await reviewExplanation.getByRole("button", { name: "Got it" }).click();
  await expect(summary).toBeVisible();

  // Cancel, never Confirm: confirming would submit a changeTrust.
  await review.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".SlideupModal.open")).toHaveCount(0);
  await expect(page.getByTestId("token-position-screen")).toBeVisible();
  await expect(line).toHaveText("Add USDC to your wallet to withdraw it.");
  await expect(footer.getByTestId("token-position-withdraw")).toBeDisabled();
});

// ---------------------------------------------------------------------------
// 9. The dev liquidity switch: Limited, picked on the Debug page
// ---------------------------------------------------------------------------
test("the dev switch's Limited mode marks a token limited", async ({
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
      await stubUsdcTrustline(page);
      await stubBlendEarn(page, context, { positions: positionsFixture() });
      // The pool could pay the whole position: only the switch limits it.
      await stubBlendSimulateTx(page, { reserves: () => PLENTY_RESERVE });
    },
  });
  await switchToMainnet(page);

  // A hash change keeps the page, and with it the switch's mode.
  await page.evaluate(() => {
    window.location.hash = "#/debug";
  });
  const limited = page
    .getByTestId("debug-withdraw-liquidity")
    .getByRole("button", { name: "Limited", exact: true });
  await limited.click();
  await expect(limited).toHaveClass(/Button--primary/);

  // Home.
  await page.evaluate(() => {
    window.location.hash = "#/";
  });
  await page.getByTestId("account-tab-positions").click();
  await page.getByTestId(`pool-card-${POOL_ID}`).click();
  await page.getByTestId("position-row-USDC").click();

  await expect(
    page
      .getByTestId("token-position-footer")
      .getByTestId("token-position-withdraw-line"),
  ).toHaveText("Withdrawals temporarily limited");
});
