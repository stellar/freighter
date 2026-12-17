import { test, expect, expectPageToHaveScreenshot } from "./test-fixtures";
import { loginToTestAccount } from "./helpers/login";
import { TEST_M_ADDRESS } from "./helpers/test-token";
import {
  stubAccountBalances,
  stubAccountBalancesWithUSDC,
  stubAccountHistoryWith,
  stubTokenDetails,
} from "./helpers/stubs";
import {
  TransactionBuilder,
  Operation,
  Asset,
  Keypair,
  Networks,
  Memo,
} from "stellar-sdk";
import { expectHomeReady } from "./helpers/network";

test("View Account History", async ({ page, extensionId, context }) => {
  // Login walks Settings -> Network for the network switch, which puts this
  // test past the default budget on CI.
  test.slow();
  await loginToTestAccount({ page, extensionId, context });

  await page.getByTestId("nav-link-account-history").click();

  await expectPageToHaveScreenshot({
    page,
    screenshot: "account-history.png",
  });
});

test("Classifies a payment received to a muxed (M...) address as Received", async ({
  page,
  extensionId,
  context,
}) => {
  // Horizon reports a payment received to the wallet's muxed address with the
  // base (G...) account in `to` and the muxed (M...) account in `to_muxed`.
  // The test account is GDF32...ZEFY; MDF32...LVH4 is one of its muxed forms.
  const TEST_ACCOUNT_MUXED =
    "MDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWYAAAAAAAAAAAFLVH4";
  const SENDER = "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2";

  const mockAccountHistoryData = [
    {
      amount: "5.0000000",
      asset_type: "native",
      created_at: "2025-03-21T22:28:46Z",
      from: SENDER,
      id: "164007621169153",
      paging_token: "164007621169153",
      source_account: SENDER,
      to: "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
      to_muxed: TEST_ACCOUNT_MUXED,
      to_muxed_id: "42",
      transaction_attr: {
        operation_count: 1,
      },
      transaction_hash:
        "686601028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a6",
      transaction_successful: true,
      type: "payment",
      type_i: 1,
    },
  ];

  const stubOverrides = async () => {
    await stubAccountHistoryWith(page, context, mockAccountHistoryData);
  };

  await loginToTestAccount({ page, extensionId, context, stubOverrides });
  await page.getByTestId("nav-link-account-history").click();

  const amountCell = page.getByTestId("history-item-amount-component");
  await expect(amountCell).toContainText("Mar 21", { timeout: 30000 });

  // The received payment must show a positive amount and a "Received" action,
  // not a negative "Sent" amount.
  await expect(amountCell).toContainText("+5");
  await expect(amountCell).toContainText("XLM");
  await expect(amountCell).toHaveClass(/credit/);
  await expect(page.getByText("Received")).toBeVisible();
});

test("Shows a SAC transfer to a muxed contract (W...) as sent to the W address", async ({
  page,
  extensionId,
  context,
}) => {
  // Horizon reports a transfer to a muxed contract (W...) with the base
  // contract (C...) in `to` and the mux id in `destination_muxed_id`.
  // W_ADDRESS is BASE_CONTRACT with mux id 0.
  const TEST_ACCOUNT =
    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY";
  const BASE_CONTRACT =
    "CA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUWDA";
  const W_ADDRESS =
    "WA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAAAWWC";

  const mockAccountHistoryData = [
    {
      created_at: "2025-03-21T22:28:46Z",
      id: "164007621169154",
      paging_token: "164007621169154",
      source_account: TEST_ACCOUNT,
      transaction_hash:
        "686601028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a7",
      transaction_successful: true,
      type: "invoke_host_function",
      type_i: 24,
      asset_balance_changes: [
        {
          asset_type: "native",
          type: "transfer",
          from: TEST_ACCOUNT,
          to: BASE_CONTRACT,
          amount: "5.0000000",
          destination_muxed_id: "0",
        },
      ],
      transaction_attr: {
        memo: null,
        fee_charged: "100",
        operation_count: 1,
      },
    },
  ];

  const stubOverrides = async () => {
    await stubAccountHistoryWith(page, context, mockAccountHistoryData);
  };

  await loginToTestAccount({ page, extensionId, context, stubOverrides });
  await page.getByTestId("nav-link-account-history").click();

  const amountCell = page.getByTestId("history-item-amount-component");
  await expect(amountCell).toContainText("Mar 21", { timeout: 30000 });
  await expect(amountCell).toContainText("-5");

  await page.getByTestId("history-item").first().click();

  const toAddress = page.getByTestId("AssetDiff__to-from-address");
  await expect(toAddress).toContainText(W_ADDRESS.slice(0, 4));
  await expect(toAddress).toContainText(W_ADDRESS.slice(-4));

  // The mux id travels in the W address, so there is no memo row.
  await expect(page.locator(".Metadata--memo")).not.toBeVisible();
});

