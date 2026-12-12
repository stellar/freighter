import React from "react";
import { useLocation } from "react-router-dom";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { MAINNET_NETWORK_DETAILS, NETWORKS } from "@shared/constants/stellar";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { BlendCatalogPool } from "@shared/api/types/blend";
import { AccountPositions } from "popup/components/account/AccountPositions";
import { TEST_PUBLIC_KEY, Wrapper } from "popup/__testHelpers__";
import { emitMetric } from "helpers/metrics";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { Account, BASE_FEE, Networks, TransactionBuilder } from "stellar-sdk";
import {
  BlendRequestType,
  buildBlendRequestScVal,
  buildBlendSubmitOp,
} from "@shared/helpers/soroban/blend";

// The pool Earn deposits into, and another pool the account supplies to.
const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
const OTHER_POOL_ID =
  "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD";
const USDC_SAC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const XLM_SAC = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";

const supply = (over: Record<string, unknown> = {}) => ({
  assetId: USDC_SAC,
  symbol: "USDC",
  name: "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
  decimals: 7,
  suppliedTokens: "0",
  collateralTokens: "5001223000",
  totalTokens: "5001223000",
  usdValue: 500.12,
  apy: 0.1694,
  emissionsApr: 0,
  interestEarned: "1234000",
  interestEarnedUsd: 0.12,
  claimableBlnd: "0",
  claimableUsd: null,
  priceUsd: 1,
  ...over,
});

const withSupply = (rows: unknown[], poolId = POOL_ID) =>
  ({
    address: TEST_PUBLIC_KEY,
    totalValueUsd: 620.16,
    netApy: 0.16,
    positions: [
      {
        protocol: "blend",
        id: poolId,
        name: "Fixed Pool v2",
        netUsd: 620.16,
        suppliedUsd: 620.16,
        borrowedUsd: 0,
        netApy: 0.16,
        blend: { supply: rows, borrow: [] },
      },
    ],
    backstop: [],
  }) as never;

const twoAssetPositions = withSupply([
  supply(),
  supply({ assetId: XLM_SAC, symbol: null, name: null, usdValue: 120.04 }),
]);

const noPositions = {
  address: TEST_PUBLIC_KEY,
  totalValueUsd: null,
  netApy: null,
  positions: [],
  backstop: [],
} as never;

const pool = {
  id: POOL_ID,
  name: "Fixed Pool v2",
  status: "ACTIVE",
  suppliedUsd: 50050000,
  borrowedUsd: 16150000,
  interestApy: 0.0424,
  netApy: 0.1694,
  backstopUsd: 1530000,
  reserves: [],
} as never as BlendCatalogPool;

const defaultState = {
  settings: {
    networkDetails: MAINNET_NETWORK_DETAILS,
    networksList: [MAINNET_NETWORK_DETAILS],
  },
};

/** The route a tap leaves the tab on: "/" unless something opened Earn. */
const LocationProbe = () => (
  <div data-testid="location-probe">{useLocation().pathname}</div>
);

const renderTab = (
  props: Partial<React.ComponentProps<typeof AccountPositions>> & {
    state?: Record<string, unknown>;
  },
) => {
  const { state, ...componentProps } = props;
  return render(
    <Wrapper state={{ ...defaultState, ...state }} routes={["/"]}>
      <AccountPositions
        positions={null}
        isLoading={false}
        hasError={false}
        assetIcons={{}}
        networkDetails={MAINNET_NETWORK_DETAILS}
        projectedUsd={null}
        bestApy={null}
        onStartEarning={() => {}}
        pools={[]}
        onDeposit={() => {}}
        onPoolDeposit={() => {}}
        onTokenPositionOpen={() => {}}
        {...componentProps}
      />
      <LocationProbe />
    </Wrapper>,
  );
};

jest.mock("helpers/metrics", () => ({
  ...jest.requireActual("helpers/metrics"),
  emitMetric: jest.fn(),
}));

/**
 * The open "Why can't I deposit?" sheet. The pool's screen stays mounted under
 * a token's, and each renders its own copy of the sheet.
 */
const openFrozenSheet = () => {
  const open = screen
    .getAllByTestId("earn-pool-frozen-sheet")
    .filter((sheet) =>
      sheet.closest(".SlideupModal")?.classList.contains("open"),
    );
  expect(open).toHaveLength(1);
  return open[0];
};

