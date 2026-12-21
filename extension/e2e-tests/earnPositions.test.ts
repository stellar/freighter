/**
 * E2E spec: Home's Positions tab
 *
 * Covers:
 *  1. Empty state: the projection card, and Start Earning -> Earn, carrying
 *     `?source=positions_empty`. A dropped or wrong `source` fails silently
 *     (falls back to "home"), so the resulting URL is the cheapest guard.
 *  2. A pool card opens the pool's position screen, and its back arrow
 *     returns to the tab.
 *  3. The Deposit pill under the cards enters Earn with `?source=positions_pill`.
 *  4. A pool Freighter doesn't support lists beside Earn's own, but its pool
 *     screen has no Deposit, and its token screen neither Deposit nor tabs.
 *  5. Position details' pinned Deposit enters Earn with `?source=pool_card`.
 *  6. A supplied token opens its position screen: deposits and earnings, the
 *     Activity list decoded from History's Blend calls, and the Overview tab's
 *     link to the pool's contract on Stellar Expert.
 *  7. Deposit from a token's position lands on the amount screen prefilled
 *     with that token.
 *  8. A frozen pool: the card's Frozen badge, the pool screen's notice, and
 *     the token screen's notice pinned above its disabled Deposit, the notices
 *     opening the "Why can't I deposit?" sheet, whose Got it only closes it.
 *     The Deposit button under the cards and Home's Earn tile open "Deposits
 *     temporarily limited" instead of Earn.
 *  9. The tab stays hidden while its `positions_enabled` flag is off.
 * 10. A long pool name leaves the popup at its width: the card cuts the name
 *     short, and the pool screen wraps it.
 *
 * Paths: tab -> pool card -> pool screen -> a supplied token -> token screen.
 * Both screens are sheets over Home, so closing them needs no navigation.
 *
 * Stub URL shapes, all on the CONTEXT (see stubBlendEarn's own comment in
 * stubs.ts for the full rationale — the Blend ones are backend-v2 endpoints
 * the background service worker fetches, not the popup):
 *  - positions:    "**\/accounts/positions**" — registered by stubBlendEarn
 *    with real figures below. A baseline, position-less version of this same
 *    route is registered for every suite by stubAllExternalApis (via
 *    stubAccountPositions), since Home requests positions on every load while
 *    `positions_enabled` is on; stubBlendEarn registers the route again,
 *    later, so it wins the match wherever a test opts in through
 *    loginToTestAccount's stubOverrides.
 *  - earn options: "**\/protocols/blend/earn-options**" — prices the empty
 *    state's "Earn up to" projection.
 *  - pool catalog: "**\/protocols/blend/pools**" — the token screen's Deposit
 *    prefills the flow from it, and its status marks the pool frozen.
 *  - history:      "/account-history/" — stubAccountHistoryWith, with
 *    blendActivityHistory's Blend `submit` envelopes for the Activity list.
 *
 * Asset ids in positionsFixture are the REAL mainnet SACs, same discipline
 * stubBlendEarn documents: the client recognises XLM only by its SAC, and
 * matches a withdrawal's transfer to its token by the SAC it derives.
 *
 * Login lands on Testnet, but every test that opens the tab switches to
 * Mainnet, the network the fixture's ids belong to. Positions list every pool
 * the account supplies tokens to, but Earn's own pool, its offers and catalog,
 * and so Deposit, belong to the network's supported pool
 * (@shared/constants/blend): on Testnet the fixture's pool would list as a
 * pool Freighter doesn't support. The Activity test also needs Mainnet for the
 * withdrawal amount History reports, matched by the token's SAC on the
 * current network. The tab needs the `positions_enabled` flag and its deposit
 * entry points the `earn_deposit` flag; stubAmplitudeFlags pins each test's
 * values before login. `earn_withdraw` stays off: earnWithdraw.test.ts covers
 * Withdraw.
 *
 * testid index:
 *  - account-tab-positions            AccountTabs/index.tsx
 *  - account-positions-empty          AccountPositions/EmptyState.tsx
 *  - account-positions-projection     AccountPositions/EmptyState.tsx
 *  - account-positions-start-earning  AccountPositions/EmptyState.tsx
 *  - pool-card-<POOL_ID>              AccountPositions/PoolCard.tsx
 *  - pool-card-frozen-<POOL_ID>       AccountPositions/PoolCard.tsx
 *  - earn-pool-frozen-notice          earn/PoolFrozen (both screens)
 *  - earn-pool-frozen-sheet(-action)  earn/PoolFrozen (the sheet)
 *  - nav-link-earn                    AccountHeader/index.tsx
 *  - token-position-footer            AccountPositions/TokenPositionFooter.tsx
 *  - positions-deposit-btn            AccountPositions/index.tsx
 *  - pool-position-screen             AccountPositions/PoolPositionScreen.tsx
 *  - pool-position-total              AccountPositions/PoolPositionScreen.tsx
 *  - pool-position-deposit            AccountPositions/PoolPositionScreen.tsx
 *  - position-tabs                    AccountPositions/PositionTabs.tsx
 *  - position-row-<CODE>              AccountPositions/PoolPositionScreen.tsx
 *  - token-position-screen            AccountPositions/TokenPositionScreen.tsx
 *  - token-position-deposit           AccountPositions/TokenPositionFooter.tsx
 *  - token-position-overview          AccountPositions/TokenPositionScreen.tsx
 *  - token-position-explorer-link     AccountPositions/TokenPositionScreen.tsx
 *  - earn-position-deposit-usd-<CODE> AccountPositions/TokenPositionScreen.tsx
 *  - position-tab-<TAB>               AccountPositions/PositionTabs.tsx
 *  - position-activity(-row)          earn/PositionActivity/index.tsx
 *  - BackButton                       basics/buttons/BackButton (both screens)
 *  - earn-pool-card                   EarnAmount/PoolCard.tsx
 *  - send-amount-edit-dest-asset      amount/AmountCard/index.tsx (shared with
 *    Send/Swap, whose specs read the selected token from it too)
 *  - earn                             views/Earn/index.tsx (root)
 *
 * Execution: `yarn test:e2e earnPositions.test.ts` from repo root.
 */