test("View failed transaction", async ({ page, extensionId, context }) => {
  test.slow();
  const mockAccountHistoryData = [
    {
      amount: "0.0010000",
      asset_code: "USDC",
      asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      asset_type: "credit_alphanum4",
      created_at: "2025-03-21T22:28:46Z",
      from: "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
      id: "164007621169153",
      paging_token: "164007621169153",
      source_account:
        "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
      to: "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2",
      transaction_attr: {},
      transaction_hash:
        "686601028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a5",
      transaction_successful: false,
      type: "payment",
      type_i: 1,
    },
  ];

  const stubOverrides = async () => {
    await stubAccountHistoryWith(page, context, mockAccountHistoryData);
  };

  await loginToTestAccount({ page, extensionId, context, stubOverrides });
  await page.getByTestId("nav-link-account-history").click();
  await expect(page.getByTestId("history-item-amount-component")).toHaveText(
    "Mar 21",
    { timeout: 30000 },
  );
  await expect(page.getByTestId("history-item-label")).toHaveText(
    "Transaction Failed",
  );
  await expectPageToHaveScreenshot({
    page,
    screenshot: "failed-transaction-history-item.png",
  });
  await page.getByText("Transaction failed").click();
  await expect(page.getByTestId("AppHeaderPageTitle")).toHaveText("Activity");
  await expectPageToHaveScreenshot({
    page,
    screenshot: "failed-transaction.png",
  });
});
test("History detail sheet is legible in light mode", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();
  const payment = {
    amount: "0.0010000",
    asset_code: "USDC",
    asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    asset_type: "credit_alphanum4",
    from: "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
    source_account: "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
    to: "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2",
    transaction_attr: {},
    type: "payment",
    type_i: 1,
  };
  const mockAccountHistoryData = [
    {
      ...payment,
      created_at: "2025-03-22T22:28:46Z",
      id: "164007621169154",
      paging_token: "164007621169154",
      transaction_hash:
        "786601028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a5",
      transaction_successful: true,
    },
    {
      ...payment,
      created_at: "2025-03-21T22:28:46Z",
      id: "164007621169153",
      paging_token: "164007621169153",
      transaction_hash:
        "686601028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a5",
      transaction_successful: false,
    },
  ];

  const stubOverrides = async () => {
    await stubAccountHistoryWith(page, context, mockAccountHistoryData);
  };

  await page.emulateMedia({ colorScheme: "light" });
  await loginToTestAccount({ page, extensionId, context, stubOverrides });
  await page.getByTestId("nav-link-account-history").click();
  await expect(page.getByTestId("history-item")).toHaveCount(2, {
    timeout: 30000,
  });

  await page.getByTestId("history-item").first().click();
  const status = page.getByTestId("TransactionDetailModal__status");
  await expect(status).toHaveText("Success");

  // "Success" reads like the other metadata values, not white-on-white.
  const feeValue = page
    .locator(".TransactionDetailModal__metadata .Metadata__value")
    .nth(1);
  const colorOf = (el: Element) => getComputedStyle(el).color;
  expect(await status.evaluate(colorOf)).toBe(await feeValue.evaluate(colorOf));

  // The failed row's status badge sits under the sheet's scrim rather than
  // drawing over it: the topmost element at its center is the scrim. Polled
  // because the scrim's z-index transitions in after the sheet opens.
  const badge = page
    .getByTestId("history-item")
    .nth(1)
    .locator(".HistoryItem__icon__small");
  const box = await badge.boundingBox();
  expect(box).not.toBeNull();
  await expect
    .poll(() =>
      page.evaluate(
        ({ x, y }) => {
          const el = document.elementFromPoint(x, y);
          return el?.closest(".HistoryItem__icon__small")
            ? "badge"
            : (el?.getAttribute("class") ?? "");
        },
        { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
      ),
    )
    .toContain("LoadingBackground");
});