const hasOpenFrozenSheet = () =>
  screen
    .queryAllByTestId("earn-pool-frozen-sheet")
    .some((sheet) =>
      sheet.closest(".SlideupModal")?.classList.contains("open"),
    );

describe("AccountPositions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("spins while the request is in flight", () => {
    renderTab({ isLoading: true });

    expect(screen.getByTestId("account-positions-loader")).toBeInTheDocument();
    expect(
      screen.queryByTestId("account-positions-empty"),
    ).not.toBeInTheDocument();
  });

  it("shows an error rather than claiming the account has none", () => {
    // "Could not load" and "you have none" are different answers. Rendering the
    // empty state on a failure would assert something we do not know.
    renderTab({ hasError: true });

    expect(screen.getByTestId("account-positions-error")).toBeInTheDocument();
    expect(
      screen.queryByTestId("account-positions-empty"),
    ).not.toBeInTheDocument();
  });

  it("shows the empty state once a request lands with nothing", () => {
    renderTab({ positions: noPositions });

    expect(screen.getByTestId("account-positions-empty")).toBeInTheDocument();
    expect(screen.getByText("Start earning")).toBeInTheDocument();
  });

  it("promises a dollar figure when the account holds depositable tokens", () => {
    renderTab({
      positions: noPositions,
      projectedUsd: "89.32",
      bestApy: 0.1694,
    });

    expect(
      screen.getByTestId("account-positions-projection"),
    ).toHaveTextContent("$89.32");
  });

  it("promises the ceiling rate when it holds none", () => {
    renderTab({ positions: noPositions, projectedUsd: null, bestApy: 0.1694 });

    expect(
      screen.getByTestId("account-positions-projection"),
    ).toHaveTextContent("16.94%");
  });

  // A yearly figure under $1 reads as "Earn up to $0.00 / year", so the rate
  // says more.
  it("promises the rate instead when the yearly figure is under $1", () => {
    renderTab({
      positions: noPositions,
      projectedUsd: "0.99",
      bestApy: 0.1185,
    });

    const projection = screen.getByTestId("account-positions-projection");
    expect(projection).toHaveTextContent("11.85%");
    expect(projection).not.toHaveTextContent("$");
  });

  it("promises the dollar figure from exactly $1", () => {
    renderTab({
      positions: noPositions,
      projectedUsd: "1.00",
      bestApy: 0.1185,
    });

    const projection = screen.getByTestId("account-positions-projection");
    expect(projection).toHaveTextContent("$1.00");
    expect(projection).not.toHaveTextContent("%");
  });

  it("promises a dollar figure over $1", () => {
    renderTab({
      positions: noPositions,
      projectedUsd: "25.00",
      bestApy: 0.1185,
    });

    const projection = screen.getByTestId("account-positions-projection");
    expect(projection).toHaveTextContent("$25.00");
    expect(projection).not.toHaveTextContent("%");
  });

  it("keeps a figure under $1 when the rate is unknown", () => {
    renderTab({ positions: noPositions, projectedUsd: "0.99", bestApy: null });

    expect(
      screen.getByTestId("account-positions-projection"),
    ).toHaveTextContent("$0.99");
  });

  it("omits the card entirely when neither figure is known", () => {
    renderTab({ positions: noPositions, projectedUsd: null, bestApy: null });

    expect(
      screen.queryByTestId("account-positions-projection"),
    ).not.toBeInTheDocument();
  });

  it("hides Start Earning when the flag is off but keeps the projection", () => {
    renderTab({
      positions: noPositions,
      projectedUsd: "89.32",
      bestApy: 0.1694,
      state: { remoteConfig: { earn_deposit: false } },
    });

    expect(
      screen.queryByTestId("account-positions-start-earning"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId("account-positions-projection"),
    ).toBeInTheDocument();
  });

  it("renders one card per pool, not per supplied token", () => {
    // twoAssetPositions holds ONE pool with TWO supplied assets: one card,
    // not a row per token.
    //
    // PoolCard also carries `pool-card-value-*`, `pool-card-gain-*` and
    // `pool-card-apy-*` child testids, all of which start with "pool-card-"
    // too -- so the card root is matched by its id ending exactly at the pool
    // id, not merely starting with the shared prefix.
    renderTab({ positions: twoAssetPositions });

    expect(screen.getAllByTestId(/^pool-card-[A-Z0-9]+$/)).toHaveLength(1);
    expect(screen.queryByTestId("position-row-USDC")).not.toBeInTheDocument();
  });

  it("lists Earn's pool first, then the other pools by value", () => {
    const THIRD_POOL_ID =
      "CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS";
    const poolAt = (id: string, usd: number) =>
      (
        withSupply([supply({ usdValue: usd })], id) as never as {
          positions: Record<string, unknown>[];
        }
      ).positions.map((p) => ({ ...p, suppliedUsd: usd, netUsd: usd }))[0];
    const positions = {
      ...(twoAssetPositions as object),
      positions: [
        poolAt(OTHER_POOL_ID, 9000),
        poolAt(POOL_ID, 620.16),
        poolAt(THIRD_POOL_ID, 50000),
      ],
    } as never;

    renderTab({ positions });

    expect(
      screen
        .getAllByTestId(/^pool-card-[A-Z0-9]+$/)
        .map((card) => card.getAttribute("data-testid")),
    ).toEqual([
      `pool-card-${POOL_ID}`,
      `pool-card-${THIRD_POOL_ID}`,
      `pool-card-${OTHER_POOL_ID}`,
    ]);
  });

  it("opens the pool's screen when a pool card is tapped", async () => {
    renderTab({ positions: twoAssetPositions, pools: [pool] });

    fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));

    expect(
      await screen.findByTestId("pool-position-screen"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("position-row-USDC")).toBeInTheDocument();
  });

  it("closes the pool's screen from its back arrow without leaving the tab", async () => {
    renderTab({ positions: twoAssetPositions, pools: [pool] });

    fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
    await screen.findByTestId("pool-position-screen");
    fireEvent.click(screen.getByTestId("BackButton"));

    await waitFor(() =>
      expect(
        screen.queryByTestId("pool-position-screen"),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId(`pool-card-${POOL_ID}`)).toBeInTheDocument();
  });

  it("opens a supplied token's screen over the pool's, on Your position", async () => {
    renderTab({ positions: twoAssetPositions, pools: [pool] });

    fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
    fireEvent.click(await screen.findByTestId("position-row-USDC"));

    expect(
      await screen.findByTestId("token-position-screen"),
    ).toBeInTheDocument();
    // The pool's screen is "Position details"; a token's is named for it
    // ("USDC position"). The i18n mock returns keys uninterpolated.
    expect(screen.getByText("{{tokenCode}} position")).toBeInTheDocument();
    // Principal and interest: 500.12 = 500.00 deposited + 0.12 earned.
    expect(
      screen.getByTestId("earn-position-deposit-usd-USDC"),
    ).toHaveTextContent("$500.00");
    expect(
      screen.getByTestId("earn-position-earnings-usd-USDC"),
    ).toHaveTextContent("+$0.12");
    expect(screen.getByTestId("position-tab-your_position")).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  // A position that lost value reads as a loss, in grey, on every figure.
  it("greys a token's loss and signs its earnings negative", async () => {
    renderTab({
      positions: withSupply([
        supply({ interestEarned: "-97881", interestEarnedUsd: -1.5 }),
      ]),
      pools: [pool],
    });

    fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
    expect(await screen.findByTestId("pool-position-gain")).toHaveClass(
      "PositionScreen__gain--loss",
    );
    fireEvent.click(await screen.findByTestId("position-row-USDC"));

    const gain = await screen.findByTestId("token-position-gain");
    expect(gain).toHaveTextContent(/^-\$1\.50/);
    expect(gain).toHaveClass("PositionScreen__gain--loss");
    const earnings = screen.getByTestId("earn-position-earnings-usd-USDC");
    expect(earnings).toHaveTextContent("-$1.50");
    expect(earnings).not.toHaveTextContent("+");
    expect(earnings).toHaveClass("PositionScreen__positive--loss");
  });

  // Blend's rounding can leave a fresh deposit a unit or two short. No figure
  // reads "-$0.00" or turns grey for it; the exact token amount stays.
  it("reads a loss too small to show as none, keeping its exact tokens", async () => {
    renderTab({
      positions: withSupply([
        supply({ interestEarned: "-2", interestEarnedUsd: -0.0000002 }),
      ]),
      pools: [pool],
    });

    const badge = await screen.findByTestId(`pool-card-gain-${POOL_ID}`);
    expect(badge).toHaveTextContent("+0.00%");
    expect(badge).not.toHaveClass("PositionPoolCard__gain--loss");
    fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
    const poolGain = await screen.findByTestId("pool-position-gain");
    expect(poolGain).toHaveTextContent("+$0.00 (0.00%)");
    expect(poolGain).not.toHaveClass("PositionScreen__gain--loss");
    fireEvent.click(await screen.findByTestId("position-row-USDC"));

    const gain = await screen.findByTestId("token-position-gain");
    expect(gain).toHaveTextContent("+$0.00 (0.00%)");
    expect(gain).not.toHaveClass("PositionScreen__gain--loss");
    const earnings = screen.getByTestId("earn-position-earnings-usd-USDC");
    expect(earnings).toHaveTextContent("+$0.00");
    expect(earnings).not.toHaveClass("PositionScreen__positive--loss");
    expect(screen.getByText("-0.0000002 USDC")).toBeInTheDocument();
  });

  it("switches to Overview, with the pool's links", async () => {
    renderTab({ positions: twoAssetPositions, pools: [pool] });

    fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
    fireEvent.click(await screen.findByTestId("position-row-USDC"));
    fireEvent.click(await screen.findByTestId("position-tab-overview"));

    expect(screen.getByTestId("token-position-overview")).toBeInTheDocument();
    expect(screen.getByTestId("token-position-blend-link")).toBeInTheDocument();
    expect(
      screen.getByTestId("token-position-explorer-link"),
    ).toBeInTheDocument();
  });

  // Home re-reads positions and History as a token's screen opens, so its
  // figures and Activity are current. The pool's screen opens from the tab,
  // which is already fresh.
  it("re-reads the position when a token's screen opens, not a pool's", async () => {
    const onTokenPositionOpen = jest.fn();
    renderTab({
      positions: twoAssetPositions,
      pools: [pool],
      onTokenPositionOpen,
    });

    fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
    await screen.findByTestId("pool-position-screen");
    expect(onTokenPositionOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("position-row-USDC"));

    expect(onTokenPositionOpen).toHaveBeenCalledTimes(1);
  });

  // The supported pool's token screen holds the pool's Overview, so opening it
  // counts as opening the pool's details, as on mobile. Another pool's has no
  // Overview: its tap counts as a row tap alone.
  const poolDetailsOpenedCalls = () =>
    (emitMetric as jest.Mock).mock.calls.filter(
      ([name]) => name === METRIC_NAMES.earnPoolDetailsOpened,
    );

  it("counts opening the supported pool's token screen as opening its details", async () => {
    renderTab({ positions: twoAssetPositions, pools: [pool] });

    fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
    fireEvent.click(await screen.findByTestId("position-row-USDC"));

    expect(poolDetailsOpenedCalls()).toEqual([
      [
        METRIC_NAMES.earnPoolDetailsOpened,
        expect.objectContaining({ pool_id: POOL_ID, source: "position_row" }),
      ],
    ]);
  });

  it("counts another pool's token screen as a row tap alone", async () => {
    renderTab({
      positions: withSupply([supply()], OTHER_POOL_ID),
      pools: [pool],
    });

    fireEvent.click(screen.getByTestId(`pool-card-${OTHER_POOL_ID}`));
    fireEvent.click(await screen.findByTestId("position-row-USDC"));

    expect(emitMetric).toHaveBeenCalledWith(
      METRIC_NAMES.positionRowSelected,
      expect.objectContaining({ pool_id: OTHER_POOL_ID }),
    );
    expect(poolDetailsOpenedCalls()).toEqual([]);
  });

  // Overview describes depositing into the pool, which only the supported pool
  // takes; another pool's token shows its position alone.
  it("shows only Your position, without tabs, on a token in a pool Varial doesn't support", async () => {
    renderTab({
      positions: withSupply([supply()], OTHER_POOL_ID),
      pools: [pool],
      state: { remoteConfig: { earn_deposit: true, isInitialized: true } },
    });

    fireEvent.click(screen.getByTestId(`pool-card-${OTHER_POOL_ID}`));
    fireEvent.click(await screen.findByTestId("position-row-USDC"));
    await screen.findByTestId("token-position-screen");

    expect(screen.queryByTestId("position-tabs")).not.toBeInTheDocument();
    expect(
      screen.getByTestId("earn-position-deposit-usd-USDC"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("token-position-overview"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("token-position-deposit"),
    ).not.toBeInTheDocument();
  });

  // The tabs follow the pool alone, not whether Deposit shows right now, so
  // they never pop in or out while the flag or the catalog loads.
  it("keeps Fixed v2.1's tabs with deposits off and no catalog yet", async () => {
    renderTab({ positions: twoAssetPositions, pools: [] });

    fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
    fireEvent.click(await screen.findByTestId("position-row-USDC"));

    expect(await screen.findByTestId("position-tabs")).toBeInTheDocument();
  });

  describe("depositing", () => {
    const flagOn = {
      remoteConfig: { earn_deposit: true, isInitialized: true },
    };

    it("deposits into the token's own pool from its screen", async () => {
      const onDeposit = jest.fn();
      renderTab({
        positions: twoAssetPositions,
        pools: [pool],
        onDeposit,
        state: flagOn,
      });

      fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
      // A pool taking deposits says nothing about freezing.
      await screen.findByTestId("pool-position-footer");
      expect(
        screen.queryByTestId("earn-pool-frozen-notice"),
      ).not.toBeInTheDocument();
      fireEvent.click(await screen.findByTestId("position-row-USDC"));
      expect(
        within(
          await screen.findByTestId("token-position-footer"),
        ).queryByTestId("earn-pool-frozen-notice"),
      ).not.toBeInTheDocument();
      fireEvent.click(await screen.findByTestId("token-position-deposit"));

      expect(onDeposit).toHaveBeenCalledWith(
        expect.objectContaining({ assetId: USDC_SAC, poolId: POOL_ID }),
        pool,
      );
    });

    it("offers no Deposit on a token in a pool Earn doesn't offer", async () => {
      // Earn deposits only into its own vetted pool; the picker lists no
      // other, so this entry must not open one either.
      renderTab({
        positions: withSupply([supply()], OTHER_POOL_ID),
        pools: [{ ...pool, id: OTHER_POOL_ID }],
        state: flagOn,
      });

      fireEvent.click(screen.getByTestId(`pool-card-${OTHER_POOL_ID}`));
      await screen.findByTestId("pool-position-screen");
      expect(
        screen.queryByTestId("pool-position-deposit"),
      ).not.toBeInTheDocument();
      fireEvent.click(await screen.findByTestId("position-row-USDC"));
      await screen.findByTestId("token-position-screen");
      expect(
        screen.queryByTestId("token-position-deposit"),
      ).not.toBeInTheDocument();
    });

    it("opens Earn from the pool's own Deposit, pinned under its tokens", async () => {
      const onPoolDeposit = jest.fn();
      renderTab({
        positions: twoAssetPositions,
        pools: [pool],
        onPoolDeposit,
        state: flagOn,
      });

      fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
      const footer = await screen.findByTestId("pool-position-footer");
      fireEvent.click(within(footer).getByTestId("pool-position-deposit"));

      expect(onPoolDeposit).toHaveBeenCalledTimes(1);
    });

    // Unlike a token's Deposit, which prefills its pool from the catalog, the
    // pool's opens Earn's picker, which reads its own catalog, as the Deposit
    // under the cards does. As on mobile.
    it("offers the pool's Deposit before the catalog has loaded, but not a token's", async () => {
      renderTab({ positions: twoAssetPositions, pools: [], state: flagOn });

      fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
      await screen.findByTestId("pool-position-screen");
      expect(screen.getByTestId("pool-position-deposit")).toBeEnabled();

      fireEvent.click(await screen.findByTestId("position-row-USDC"));
      await screen.findByTestId("token-position-screen");
      expect(
        screen.queryByTestId("token-position-deposit"),
      ).not.toBeInTheDocument();
    });

    it("badges a frozen pool's card", () => {
      renderTab({
        positions: twoAssetPositions,
        pools: [{ ...pool, status: "FROZEN" }],
        state: flagOn,
      });

      expect(
        screen.getByTestId(`pool-card-frozen-${POOL_ID}`),
      ).toHaveTextContent("Frozen");
    });

    it.each([
      ["taking deposits", "ACTIVE"],
      ["with no status yet", null],
    ])("shows no badge on a pool %s", (_, status) => {
      renderTab({
        positions: twoAssetPositions,
        pools: [{ ...pool, status }],
        state: flagOn,
      });

      expect(
        screen.queryByTestId(`pool-card-frozen-${POOL_ID}`),
      ).not.toBeInTheDocument();
    });

    // As on a token's screen and on mobile.
    it("keeps the pool's Deposit in view but disabled, under a notice saying why, while the pool is frozen", async () => {
      renderTab({
        positions: twoAssetPositions,
        pools: [{ ...pool, status: "FROZEN" }],
        state: flagOn,
      });

      fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));

      // Pinned to the footer with Deposit, so it never scrolls away, and said
      // once: not again under the figures.
      const footer = await screen.findByTestId("pool-position-footer");
      expect(
        within(footer).getByTestId("pool-position-deposit"),
      ).toBeDisabled();
      expect(
        within(screen.getByTestId("pool-position-screen")).queryByTestId(
          "earn-pool-frozen-notice",
        ),
      ).not.toBeInTheDocument();
      fireEvent.click(within(footer).getByTestId("earn-pool-frozen-notice"));

      const sheet = openFrozenSheet();
      expect(emitMetric).toHaveBeenCalledWith(
        METRIC_NAMES.earnPoolFrozenInfoOpened,
        expect.objectContaining({
          pool_id: POOL_ID,
          pool_status: "FROZEN",
          source: "pool_card",
        }),
      );

      // Got it closes the sheet alone: the position stays useful.
      const action = within(sheet).getByTestId("earn-pool-frozen-sheet-action");
      expect(action).toHaveTextContent("Got it");
      fireEvent.click(action);
      expect(hasOpenFrozenSheet()).toBe(false);
      expect(screen.getByTestId("pool-position-screen")).toBeInTheDocument();
    });

    it("keeps a token's Deposit in view but disabled, under a notice, while the pool is frozen", async () => {
      renderTab({
        positions: twoAssetPositions,
        pools: [{ ...pool, status: "FROZEN" }],
        state: flagOn,
      });

      fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
      fireEvent.click(await screen.findByTestId("position-row-USDC"));

      // Pinned to the footer with Deposit, so it never scrolls away.
      const footer = await screen.findByTestId("token-position-footer");
      expect(
        within(footer).getByTestId("token-position-deposit"),
      ).toBeDisabled();
      fireEvent.click(within(footer).getByTestId("earn-pool-frozen-notice"));

      const sheet = openFrozenSheet();
      expect(emitMetric).toHaveBeenCalledWith(
        METRIC_NAMES.earnPoolFrozenInfoOpened,
        expect.objectContaining({
          pool_id: POOL_ID,
          pool_status: "FROZEN",
          source: "position_row",
        }),
      );

      fireEvent.click(
        within(sheet).getByTestId("earn-pool-frozen-sheet-action"),
      );
      expect(hasOpenFrozenSheet()).toBe(false);
      expect(screen.getByTestId("token-position-screen")).toBeInTheDocument();
    });

    it("explains a frozen pool Earn doesn't offer, but adds no Deposit notice", async () => {
      renderTab({
        positions: withSupply([supply()], OTHER_POOL_ID),
        pools: [{ ...pool, id: OTHER_POOL_ID, status: "FROZEN" }],
        state: flagOn,
      });

      // The pool's status is the pool's, whoever offers deposits into it.
      expect(
        screen.getByTestId(`pool-card-frozen-${OTHER_POOL_ID}`),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByTestId(`pool-card-${OTHER_POOL_ID}`));
      // No Deposit to sit above, so the notice sits under the figures.
      const poolScreen = await screen.findByTestId("pool-position-screen");
      expect(
        screen.queryByTestId("pool-position-footer"),
      ).not.toBeInTheDocument();
      expect(
        within(poolScreen).getByTestId("earn-pool-frozen-notice"),
      ).toBeInTheDocument();

      // No Deposit on its tokens, so no notice explaining one.
      fireEvent.click(await screen.findByTestId("position-row-USDC"));
      await screen.findByTestId("token-position-screen");
      expect(
        screen.queryByTestId("token-position-footer"),
      ).not.toBeInTheDocument();
    });

    it("explains a frozen pool with the flag off, but adds no Deposit notice", async () => {
      renderTab({
        positions: twoAssetPositions,
        pools: [{ ...pool, status: "FROZEN" }],
      });

      expect(
        screen.getByTestId(`pool-card-frozen-${POOL_ID}`),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
      const poolScreen = await screen.findByTestId("pool-position-screen");
      expect(
        within(poolScreen).getByTestId("earn-pool-frozen-notice"),
      ).toBeInTheDocument();

      fireEvent.click(await screen.findByTestId("position-row-USDC"));
      await screen.findByTestId("token-position-screen");
      expect(
        screen.queryByTestId("token-position-footer"),
      ).not.toBeInTheDocument();
    });

    it("says why from the Deposit button instead of opening Earn", () => {
      const onDepositUnavailable = jest.fn();
      renderTab({
        positions: twoAssetPositions,
        pools: [pool],
        state: flagOn,
        onDepositUnavailable,
      });

      fireEvent.click(screen.getByTestId("positions-deposit-btn"));

      expect(onDepositUnavailable).toHaveBeenCalledWith("positions_pill");
      expect(screen.getByTestId("location-probe")).toHaveTextContent(/^\/$/);
    });

    it("says why from Start Earning instead of opening Earn, still counting the tap", () => {
      const onDepositUnavailable = jest.fn();
      const onStartEarning = jest.fn();
      renderTab({
        positions: noPositions,
        state: flagOn,
        onStartEarning,
        onDepositUnavailable,
      });

      fireEvent.click(screen.getByTestId("account-positions-start-earning"));

      expect(onStartEarning).toHaveBeenCalledTimes(1);
      expect(onDepositUnavailable).toHaveBeenCalledWith("positions_empty");
      expect(screen.getByTestId("location-probe")).toHaveTextContent(/^\/$/);
    });

    it("ends the list with a Deposit button into Earn", () => {
      renderTab({ positions: twoAssetPositions, pools: [pool], state: flagOn });

      const pill = screen.getByTestId("positions-deposit-btn");
      expect(pill).toHaveAttribute(
        "href",
        expect.stringContaining("source=positions_pill"),
      );
      fireEvent.click(pill);
      expect(screen.getByTestId("location-probe")).toHaveTextContent("/earn");
    });

    it("offers no Deposit anywhere with the flag off", async () => {
      renderTab({ positions: twoAssetPositions, pools: [pool] });

      expect(
        screen.queryByTestId("positions-deposit-btn"),
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
      await screen.findByTestId("pool-position-screen");
      expect(
        screen.queryByTestId("pool-position-deposit"),
      ).not.toBeInTheDocument();
      fireEvent.click(await screen.findByTestId("position-row-USDC"));
      await screen.findByTestId("token-position-screen");
      expect(
        screen.queryByTestId("token-position-deposit"),
      ).not.toBeInTheDocument();
    });
  });

  it("lists the token's deposits from the history Home already loaded", async () => {
    const operation = {
      id: "9",
      type: "invoke_host_function",
      transaction_successful: true,
      created_at: "2026-08-28T12:00:00Z",
      transaction_hash: "hash-9",
      transaction_attr: {
        envelope_xdr: depositEnvelope(USDC_SAC, "5000000000"),
      },
      asset_balance_changes: [],
    };
    renderTab({
      positions: twoAssetPositions,
      pools: [pool],
      state: {
        auth: { publicKey: TEST_PUBLIC_KEY },
        cache: {
          historyData: { PUBLIC: { [TEST_PUBLIC_KEY]: [operation] } },
        },
      },
    });

    fireEvent.click(screen.getByTestId(`pool-card-${POOL_ID}`));
    fireEvent.click(await screen.findByTestId("position-row-USDC"));

    const rows = await screen.findAllByTestId("position-activity-row");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("+500.00 USDC");
  });
});

/** A deposit envelope for `submit` on POOL_ID, as History joins it. */
function depositEnvelope(assetId: string, amount: string) {
  return new TransactionBuilder(new Account(TEST_PUBLIC_KEY, "1"), {
    fee: BASE_FEE,
    networkPassphrase: Networks.PUBLIC,
  })
    .addOperation(
      buildBlendSubmitOp({
        poolId: POOL_ID,
        publicKey: TEST_PUBLIC_KEY,
        requests: [
          buildBlendRequestScVal({
            assetId,
            amount,
            requestType: BlendRequestType.SupplyCollateral,
            networkPassphrase: Networks.PUBLIC,
          }),
        ],
        networkPassphrase: Networks.PUBLIC,
      }),
    )
    .setTimeout(30)
    .build()
    .toXDR();
}