import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { NETWORKS } from "@shared/constants/stellar";
import { Networks } from "stellar-sdk";

import { test, expect } from "./test-fixtures";
import { loginToTestAccount, switchToMainnet } from "./helpers/login";
import {
  blendActivityHistory,
  OTHER_BLEND_POOL_ID,
  positionsFixture,
  stubAccountHistoryWith,
  stubHorizonTransactionsFor,
  stubBlendEarn,
  stubAmplitudeFlags,
} from "./helpers/stubs";

const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;

// ---------------------------------------------------------------------------
// 1. Empty state -> Start Earning -> Earn, carrying its analytics source
// ---------------------------------------------------------------------------
test("Positions tab shows the empty state and enters Earn", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  await stubAmplitudeFlags(context, {
    positions_enabled: true,
    earn_deposit: true,
    earn_withdraw: false,
  });
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: () => stubBlendEarn(page, context),
  });
  // On the network the stubs' pool belongs to: earn options keep only that
  // network's supported pool, and the projection is priced from them.
  await switchToMainnet(page);

  await page.getByTestId("account-tab-positions").click();
  await expect(page.getByTestId("account-positions-empty")).toBeVisible();
  await expect(page.getByTestId("account-positions-projection")).toBeVisible();

  await page.getByTestId("account-positions-start-earning").click();
  await expect(page.getByTestId("earn")).toBeVisible();

  // The one thing this test exists to pin down: the empty state's CTA must
  // carry EARN_SOURCE.POSITIONS_EMPTY, not silently drop to the "home"
  // fallback getEarnSourceFromSearch uses for an absent or unrecognised value.
  await expect(page).toHaveURL(/source=positions_empty/);
});