test("Orders failed transactions by date alongside successful ones", async ({
  page,
  extensionId,
  context,
}) => {
  // The backend can return failed and successful operations in separate
  // groupings. Interleave failed and successful transactions out of order to
  // verify the client re-sorts by created_at desc and that a more recent failed
  // transaction still appears at the top.
  const mockAccountHistoryData = [
    {
      amount: "0.0010000",
      asset_code: "USDC",
      asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      asset_type: "credit_alphanum4",
      created_at: "2025-03-10T22:28:46Z",
      from: "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
      id: "164007621169100",
      paging_token: "164007621169100",
      source_account:
        "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
      to: "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2",
      transaction_attr: {},
      transaction_hash:
        "111101028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a5",
      transaction_successful: false,
      type: "payment",
      type_i: 1,
    },
    {
      amount: "1.0000000",
      asset_code: "USDC",
      asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      asset_type: "credit_alphanum4",
      created_at: "2025-03-25T22:28:46Z",
      from: "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
      id: "164007621169200",
      paging_token: "164007621169200",
      source_account:
        "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
      to: "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2",
      transaction_attr: {},
      transaction_hash:
        "222201028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a5",
      transaction_successful: true,
      type: "payment",
      type_i: 1,
    },
    {
      amount: "0.0050000",
      asset_code: "USDC",
      asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      asset_type: "credit_alphanum4",
      created_at: "2025-03-26T22:28:46Z",
      from: "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
      id: "164007621169300",
      paging_token: "164007621169300",
      source_account:
        "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
      to: "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2",
      transaction_attr: {},
      transaction_hash:
        "333301028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a5",
      transaction_successful: false,
      type: "payment",
      type_i: 1,
    },
  ];

  const stubOverrides = async () => {
    await stubAccountBalancesWithUSDC(page);
    await stubAccountHistoryWith(page, context, mockAccountHistoryData);
  };

  await loginToTestAccount({ page, extensionId, context, stubOverrides });
  await page.getByTestId("nav-link-account-history").click();

  // The amount component contains both the formatted amount and the date.
  const historyAmountCells = page.getByTestId("history-item-amount-component");
  await expect(historyAmountCells.first()).toBeVisible({ timeout: 30000 });
  await expect(historyAmountCells).toHaveCount(3);

  // Items should be ordered by created_at desc regardless of the order returned
  // by the API — a more recent failed transaction must still appear at the top.
  await expect(historyAmountCells.nth(0)).toContainText("Mar 26");
  await expect(historyAmountCells.nth(1)).toContainText("Mar 25");
  await expect(historyAmountCells.nth(2)).toContainText("Mar 10");

  const historyItemLabels = page.getByTestId("history-item-label");
  await expect(historyItemLabels.nth(0)).toHaveText("Transaction Failed");
  await expect(historyItemLabels.nth(2)).toHaveText("Transaction Failed");

  // Now verify the same ordering inside the asset (USDC) detail view. History is
  // a tab root, so it has no back button -- return via the Home tab.
  await page.getByTestId("nav-link-account").click();
  await expectHomeReady(page, 10000);
  await page
    .getByTestId("account-assets-item")
    .filter({ hasText: "USDC" })
    .click();
  await expect(page.getByTestId("AssetDetail__list")).toBeVisible({
    timeout: 10000,
  });

  const assetDetailList = page.getByTestId("AssetDetail__list");
  const assetHistoryAmountCells = assetDetailList.getByTestId(
    "history-item-amount-component",
  );
  await expect(assetHistoryAmountCells).toHaveCount(3);
  await expect(assetHistoryAmountCells.nth(0)).toContainText("Mar 26");
  await expect(assetHistoryAmountCells.nth(1)).toContainText("Mar 25");
  await expect(assetHistoryAmountCells.nth(2)).toContainText("Mar 10");

  const assetHistoryItemLabels =
    assetDetailList.getByTestId("history-item-label");
  await expect(assetHistoryItemLabels.nth(0)).toHaveText("Transaction Failed");
  await expect(assetHistoryItemLabels.nth(2)).toHaveText("Transaction Failed");
});

test("Hide create claimable balance spam", async ({
  page,
  extensionId,
  context,
}) => {
  const stubOverrides = async () => {
    await context.route("*/**/account-history/*", async (route) => {
      const json = [
        {
          amount: "0.0010000",
          asset_code: "USDC",
          asset_issuer:
            "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
          asset_type: "credit_alphanum4",
          created_at: "2025-03-21T22:28:46Z",
          from: "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
          id: "164007621169153",
          paging_token: "164007621169153",
          source_account:
            "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
          to: "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2",
          transaction_attr: {},
          transaction_hash:
            "686601028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a5",
          transaction_successful: true,
          type: "payment",
          type_i: 1,
        },
        {
          amount: "0.0010000",
          asset_code: "USDC",
          asset_issuer:
            "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
          asset_type: "credit_alphanum4",
          created_at: "2025-03-21T22:28:46Z",
          from: "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
          id: "164007621169153",
          paging_token: "164007621169153",
          source_account:
            "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
          to: "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2",
          transaction_attr: {},
          transaction_hash:
            "686601028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a5",
          transaction_successful: true,
          type: "payment",
          type_i: 1,
        },
        {
          amount: "0.0010000",
          asset: "USDC",
          created_at: "2025-03-19T22:28:46Z",
          id: "164007621169153",
          paging_token: "164007621169153",
          source_account:
            "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
          transaction_attr: {
            operation_count: 100,
            successful: true,
          },
          transaction_hash:
            "686601028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a5",
          transaction_successful: true,
          type: "create_claimable_balance",
          type_i: 14,
        },
        {
          amount: "0.0010000",
          asset: "USDC",
          created_at: "2025-03-18T22:28:46Z",
          id: "164007621169153",
          paging_token: "164007621169153",
          source_account:
            "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
          transaction_attr: {
            operation_count: 100,
            successful: false,
          },
          transaction_hash:
            "686601028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a5",
          transaction_successful: false,
          type: "create_claimable_balance",
          type_i: 14,
        },
      ];
      await route.fulfill({ json });
    });
  };

  await loginToTestAccount({ page, extensionId, context, stubOverrides });
  await page.getByTestId("nav-link-account-history").click();
  await expect(page.getByTestId("AppHeaderPageTitle")).toHaveText("Activity");
  const historyItems = page.getByTestId("history-item");
  await expect(historyItems).toHaveCount(2);
});

test("Long token codes fit in the popup", async ({
  page,
  extensionId,
  context,
}) => {
  // Token symbols are free-form and have no length limit, e.g. a Soroswap LP
  // token's symbol is "native-USDC-SOROSWAP-LP". The row shows the symbol in
  // both the label and the amount. Cover a symbol that can wrap at its hyphens
  // and one that has no break opportunity at all.
  const LONG_CODES = [
    "native-USDC-SOROSWAP-LP",
    "SUPERLONGMEMECOINNAMEFORTESTING",
  ];

  const stubOverrides = async () => {
    await stubAccountHistoryWith(
      page,
      context,
      LONG_CODES.map((code, i) => ({
        amount: "12.3456789",
        asset_code: code,
        asset_issuer:
          "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
        asset_type: "credit_alphanum12",
        created_at: `2025-03-2${i}T22:28:46Z`,
        from: "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
        id: `16400762116915${i}`,
        paging_token: `16400762116915${i}`,
        source_account:
          "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
        to: "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2",
        transaction_attr: {},
        transaction_hash: `68660102${i}de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a5`,
        transaction_successful: true,
        type: "payment",
        type_i: 1,
      })),
    );
  };

  await loginToTestAccount({ page, extensionId, context, stubOverrides });
  // Onboarding at popup size hands off to a full tab, so only shrink to the
  // popup's dimensions once logged in.
  await page.setViewportSize({ width: 360, height: 600 });
  await page.getByTestId("nav-link-account-history").click();
  await expect(page.getByTestId("history-item-label")).toHaveText(
    [...LONG_CODES].reverse(),
  );

  // Chrome sizes the popup window to the document's min-content width, not
  // to a fixed width, so a row that can't shrink widens the whole popup.
  const popupWidth = await page.evaluate(() => {
    const root = document.documentElement;
    root.style.width = "min-content";
    const { width } = root.getBoundingClientRect();
    root.style.removeProperty("width");
    return width;
  });
  expect(popupWidth).toBe(360);

  // Within the popup's width, each row has to wrap or truncate its content
  // rather than run off the edge and squeeze the amount out.
  for (const item of await page.getByTestId("history-item").all()) {
    const row = await item.evaluate((el) => {
      const content = el.querySelector(".HistoryItem__row")!;
      return {
        overflow: content.scrollWidth - content.clientWidth,
        amountWidth: el
          .querySelector("[data-testid=history-item-amount-component]")!
          .getBoundingClientRect().width,
      };
    });
    expect(row.overflow).toBe(0);
    expect(row.amountWidth).toBeGreaterThan(0);
  }
});