// ---------------------------------------------------------------------------
// 2. A pool card opens the pool's screen; back returns to the tab
// ---------------------------------------------------------------------------
test("a pool card opens its position screen", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();
  // Deposit off: the tab's deposit entries must stay hidden.
  await stubAmplitudeFlags(context, {
    positions_enabled: true,
    earn_deposit: false,
    earn_withdraw: false,
  });

  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: () =>
      stubBlendEarn(page, context, { positions: positionsFixture() }),
  });
  // On the network the fixture's pool belongs to, where it is Earn's own.
  await switchToMainnet(page);

  await page.getByTestId("account-tab-positions").click();
  await expect(page.getByTestId(`pool-card-${POOL_ID}`)).toBeVisible();
  await expect(page.getByTestId("positions-deposit-btn")).toHaveCount(0);
  await page.getByTestId(`pool-card-${POOL_ID}`).click();

  const screen = page.getByTestId("pool-position-screen");
  await expect(screen).toBeVisible();
  await expect(page.getByTestId("pool-position-total")).toHaveText("$500.12");
  await expect(page.getByTestId("position-row-USDC")).toBeVisible();

  await page.getByTestId("BackButton").click();
  await expect(screen).toBeHidden();
  await expect(page.getByTestId(`pool-card-${POOL_ID}`)).toBeVisible();
});

// ---------------------------------------------------------------------------
// 3. The Deposit pill under the cards enters Earn with its own source
// ---------------------------------------------------------------------------
test("the Deposit pill enters Earn with its source", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  await stubAmplitudeFlags(context, {
    positions_enabled: true,
    earn_deposit: true,
    earn_withdraw: false,
  });
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: () =>
      stubBlendEarn(page, context, { positions: positionsFixture() }),
  });
  // On the network the fixture's pool belongs to, where it is Earn's own.
  await switchToMainnet(page);

  await page.getByTestId("account-tab-positions").click();
  await page.getByTestId("positions-deposit-btn").click();

  await expect(page.getByTestId("earn")).toBeVisible();
  await expect(page).toHaveURL(/source=positions_pill/);
});

// ---------------------------------------------------------------------------
// 4. A pool Freighter doesn't support: listed, but no Deposit and no tabs
// ---------------------------------------------------------------------------
test("a pool Varial doesn't take deposits into shows without Deposit or tabs", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  await stubAmplitudeFlags(context, {
    positions_enabled: true,
    earn_deposit: true,
    earn_withdraw: false,
  });
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: () =>
      stubBlendEarn(page, context, {
        positions: positionsFixture({ withOtherPool: true }),
      }),
  });
  // On the network the fixture's pools belong to, where the first is Earn's
  // own and the other isn't.
  await switchToMainnet(page);

  await page.getByTestId("account-tab-positions").click();
  await expect(page.getByTestId(`pool-card-${POOL_ID}`)).toBeVisible();
  await page.getByTestId(`pool-card-${OTHER_BLEND_POOL_ID}`).click();

  await expect(page.getByTestId("pool-position-screen")).toBeVisible();
  await expect(page.getByTestId("pool-position-deposit")).toHaveCount(0);

  await page.getByTestId("position-row-USDC").click();
  await expect(page.getByTestId("token-position-screen")).toBeVisible();
  await expect(
    page.getByTestId("earn-position-deposit-usd-USDC"),
  ).toBeVisible();
  await expect(page.getByTestId("position-tabs")).toHaveCount(0);
  await expect(page.getByTestId("token-position-deposit")).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// 5. Position details' Deposit enters Earn with its own source
// ---------------------------------------------------------------------------
test("Position details' Deposit enters Earn with its source", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  await stubAmplitudeFlags(context, {
    positions_enabled: true,
    earn_deposit: true,
    earn_withdraw: false,
  });
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: () =>
      stubBlendEarn(page, context, { positions: positionsFixture() }),
  });
  // On the network the fixture's pool belongs to, where it is Earn's own.
  await switchToMainnet(page);

  await page.getByTestId("account-tab-positions").click();
  await page.getByTestId(`pool-card-${POOL_ID}`).click();
  await page.getByTestId("pool-position-deposit").click();

  await expect(page.getByTestId("earn")).toBeVisible();
  await expect(page).toHaveURL(/source=pool_card/);
});

// ---------------------------------------------------------------------------
// 6. A supplied token's screen: figures, Activity, and the Overview links
// ---------------------------------------------------------------------------
test("a supplied token shows its position, activity and pool links", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();
  // Deposit off: the tab's deposit entries must stay hidden.
  await stubAmplitudeFlags(context, {
    positions_enabled: true,
    earn_deposit: false,
    earn_withdraw: false,
  });

  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: async () => {
      const history = blendActivityHistory({
        networkPassphrase: Networks.PUBLIC,
        events: [
          {
            id: "2",
            type: "withdraw",
            assetCode: "USDC",
            amount: "120",
            createdAt: "2026-10-02T09:12:00Z",
          },
          {
            id: "1",
            type: "deposit",
            assetCode: "USDC",
            amount: "620",
            createdAt: "2026-08-28T14:33:00Z",
          },
        ],
      });
      await stubAccountHistoryWith(page, context, history);
      // A row's details sheet asks Horizon by hash only when History's copy
      // has no readable fee; answer that with the same transaction too.
      await stubHorizonTransactionsFor(page, history);
      // Last, as it reloads the popup once every route is in place.
      await stubBlendEarn(page, context, { positions: positionsFixture() });
    },
  });
  // On the network the fixture's ids belong to: a withdrawal's amount is the
  // transfer History reports, matched by its token's SAC on this network.
  await switchToMainnet(page);

  await page.getByTestId("account-tab-positions").click();
  await page.getByTestId(`pool-card-${POOL_ID}`).click();
  // The pool's screen sums every token; a token's screen is named for it.
  const headerTitle = (text: string) =>
    page.getByTestId("AppHeaderPageTitle").filter({ hasText: text });
  await expect(headerTitle("Position details")).toBeVisible();
  await page.getByTestId("position-row-USDC").click();

  await expect(page.getByTestId("token-position-screen")).toBeVisible();
  await expect(page.getByTestId("token-position-deposit")).toHaveCount(0);
  await expect(headerTitle("USDC position")).toBeVisible();
  // Principal: the balance less the interest it earned ($500.12 - $0.12).
  await expect(page.getByTestId("earn-position-deposit-usd-USDC")).toHaveText(
    "$500.00",
  );

  // Newest first, as History is.
  const rows = page.getByTestId("position-activity-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Withdraw");
  await expect(rows.nth(0)).toContainText("-120.00 USDC");
  await expect(rows.nth(1)).toContainText("Deposit");
  await expect(rows.nth(1)).toContainText("+620.00 USDC");

  // A withdrawal opens its details, unsigned: the title says which way.
  await rows.nth(0).click();
  const withdrawal = page.getByTestId("earn-withdraw-details");
  await expect(withdrawal).toContainText("Withdrew USDC");
  await expect(page.getByTestId("earn-withdraw-details-amount")).toHaveText(
    "120.00 USDC",
  );
  await expect(page.getByTestId("earn-withdraw-details-fee")).toHaveText(
    "0.00001 XLM",
  );
  // Its full breakdown comes from the envelope in History's copy.
  await page.getByTestId("earn-withdraw-details-btn").click();
  await expect(page.getByTestId("earn-withdraw-details-pane")).toBeVisible();
  await page.getByTestId("earn-withdraw-details-close").click();
  await page.getByTestId("earn-withdraw-details-close").click();
  await expect(withdrawal).toBeHidden();

  await rows.nth(1).click();
  await expect(page.getByTestId("earn-deposit-details")).toContainText(
    "Deposited USDC",
  );
  await expect(page.getByTestId("earn-deposit-details-amount")).toHaveText(
    "620.00 USDC",
  );
  await page.getByTestId("earn-deposit-details-close").click();
  await expect(page.getByTestId("earn-deposit-details")).toBeHidden();

  await page.getByTestId("position-tab-overview").click();
  await expect(page.getByTestId("token-position-overview")).toBeVisible();

  const explorerPromise = page.context().waitForEvent("page");
  await page.getByTestId("token-position-explorer-link").click();
  const explorer = await explorerPromise;
  await expect(explorer).toHaveURL(
    new RegExp(`stellar\\.expert/explorer/public/contract/${POOL_ID}`),
  );
});