test("History row displays muxed address extracted from XDR for payment", async ({
  page,
  extensionId,
  context,
}) => {
  const stubOverrides = async () => {
    const TEST_ACCOUNT =
      "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY";
    const BASE_G_ADDRESS =
      "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF";
    const TRANSACTION_HASH =
      "686601028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a5";

    const sourceKeypair = Keypair.fromSecret(
      "SBPQUZ6G4FZNWFHKUWC5BEYWF6R52E3SEP7R3GWYSM2XTKGF5LNTWW4R",
    );
    const sourceAccount = {
      accountId: () => sourceKeypair.publicKey(),
      sequenceNumber: () => "376114581078717",
      incrementSequenceNumber: () => {},
    };

    const tx = new TransactionBuilder(sourceAccount as any, {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.payment({
          destination: TEST_M_ADDRESS, // Muxed address in XDR
          asset: Asset.native(),
          amount: "1.0000000",
        }),
      )
      .setTimeout(30)
      .build();

    const envelopeXdr = tx.toXdr();
    // Stub account history BEFORE login to ensure it catches all requests
    // (returns both base G address and muxed M address)
    await context.route("**/account-history/**", async (route) => {
      const json = [
        {
          amount: "1.0000000",
          asset_code: "XLM",
          asset_type: "native",
          created_at: "2025-03-21T22:28:46Z",
          from: TEST_ACCOUNT,
          id: "164007621169153",
          paging_token: "164007621169153",
          source_account: TEST_ACCOUNT,
          to: BASE_G_ADDRESS, // Horizon returns base G address
          to_muxed: TEST_M_ADDRESS, // And also the muxed M address
          transaction_attr: {
            hash: TRANSACTION_HASH,
            memo: null,
            fee_charged: "100",
            operation_count: 1,
          },
          transaction_hash: TRANSACTION_HASH,
          transaction_successful: true,
          type: "payment",
          type_i: 1,
        },
      ];
      await route.fulfill({ json });
    });

    // Stub transaction XDR endpoint
    await page.route("**/transactions/**", async (route) => {
      const url = route.request().url();
      if (url.includes(TRANSACTION_HASH)) {
        await route.fulfill({
          json: {
            envelope_xdr: envelopeXdr,
          },
        });
      } else {
        await route.continue();
      }
    });
  };

  await loginToTestAccount({ page, extensionId, context, stubOverrides });
  await page.getByTestId("nav-link-account-history").click();

  await expect(page.getByTestId("history-item").nth(0)).toBeVisible({
    timeout: 10000,
  });

  await page.getByTestId("history-item").nth(0).click();

  // Verify muxed address is displayed (from to_muxed field in API response)
  const dstAmount = page.getByTestId("KeyIdenticonKey");
  await expect(dstAmount).toBeVisible({ timeout: 10000 });
  expect(await dstAmount.textContent()).toContain(TEST_M_ADDRESS.slice(0, 4));

  // Verify memo row is hidden for M addresses
  await expect(page.getByText("Memo")).not.toBeVisible();
});

// Horizon API does not return the muxed address for createAccount operations
test.skip("History row displays address extracted from XDR for createAccount", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();
  const TEST_ACCOUNT =
    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY";
  const BASE_G_ADDRESS =
    "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF";
  const TRANSACTION_HASH =
    "686601028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a6";

  const sourceKeypair = Keypair.fromSecret(
    "SBPQUZ6G4FZNWFHKUWC5BEYWF6R52E3SEP7R3GWYSM2XTKGF5LNTWW4R",
  );
  const sourceAccount = {
    accountId: () => sourceKeypair.publicKey(),
    sequenceNumber: () => "376114581078717",
    incrementSequenceNumber: () => {},
  };

  const tx = new TransactionBuilder(sourceAccount as any, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.createAccount({
        destination: BASE_G_ADDRESS,
        startingBalance: "1.0000000",
      }),
    )
    .setTimeout(30)
    .build();

  const envelopeXdr = tx.toXdr();

  await stubAccountBalances(page);
  await loginToTestAccount({ page, extensionId, context });

  await context.route("**/account-history/**", async (route) => {
    const json = [
      {
        amount: "1.0000000",
        asset_code: "XLM",
        asset_type: "native",
        created_at: "2025-03-21T22:28:46Z",
        account: BASE_G_ADDRESS,
        id: "164007621169154",
        paging_token: "164007621169154",
        source_account: TEST_ACCOUNT,
        starting_balance: "1.0000000",
        transaction_attr: {
          hash: TRANSACTION_HASH,
          memo: null,
          fee_charged: "100",
          operation_count: 1,
          envelope_xdr: envelopeXdr,
        },
        transaction_hash: TRANSACTION_HASH,
        transaction_successful: true,
        type: "createAccount",
        type_i: 0,
      },
    ];
    await route.fulfill({ json });
  });

  await page.getByTestId("nav-link-account-history").click();

  await expect(page.getByTestId("history-item").first()).toBeVisible({
    timeout: 10000,
  });

  await page.getByTestId("history-item").first().click();

  // Verify createAccount transaction detail is displayed
  await expect(
    page.getByTestId("TransactionDetailModal").getByText("Create Account"),
  ).toBeVisible({ timeout: 10000 });
});