// ---------------------------------------------------------------------------
// 7. Deposit from a token's position lands on the amount screen
// ---------------------------------------------------------------------------
test("Deposit from a token's position lands on the amount screen prefilled", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  await stubAmplitudeFlags(context, {
    positions_enabled: true,
    earn_deposit: true,
    earn_withdraw: false,
  });
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: () =>
      stubBlendEarn(page, context, { positions: positionsFixture() }),
  });
  // Deposit is offered only on the pool Earn offers, the network's own Fixed
  // pool; the fixture's position is in Mainnet's.
  await switchToMainnet(page);

  await page.getByTestId("account-tab-positions").click();
  await page.getByTestId(`pool-card-${POOL_ID}`).click();
  await page.getByTestId("position-row-USDC").click();
  await page.getByTestId("token-position-deposit").click();

  await expect(page.getByTestId("earn-pool-card")).toBeVisible();
  await expect(page.getByTestId("send-amount-edit-dest-asset")).toContainText(
    "USDC",
  );
  await expect(page).toHaveURL(/source=position_row/);
});

// ---------------------------------------------------------------------------
// 8. A frozen pool: badge, notices, and Home kept out of Earn
// ---------------------------------------------------------------------------
test("a frozen pool says so on its card and screens, and keeps Home out of Earn", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  await stubAmplitudeFlags(context, {
    positions_enabled: true,
    earn_deposit: true,
    earn_withdraw: false,
  });
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: () =>
      stubBlendEarn(page, context, {
        positions: positionsFixture(),
        isPoolFrozen: true,
      }),
  });
  await switchToMainnet(page);
  // Several copies of the sheet are mounted at once: act on the open one.
  const openSheet = page.locator(
    '.SlideupModal.open [data-testid="earn-pool-frozen-sheet"]',
  );
  const openSheetAction = page.locator(
    '.SlideupModal.open [data-testid="earn-pool-frozen-sheet-action"]',
  );

  await page.getByTestId("account-tab-positions").click();
  await expect(page.getByTestId(`pool-card-frozen-${POOL_ID}`)).toHaveText(
    "Frozen",
  );
  await page.getByTestId(`pool-card-${POOL_ID}`).click();

  // Above the pool's disabled Deposit, as on a token's screen.
  const poolScreen = page.getByTestId("pool-position-screen");
  const poolFooter = page.getByTestId("pool-position-footer");
  await expect(poolFooter.getByTestId("pool-position-deposit")).toBeDisabled();
  await expect(poolScreen.getByTestId("earn-pool-frozen-notice")).toHaveCount(
    0,
  );
  await poolFooter.getByTestId("earn-pool-frozen-notice").click();
  await expect(openSheet).toContainText("Why can’t I deposit?");
  await expect(openSheetAction).toHaveText("Got it");
  await openSheetAction.click();
  await expect(page.locator(".SlideupModal.open")).toHaveCount(0);
  await expect(poolScreen).toBeVisible();

  await page.getByTestId("position-row-USDC").click();
  const footer = page.getByTestId("token-position-footer");
  await expect(footer.getByTestId("token-position-deposit")).toBeDisabled();

  // Pinned with Deposit: still in view with the screen scrolled to its end.
  await page.getByTestId("token-position-screen").hover();
  await page.mouse.wheel(0, 3000);
  await expect(footer.getByTestId("earn-pool-frozen-notice")).toBeInViewport();

  await footer.getByTestId("earn-pool-frozen-notice").click();
  await expect(openSheetAction).toHaveText("Got it");
  await openSheetAction.click();
  await expect(page.locator(".SlideupModal.open")).toHaveCount(0);
  await expect(page.getByTestId("token-position-screen")).toBeVisible();

  // Back on the tab, its Deposit button and Home's Earn tile say why on Home
  // rather than opening Earn, which has nothing to deposit into.
  await page.getByTestId("BackButton").last().click();
  await page.getByTestId("BackButton").click();
  await expect(poolScreen).toBeHidden();
  for (const entry of ["positions-deposit-btn", "nav-link-earn"]) {
    await page.getByTestId(entry).click();
    await expect(openSheet).toContainText("Deposits temporarily limited");
    await openSheetAction.click();
    await expect(page.locator(".SlideupModal.open")).toHaveCount(0);
    await expect(page).not.toHaveURL(/#\/earn/);
    await expect(page.getByTestId(`pool-card-${POOL_ID}`)).toBeVisible();
  }
});