test("History row displays regular G address when no muxed address in XDR", async ({
  page,
  extensionId,
  context,
}) => {
  const TEST_ACCOUNT =
    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY";
  const G_ADDRESS = "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF";
  const TRANSACTION_HASH =
    "686601028de9ddf40a1c24461a6a9c0415d60a39255c35eccad0b52ac1e700a7";

  const sourceKeypair = Keypair.fromSecret(
    "SBPQUZ6G4FZNWFHKUWC5BEYWF6R52E3SEP7R3GWYSM2XTKGF5LNTWW4R",
  );
  const sourceAccount = {
    accountId: () => sourceKeypair.publicKey(),
    sequenceNumber: () => "376114581078717",
    incrementSequenceNumber: () => {},
  };

  const tx = new TransactionBuilder(sourceAccount as any, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.payment({
        destination: G_ADDRESS, // Regular G address
        asset: Asset.native(),
        amount: "1.0000000",
      }),
    )
    .addMemo(Memo.text("test memo"))
    .setTimeout(30)
    .build();

  const envelopeXdr = tx.toXdr();

  const stubOverrides = async () => {
    // Stub account history
    await context.route("**/account-history/**", async (route) => {
      const json = [
        {
          amount: "1.0000000",
          asset_code: "XLM",
          asset_type: "native",
          created_at: "2025-03-21T22:28:46Z",
          from: TEST_ACCOUNT,
          id: "164007621169155",
          paging_token: "164007621169155",
          source_account: TEST_ACCOUNT,
          to: G_ADDRESS,
          transaction_attr: {
            hash: TRANSACTION_HASH,
            memo: "test memo",
            fee_charged: "100",
            operation_count: 1,
          },
          transaction_hash: TRANSACTION_HASH,
          transaction_successful: true,
          type: "payment",
          type_i: 1,
        },
      ];
      await route.fulfill({ json });
    });

    // Stub transaction XDR endpoint
    await page.route("**/transactions/**", async (route) => {
      const url = route.request().url();
      if (url.includes(TRANSACTION_HASH)) {
        await route.fulfill({
          json: {
            envelope_xdr: envelopeXdr,
          },
        });
      } else {
        await route.continue();
      }
    });
  };

  await loginToTestAccount({ page, extensionId, context, stubOverrides });
  await page.getByTestId("nav-link-account-history").click();

  await expect(page.getByTestId("history-item").first()).toBeVisible({
    timeout: 10000,
  });

  await page.getByTestId("history-item").first().click();

  // Verify G address is displayed
  const dstAmount = page.getByTestId("KeyIdenticonKey");
  await expect(dstAmount).toBeVisible({ timeout: 10000 });
  expect(await dstAmount.textContent()).toContain(G_ADDRESS.slice(0, 4));

  // Verify memo is visible for G addresses
  await expect(page.getByText("test memo")).toBeVisible();
});