// ---------------------------------------------------------------------------
// 9. The tab waits on its flag
// ---------------------------------------------------------------------------
test("the Positions tab stays hidden while positions_enabled is off", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();

  // Deposit on, Positions off: Home keeps its Earn tile but not the tab.
  await stubAmplitudeFlags(context, {
    positions_enabled: false,
    earn_deposit: true,
    earn_withdraw: false,
  });
  let positionsRequests = 0;
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: async () => {
      // The background fetches positions, so only a context route sees it.
      // Registered after stubAllExternalApis' positions route, it counts and
      // then hands the request on to it.
      await context.route("**/accounts/positions**", (route) => {
        positionsRequests += 1;
        return route.fallback();
      });
      // The popup loaded before this route existed; load it again through it.
      await page.reload();
    },
  });

  // Balances land after the positions request would have gone out: both wait
  // on the flags, and positions starts first.
  await expect(page.getByTestId("account-assets")).toBeVisible();
  await expect(page.getByTestId("account-tab-tokens")).toBeVisible();
  await expect(page.getByTestId("account-tab-positions")).toHaveCount(0);
  expect(positionsRequests).toBe(0);
});

// ---------------------------------------------------------------------------
// 10. A long pool name fits in the popup
// ---------------------------------------------------------------------------
test("a long pool name fits in the popup", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();
  // Pool names are free-form, set on chain by whoever deployed the pool, and
  // Positions lists every pool the account supplies tokens to.
  const LONG_NAME = "Stellar Community Lending and Borrowing Collective";

  await stubAmplitudeFlags(context, {
    positions_enabled: true,
    earn_deposit: true,
    earn_withdraw: false,
  });
  await loginToTestAccount({
    page,
    extensionId,
    context,
    stubOverrides: () =>
      stubBlendEarn(page, context, {
        positions: positionsFixture({
          withOtherPool: true,
          otherPoolName: LONG_NAME,
        }),
      }),
  });
  await switchToMainnet(page);
  // Onboarding at popup size hands off to a full tab, so only shrink to the
  // popup's dimensions once logged in.
  await page.setViewportSize({ width: 360, height: 600 });

  // Chrome sizes the popup window to the document's min-content width, not
  // to a fixed width, so a card that can't shrink widens the whole popup.
  const measurePopupWidth = () =>
    page.evaluate(() => {
      const root = document.documentElement;
      root.style.width = "min-content";
      const { width } = root.getBoundingClientRect();
      root.style.removeProperty("width");
      return width;
    });

  await page.getByTestId("account-tab-positions").click();
  const card = page.getByTestId(`pool-card-${OTHER_BLEND_POOL_ID}`);
  await expect(card).toContainText(LONG_NAME);
  expect(await measurePopupWidth()).toBe(360);

  // The card cuts the name short with an ellipsis, keeping Blend's name and
  // the figures in it.
  const cardLayout = await card.evaluate((el) => {
    const pool = el.querySelector<HTMLElement>(".PositionPoolCard__pool")!;
    const right = (selector: string) =>
      el.querySelector(selector)!.getBoundingClientRect().right;
    return {
      isNameCut: pool.scrollWidth > pool.clientWidth,
      nameOverflow: getComputedStyle(pool).textOverflow,
      cardRight: el.getBoundingClientRect().right,
      providerRight: right(".PositionPoolCard__provider"),
      valueRight: right(".PositionPoolCard__value"),
    };
  });
  expect(cardLayout.isNameCut).toBe(true);
  expect(cardLayout.nameOverflow).toBe("ellipsis");
  expect(cardLayout.providerRight).toBeLessThanOrEqual(cardLayout.cardRight);
  expect(cardLayout.valueRight).toBeLessThanOrEqual(cardLayout.cardRight);

  // The pool screen has the room to show the whole name, wrapped.
  await card.click();
  await expect(page.getByTestId("pool-position-screen")).toContainText(
    LONG_NAME,
  );
  expect(await measurePopupWidth()).toBe(360);
});