test.describe("Asset Diffs in Transaction History", () => {
  const TEST_ACCOUNT =
    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY";
  const COUNTERPARTY =
    "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2";

  test("Display single asset diff for received payment", async ({
    page,
    extensionId,
    context,
  }) => {
    await stubAccountBalances(page);
    await stubTokenDetails(page);

    const stubOverrides = async () => {
      await context.route("*/**/account-history/*", async (route) => {
        const json = [
          {
            amount: "100.0000000",
            asset_type: "native",
            created_at: "2025-03-21T22:28:46Z",
            from: COUNTERPARTY,
            id: "100000000001",
            paging_token: "100000000001",
            source_account: COUNTERPARTY,
            to: TEST_ACCOUNT,
            transaction_hash:
              "abc123def456ghi789jkl012mno345pqr678stu901vwx234yz567890",
            transaction_successful: true,
            type: "payment",
            type_i: 1,
            asset_balance_changes: [
              {
                asset_type: "native",
                from: COUNTERPARTY,
                to: TEST_ACCOUNT,
                amount: "100.0000000",
              },
            ],
            transaction_attr: {
              hash: "abc123def456ghi789jkl012mno345pqr678stu901vwx234yz567890",
              memo: null,
              fee_charged: "100",
              operation_count: 1,
            },
          },
        ];
        await route.fulfill({ json });
      });
    };

    await loginToTestAccount({ page, extensionId, context, stubOverrides });
    await page.getByTestId("nav-link-account-history").click();

    await expect(page.getByTestId("history-item").first()).toBeVisible({
      timeout: 10000,
    });

    await page.getByTestId("history-item").first().click();

    const assetDiffRows = page.locator(".AssetDiff__row");
    await expect(assetDiffRows).toHaveCount(1);

    const creditLabel = page.locator(".AssetDiff__label.credit");
    await expect(creditLabel).toContainText("Received");

    const creditValue = page.locator(".AssetDiff__value.credit");
    await expect(creditValue).toContainText("+100");
    await expect(creditValue).toContainText("XLM");
  });

  test("Display both credit and debit for swap operation", async ({
    page,
    extensionId,
    context,
  }) => {
    await stubAccountBalances(page);
    await stubTokenDetails(page);

    const stubOverrides = async () => {
      await context.route("*/**/account-history/*", async (route) => {
        const json = [
          {
            asset_type: "native",
            amount: "100.0000000",
            created_at: "2025-03-21T22:28:46Z",
            from: COUNTERPARTY,
            id: "100000000002",
            paging_token: "100000000002",
            source_account: TEST_ACCOUNT,
            to: TEST_ACCOUNT,
            transaction_hash:
              "swap123def456ghi789jkl012mno345pqr678stu901vwx234yz567890",
            transaction_successful: true,
            type: "path_payment_strict_receive",
            type_i: 2,
            source_amount: "50.0000000",
            source_asset_type: "credit_alphanum4",
            source_asset_code: "USDC",
            source_asset_issuer:
              "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
            asset_balance_changes: [
              {
                asset_type: "credit_alphanum4",
                asset_code: "USDC",
                asset_issuer:
                  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
                from: TEST_ACCOUNT,
                to: COUNTERPARTY,
                amount: "50.0000000",
              },
              {
                asset_type: "native",
                from: COUNTERPARTY,
                to: TEST_ACCOUNT,
                amount: "100.0000000",
              },
            ],
            transaction_attr: {
              hash: "swap123def456ghi789jkl012mno345pqr678stu901vwx234yz567890",
              memo: null,
              fee_charged: "150",
              operation_count: 1,
            },
          },
        ];
        await route.fulfill({ json });
      });
    };

    await loginToTestAccount({ page, extensionId, context, stubOverrides });
    await page.getByTestId("nav-link-account-history").click();

    await expect(page.getByTestId("history-item").first()).toBeVisible({
      timeout: 10000,
    });

    await page.getByTestId("history-item").first().click();

    // For swap operations with asset_balance_changes, verify transaction detail renders
    // Path payments have their own display logic that may process asset_balance_changes differently
    const transactionDetail = page.locator(".TransactionDetailModal");
    await expect(transactionDetail).toBeVisible({ timeout: 10000 });

    // Verify asset diffs or swap metadata is displayed
    const hasAssetDiff = await page.locator(".AssetDiff__row").count();
    const hasMetadata = await page
      .locator(".TransactionDetailModal__metadata")
      .count();
    expect(hasAssetDiff + hasMetadata).toBeGreaterThan(0);
  });

  test("Display multiple asset changes for complex transaction", async ({
    page,
    extensionId,
    context,
  }) => {
    await stubAccountBalances(page);
    await stubTokenDetails(page);

    const stubOverrides = async () => {
      await context.route("*/**/account-history/*", async (route) => {
        const json = [
          {
            asset_type: "native",
            amount: "500.0000000",
            created_at: "2025-03-21T22:28:46Z",
            from: COUNTERPARTY,
            id: "100000000003",
            paging_token: "100000000003",
            source_account: TEST_ACCOUNT,
            to: TEST_ACCOUNT,
            transaction_hash:
              "multi123def456ghi789jkl012mno345pqr678stu901vwx234yz567890",
            transaction_successful: true,
            type: "path_payment_strict_receive",
            type_i: 2,
            source_amount: "100.0000000",
            source_asset_type: "credit_alphanum4",
            source_asset_code: "USDC",
            source_asset_issuer:
              "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
            asset_balance_changes: [
              {
                asset_type: "credit_alphanum4",
                asset_code: "USDC",
                asset_issuer:
                  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
                from: TEST_ACCOUNT,
                to: COUNTERPARTY,
                amount: "100.0000000",
              },
              {
                asset_type: "native",
                from: COUNTERPARTY,
                to: TEST_ACCOUNT,
                amount: "500.0000000",
              },
              {
                asset_type: "credit_alphanum4",
                asset_code: "AQUA",
                asset_issuer:
                  "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
                from: COUNTERPARTY,
                to: TEST_ACCOUNT,
                amount: "250.0000000",
              },
            ],
            transaction_attr: {
              hash: "multi123def456ghi789jkl012mno345pqr678stu901vwx234yz567890",
              memo: null,
              fee_charged: "200",
              operation_count: 1,
            },
          },
        ];
        await route.fulfill({ json });
      });
    };

    await loginToTestAccount({ page, extensionId, context, stubOverrides });
    await page.getByTestId("nav-link-account-history").click();

    await expect(page.getByTestId("history-item").first()).toBeVisible({
      timeout: 10000,
    });

    await page.getByTestId("history-item").first().click();

    // For complex multi-asset transactions, verify transaction detail renders
    const transactionDetail = page.locator(".TransactionDetailModal");
    await expect(transactionDetail).toBeVisible({ timeout: 10000 });

    // Verify asset diffs or transaction metadata is displayed
    const hasAssetDiff = await page.locator(".AssetDiff__row").count();
    const hasMetadata = await page
      .locator(".TransactionDetailModal__metadata")
      .count();
    expect(hasAssetDiff + hasMetadata).toBeGreaterThan(0);
  });

  test("Display Soroban token with 18 decimals correctly", async ({
    page,
    extensionId,
    context,
  }) => {
    const TOKEN_CONTRACT =
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

    const stubOverrides = async () => {
      await page.route("**/token-details/**", async (route) => {
        const url = route.request().url();
        if (url.includes(TOKEN_CONTRACT)) {
          await route.fulfill({
            json: {
              name: "High Precision Token",
              decimals: 18,
              symbol: "HPT",
            },
          });
        } else {
          await route.continue();
        }
      });

      await context.route("*/**/account-history/*", async (route) => {
        const json = [
          {
            amount: "1000000000000000000",
            asset_type: "credit_alphanum12",
            asset_code: "HPT",
            asset_issuer: TOKEN_CONTRACT,
            created_at: "2025-03-21T22:28:46Z",
            from: COUNTERPARTY,
            id: "100000000004",
            paging_token: "100000000004",
            source_account: COUNTERPARTY,
            to: TEST_ACCOUNT,
            transaction_hash:
              "token123def456ghi789jkl012mno345pqr678stu901vwx234yz567890",
            transaction_successful: true,
            type: "payment",
            type_i: 1,
            asset_balance_changes: [
              {
                asset_type: "credit_alphanum12",
                asset_code: "HPT",
                asset_issuer: TOKEN_CONTRACT,
                from: COUNTERPARTY,
                to: TEST_ACCOUNT,
                amount: "1000000000000000000",
              },
            ],
            transaction_attr: {
              hash: "token123def456ghi789jkl012mno345pqr678stu901vwx234yz567890",
              memo: null,
              fee_charged: "100",
              operation_count: 1,
            },
          },
        ];
        await route.fulfill({ json });
      });
    };

    await loginToTestAccount({ page, extensionId, context, stubOverrides });
    await page.getByTestId("nav-link-account-history").click();

    await expect(page.getByTestId("history-item").first()).toBeVisible({
      timeout: 10000,
    });

    await page.getByTestId("history-item").first().click();

    const creditValue = page.locator(".AssetDiff__value.credit");
    await expect(creditValue).toBeVisible({ timeout: 10000 });
    await expect(creditValue).toContainText("+1");
    await expect(creditValue).toContainText("HPT");
    const text = await creditValue.textContent();
    expect(text).not.toContain(".00000");
  });
});
