import React from "react";
import { useLocation } from "react-router-dom";
import { Icon } from "@stellar/design-system";
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import BigNumber from "bignumber.js";

import { MAINNET_NETWORK_DETAILS, NETWORKS } from "@shared/constants/stellar";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { AssetType } from "@shared/api/types/account-balance";
import { BlendCatalogPool } from "@shared/api/types/blend";
import * as ApiInternal from "@shared/api/internal";
import { AccountPositions } from "popup/components/account/AccountPositions";
import {
  getTestStore,
  liquidityRead,
  TEST_PUBLIC_KEY,
  TEST_REMOTE_CONFIG,
  Wrapper,
} from "popup/__testHelpers__";
import {
  AwaitedPositionChange,
  initialState as earnInitialState,
  saveAwaitedPositionChange,
} from "popup/ducks/earn";
import { reducer as cacheReducer } from "popup/ducks/cache";
import { emitMetric } from "helpers/metrics";
import {
  readBlendReserveLiquidity,
  WithdrawLiquidityRead,
} from "popup/helpers/blendLiquidity";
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
const EURC_SAC = "CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV";
// A Soroban-only token: no classic asset behind it, so no default decimals.
const SOROBAN_TOKEN =
  "CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR";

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
        publicKey={TEST_PUBLIC_KEY}
        projectedUsd={null}
        bestApy={null}
        onStartEarning={() => {}}
        pools={[]}
        onDeposit={() => {}}
        onPoolDeposit={() => {}}
        onTokenPositionOpen={() => {}}
        heldBalances={null}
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

jest.mock("popup/helpers/blendLiquidity", () => ({
  ...jest.requireActual("popup/helpers/blendLiquidity"),
  readBlendReserveLiquidity: jest.fn(),
}));

const mockReadLiquidity = readBlendReserveLiquidity as jest.MockedFunction<
  typeof readBlendReserveLiquidity
>;

// Manage Assets' add-token review, which its own suites cover. Here it
// stands in with what the token screen hands it, and its exits.
jest.mock(
  "popup/components/manageAssets/ManageAssetRows/ChangeTrustInternal",
  () => ({
    ChangeTrustInternal: ({
      asset,
      addTrustline,
      publicKey,
      onCancel,
      onTransactionSuccess,
    }: {
      asset: {
        code: string;
        issuer: string;
        image: string | null;
        domain: string | null;
      };
      addTrustline: boolean;
      publicKey: string;
      onCancel: () => void;
      onTransactionSuccess: () => void;
    }) => (
      <div
        data-testid="add-trustline-sheet"
        data-code={asset.code}
        data-issuer={asset.issuer}
        data-image={String(asset.image)}
        data-domain={String(asset.domain)}
        data-add-trustline={String(addTrustline)}
        data-public-key={publicKey}
      >
        <button type="button" onClick={onTransactionSuccess}>
          trustline added
        </button>
        <button type="button" onClick={onCancel}>
          close sheet
        </button>
      </div>
    ),
  }),
);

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

  describe("withdrawing", () => {
    const depositOn = {
      remoteConfig: {
        ...TEST_REMOTE_CONFIG,
        positions_enabled: true,
        earn_deposit: true,
      },
    };
    const withdrawOn = {
      remoteConfig: { ...depositOn.remoteConfig, earn_withdraw: true },
    };
    // What a read finds the app can offer, raw. USDC's position is
    // 5001223000 (500.1223 USDC).
    const LIMITED = liquidityRead(BigInt("2800000000"));
    const NONE = liquidityRead(BigInt(0));
    const ENOUGH = liquidityRead(BigInt("9000000000"));

    const threeTokenPositions = withSupply([
      supply(),
      supply({ assetId: XLM_SAC, symbol: null, name: null, usdValue: 120.04 }),
      supply({ assetId: EURC_SAC, symbol: "EURC", name: null, usdValue: 60.5 }),
    ]);

    /** Each token's read answers with its value; unknown when left out. */
    const answerReads = (reads: Record<string, WithdrawLiquidityRead | null>) =>
      mockReadLiquidity.mockImplementation(
        async ({ assetId }) => reads[assetId] ?? null,
      );

    /** Lets every read the screens started land. */
    const settleReads = () =>
      act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });

    const openPool = async (poolId = POOL_ID) => {
      fireEvent.click(screen.getByTestId(`pool-card-${poolId}`));
      return screen.findByTestId("pool-position-screen");
    };

    const openToken = async (code = "USDC") => {
      fireEvent.click(await screen.findByTestId(`position-row-${code}`));
      return screen.findByTestId("token-position-screen");
    };

    /**
     * The open withdrawal sheet of `kind`. Both screens render their own, so
     * closed copies stay mounted under the open one.
     */
    const openWithdrawSheet = (kind: string) => {
      const open = screen
        .getAllByTestId(`withdraw-info-sheet-${kind}`)
        .filter((sheet) =>
          sheet.closest(".SlideupModal")?.classList.contains("open"),
        );
      expect(open).toHaveLength(1);
      return open[0];
    };

    /** Each `earn.withdraw_limited_info_opened`, by its properties. */
    const infoSheetsOpened = () =>
      (emitMetric as jest.Mock).mock.calls
        .filter(([name]) => name === METRIC_NAMES.earnWithdrawLimitedInfoOpened)
        .map(([, props]) => props);

    /** What SDS draws for an icon, to tell which one an element shows. */
    const drawnIcon = (icon: React.ReactElement) =>
      render(icon, { container: document.createElement("div") }).container
        .innerHTML;

    beforeEach(() => {
      mockReadLiquidity.mockReset();
      mockReadLiquidity.mockResolvedValue(null);
    });

    describe("on a pool's screen", () => {
      it("labels a limited and an unavailable token, and keeps a normal one's APY", async () => {
        answerReads({
          [USDC_SAC]: LIMITED,
          [XLM_SAC]: NONE,
          [EURC_SAC]: ENOUGH,
        });
        renderTab({
          positions: threeTokenPositions,
          pools: [pool],
          state: withdrawOn,
        });

        await openPool();

        const limited = await screen.findByTestId("position-row-label-USDC");
        expect(limited).toHaveTextContent("Limited withdrawals");
        expect(limited).toHaveClass("PositionScreen__warning-small");
        const unavailable = await screen.findByTestId("position-row-label-XLM");
        expect(unavailable).toHaveTextContent("Withdrawals unavailable");
        expect(unavailable).toHaveClass("PositionScreen__warning-small");
        expect(
          screen.queryByTestId("position-apy-USDC"),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByTestId("position-apy-XLM"),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByTestId("position-row-label-EURC"),
        ).not.toBeInTheDocument();
        expect(screen.getByTestId("position-apy-EURC")).toHaveClass(
          "PositionScreen__positive-small",
        );
        // A pool taking deposits restricts nothing, whatever its liquidity.
        expect(
          screen.queryByTestId("pool-position-restricted-alert"),
        ).not.toBeInTheDocument();
        // One read per token, all from the pool's screen: Home reads only
        // while Earn's pool is frozen.
        expect(mockReadLiquidity).toHaveBeenCalledTimes(3);
        expect(mockReadLiquidity).toHaveBeenCalledWith(
          expect.objectContaining({ poolId: POOL_ID, assetId: EURC_SAC }),
        );
      });

      // The pool could pay USDC's whole position this ledger, but interest
      // lowers that every ledger: the read offers a margin less.
      it("labels a token by what the read offers, never by what the pool can pay", async () => {
        answerReads({
          [USDC_SAC]: liquidityRead(BigInt("5001000000"), BigInt("5001223000")),
          [XLM_SAC]: ENOUGH,
        });
        renderTab({
          positions: twoAssetPositions,
          pools: [pool],
          state: withdrawOn,
        });

        await openPool();

        expect(
          await screen.findByTestId("position-row-label-USDC"),
        ).toHaveTextContent("Limited withdrawals");
      });

      it("shows the restricted alert while frozen with a token not withdrawable in full, and explains it", async () => {
        answerReads({ [USDC_SAC]: LIMITED, [XLM_SAC]: ENOUGH });
        renderTab({
          positions: twoAssetPositions,
          pools: [{ ...pool, status: "FROZEN" }],
          state: withdrawOn,
        });

        const poolScreen = await openPool();

        const alert = await within(poolScreen).findByTestId(
          "pool-position-restricted-alert",
        );
        expect(alert).toHaveTextContent(
          "Deposits and withdrawals restrictions",
        );
        expect(alert).toHaveTextContent(
          "Deposits are temporarily unavailable. Withdrawals may be limited or unavailable for some tokens.",
        );
        // The whole alert opens the sheet: it has no link of its own.
        expect(alert).not.toHaveTextContent("View details");
        // Deposit stays in view, disabled, without the frozen notice the
        // alert stands in for.
        const footer = screen.getByTestId("pool-position-footer");
        expect(
          within(footer).getByTestId("pool-position-deposit"),
        ).toBeDisabled();
        expect(
          screen.queryByTestId("earn-pool-frozen-notice"),
        ).not.toBeInTheDocument();

        fireEvent.click(alert);

        const sheet = openWithdrawSheet("restricted");
        expect(sheet).toHaveTextContent(
          "Why are deposits and withdrawals restricted?",
        );
        expect(sheet).toHaveTextContent(
          "This pool is currently frozen and isn't accepting new deposits.",
        );
        fireEvent.click(
          within(sheet).getByTestId("withdraw-info-sheet-action"),
        );
        expect(sheet.closest(".SlideupModal")).toHaveClass("closed");
        expect(poolScreen).toBeInTheDocument();
      });

      it("keeps the frozen notice, and no alert, while every token can be withdrawn in full", async () => {
        // An unknown read counts as normal: it never claims a restriction.
        answerReads({ [USDC_SAC]: ENOUGH, [XLM_SAC]: null });
        renderTab({
          positions: twoAssetPositions,
          pools: [{ ...pool, status: "FROZEN" }],
          state: withdrawOn,
        });

        await openPool();
        await settleReads();

        expect(
          screen.queryByTestId("pool-position-restricted-alert"),
        ).not.toBeInTheDocument();
        expect(
          within(screen.getByTestId("pool-position-footer")).getByTestId(
            "earn-pool-frozen-notice",
          ),
        ).toBeInTheDocument();
      });
    });

    describe("on a token's screen", () => {
      it("says when a token can be withdrawn only in part, and explains it with its figures", async () => {
        answerReads({ [USDC_SAC]: LIMITED, [XLM_SAC]: ENOUGH });
        renderTab({
          positions: twoAssetPositions,
          pools: [pool],
          state: withdrawOn,
          onWithdraw: jest.fn(),
        });
        await openPool();
        await openToken();

        const footer = screen.getByTestId("token-position-footer");
        const line = await within(footer).findByTestId(
          "token-position-withdraw-line",
        );
        expect(line).toHaveTextContent("Withdrawals temporarily limited");
        // The info icon: the alert icon is the frozen notice's.
        expect(
          within(line).getByTestId("token-position-withdraw-line-info-icon")
            .innerHTML,
        ).toBe(drawnIcon(<Icon.InfoCircle />));
        // What can be withdrawn still can be, beside an untouched Deposit.
        const withdraw = within(footer).getByTestId("token-position-withdraw");
        expect(withdraw).toBeEnabled();
        expect(withdraw).toHaveClass("Button--tertiary");
        const deposit = within(footer).getByTestId("token-position-deposit");
        expect(deposit).toBeEnabled();
        expect(deposit).toHaveClass("Button--secondary");
        expect(
          screen.queryByTestId("token-position-restricted-alert"),
        ).not.toBeInTheDocument();

        fireEvent.click(line);

        const sheet = openWithdrawSheet("limited");
        expect(sheet).toHaveTextContent("Why is my withdrawal limited?");
        expect(
          within(sheet).getByTestId("withdraw-info-sheet-total"),
        ).toHaveTextContent("500.1223 USDC");
        expect(
          within(sheet).getByTestId("withdraw-info-sheet-available"),
        ).toHaveTextContent("280.00 USDC");
      });

      it("says when a token can't be withdrawn at all, and disables Withdraw", async () => {
        answerReads({ [USDC_SAC]: NONE, [XLM_SAC]: ENOUGH });
        renderTab({
          positions: twoAssetPositions,
          pools: [pool],
          state: withdrawOn,
          onWithdraw: jest.fn(),
        });
        await openPool();
        await openToken();

        const footer = screen.getByTestId("token-position-footer");
        const line = await within(footer).findByTestId(
          "token-position-withdraw-line",
        );
        expect(line).toHaveTextContent("Withdrawals temporarily unavailable");
        // The info icon: the alert icon is the frozen notice's.
        expect(
          within(line).getByTestId("token-position-withdraw-line-info-icon")
            .innerHTML,
        ).toBe(drawnIcon(<Icon.InfoCircle />));
        const withdraw = within(footer).getByTestId("token-position-withdraw");
        expect(withdraw).toBeDisabled();
        expect(withdraw).toHaveClass("Button--tertiary");
        expect(
          within(footer).getByTestId("token-position-deposit"),
        ).toBeEnabled();

        fireEvent.click(line);

        const sheet = openWithdrawSheet("unavailable");
        expect(sheet).toHaveTextContent("Why can't I withdraw?");
        expect(
          within(sheet).getByTestId("withdraw-info-sheet-total"),
        ).toHaveTextContent("500.1223 USDC");
        expect(
          within(sheet).getByTestId("withdraw-info-sheet-available"),
        ).toHaveTextContent("0.00 USDC");
      });

      it("alerts that a frozen pool restricts a limited token, in place of any footer line", async () => {
        answerReads({ [USDC_SAC]: LIMITED, [XLM_SAC]: ENOUGH });
        renderTab({
          positions: twoAssetPositions,
          pools: [{ ...pool, status: "FROZEN" }],
          state: withdrawOn,
          onWithdraw: jest.fn(),
        });
        await openPool();
        const tokenScreen = await openToken();

        const alert = await within(tokenScreen).findByTestId(
          "token-position-restricted-alert",
        );
        expect(alert).toHaveTextContent(
          "Deposits and withdrawals restrictions",
        );
        expect(alert).toHaveTextContent(
          "Deposits are temporarily unavailable. Only partial withdrawals are available. View details",
        );
        const footer = screen.getByTestId("token-position-footer");
        expect(
          within(footer).queryByTestId("token-position-withdraw-line"),
        ).not.toBeInTheDocument();
        expect(
          within(footer).queryByTestId("earn-pool-frozen-notice"),
        ).not.toBeInTheDocument();
        expect(
          within(footer).getByTestId("token-position-deposit"),
        ).toBeDisabled();
        // With Deposit disabled, Withdraw is the screen's action.
        const withdraw = within(footer).getByTestId("token-position-withdraw");
        expect(withdraw).toBeEnabled();
        expect(withdraw).toHaveClass("Button--secondary");

        fireEvent.click(alert);

        const sheet = openWithdrawSheet("restricted");
        expect(sheet).toHaveTextContent(
          "Why are deposits and withdrawals restricted?",
        );
        expect(
          within(sheet).queryByTestId("withdraw-info-sheet-total"),
        ).not.toBeInTheDocument();
      });

      it("alerts that a frozen pool with no liquidity for the token takes neither", async () => {
        answerReads({ [USDC_SAC]: NONE, [XLM_SAC]: ENOUGH });
        renderTab({
          positions: twoAssetPositions,
          pools: [{ ...pool, status: "FROZEN" }],
          state: withdrawOn,
          onWithdraw: jest.fn(),
        });
        await openPool();
        const tokenScreen = await openToken();

        const alert = await within(tokenScreen).findByTestId(
          "token-position-restricted-alert",
        );
        expect(alert).toHaveTextContent("Deposits and withdrawals unavailable");
        expect(alert).toHaveTextContent(
          "This pool is frozen and has insufficient liquidity for withdrawals. View details",
        );
        const footer = screen.getByTestId("token-position-footer");
        expect(
          within(footer).queryByTestId("token-position-withdraw-line"),
        ).not.toBeInTheDocument();
        expect(
          within(footer).queryByTestId("earn-pool-frozen-notice"),
        ).not.toBeInTheDocument();
        expect(
          within(footer).getByTestId("token-position-deposit"),
        ).toBeDisabled();
        const withdraw = within(footer).getByTestId("token-position-withdraw");
        expect(withdraw).toBeDisabled();
        expect(withdraw).toHaveClass("Button--secondary");

        fireEvent.click(alert);

        const sheet = openWithdrawSheet("restricted_unavailable");
        expect(sheet).toHaveTextContent("Why can't I deposit or withdraw?");
        expect(
          within(sheet).queryByTestId("withdraw-info-sheet-total"),
        ).not.toBeInTheDocument();
      });

      it("keeps the frozen notice over a disabled Deposit while the token can be withdrawn in full", async () => {
        answerReads({ [USDC_SAC]: ENOUGH, [XLM_SAC]: ENOUGH });
        renderTab({
          positions: twoAssetPositions,
          pools: [{ ...pool, status: "FROZEN" }],
          state: withdrawOn,
          onWithdraw: jest.fn(),
        });
        await openPool();
        await openToken();
        await settleReads();

        const footer = screen.getByTestId("token-position-footer");
        expect(
          within(footer).getByTestId("earn-pool-frozen-notice"),
        ).toBeInTheDocument();
        expect(
          within(footer).queryByTestId("token-position-withdraw-line"),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByTestId("token-position-restricted-alert"),
        ).not.toBeInTheDocument();
        expect(
          within(footer).getByTestId("token-position-deposit"),
        ).toBeDisabled();
        const withdraw = within(footer).getByTestId("token-position-withdraw");
        expect(withdraw).toBeEnabled();
        expect(withdraw).toHaveClass("Button--secondary");
      });

      it("shows the line before the host offers Withdraw itself", async () => {
        answerReads({ [USDC_SAC]: LIMITED, [XLM_SAC]: ENOUGH });
        renderTab({
          positions: twoAssetPositions,
          pools: [pool],
          state: withdrawOn,
        });
        await openPool();
        await openToken();

        const footer = screen.getByTestId("token-position-footer");
        expect(
          await within(footer).findByTestId("token-position-withdraw-line"),
        ).toHaveTextContent("Withdrawals temporarily limited");
        expect(
          within(footer).queryByTestId("token-position-withdraw"),
        ).not.toBeInTheDocument();
        expect(
          within(footer).getByTestId("token-position-deposit"),
        ).toBeEnabled();
      });

      it.each([
        [
          "its decimals are unknown",
          supply({
            assetId: SOROBAN_TOKEN,
            symbol: "TKN",
            name: null,
            decimals: null,
          }),
          "TKN",
        ],
        ["it has no raw total", supply({ totalTokens: "1.5" }), "USDC"],
      ])(
        "disables Withdraw when %s, as its amounts can't be converted",
        async (_, row, code) => {
          renderTab({
            positions: withSupply([row]),
            pools: [pool],
            state: withdrawOn,
            onWithdraw: jest.fn(),
          });
          await openPool();
          await openToken(code);
          await settleReads();

          expect(screen.getByTestId("token-position-withdraw")).toBeDisabled();
        },
      );

      it("offers Withdraw alone, across the footer, in a pool Earn doesn't deposit into", async () => {
        const onWithdraw = jest.fn();
        renderTab({
          positions: withSupply([supply()], OTHER_POOL_ID),
          pools: [{ ...pool, id: OTHER_POOL_ID }],
          state: withdrawOn,
          onWithdraw,
        });
        await openPool(OTHER_POOL_ID);
        await openToken();

        const footer = screen.getByTestId("token-position-footer");
        expect(
          within(footer).queryByTestId("token-position-deposit"),
        ).not.toBeInTheDocument();
        const withdraw = within(footer).getByTestId("token-position-withdraw");
        expect(withdraw).toHaveClass("Button--secondary");
        expect(withdraw).toHaveClass("Button--full-width");
        await settleReads();
        fireEvent.click(withdraw);

        expect(onWithdraw).toHaveBeenCalledWith(
          expect.objectContaining({ assetId: USDC_SAC, poolId: OTHER_POOL_ID }),
          expect.objectContaining({ id: OTHER_POOL_ID }),
        );
      });

      // A deposit or withdrawal that has landed but that Positions may not
      // show yet. Until Home sees it, the token's row holds the amounts from
      // before it, and a withdrawal would start from them.
      describe("while Home waits for a change to a position", () => {
        // The screen reads whose change it is, never its bar.
        const WITHDRAWAL: AwaitedPositionChange = {
          kind: "withdraw",
          publicKey: TEST_PUBLIC_KEY,
          network: MAINNET_NETWORK_DETAILS.network,
          poolId: POOL_ID,
          assetId: USDC_SAC,
          maxTokens: "300",
          expiresAt: Number.MAX_SAFE_INTEGER,
        };
        const DEPOSIT: AwaitedPositionChange = {
          kind: "deposit",
          publicKey: TEST_PUBLIC_KEY,
          network: MAINNET_NETWORK_DETAILS.network,
          poolId: POOL_ID,
          assetId: USDC_SAC,
          minTokens: "750",
          expiresAt: Number.MAX_SAFE_INTEGER,
        };

        /** USDC's screen, its liquidity read settled, while Home awaits `change`. */
        const openAwaiting = async ({
          change,
          onWithdraw = jest.fn(),
          state = {},
        }: {
          change: AwaitedPositionChange;
          onWithdraw?: jest.Mock;
          state?: Record<string, unknown>;
        }) => {
          renderTab({
            positions: twoAssetPositions,
            pools: [pool],
            state: {
              ...withdrawOn,
              earn: { ...earnInitialState, awaitedPositionChange: change },
              ...state,
            },
            onWithdraw,
          });
          await openPool();
          await openToken();
          await settleReads();
          return screen.getByTestId("token-position-footer");
        };

        it.each([
          ["withdrawal", WITHDRAWAL],
          ["deposit", DEPOSIT],
        ])(
          "holds Withdraw back, loading, through a %s on this token, leaving Deposit as it is",
          async (_, change) => {
            const onWithdraw = jest.fn();
            const footer = await openAwaiting({ change, onWithdraw });

            const withdraw = within(footer).getByTestId(
              "token-position-withdraw",
            );
            expect(withdraw).toBeDisabled();
            expect(withdraw.querySelector(".Loader")).not.toBeNull();
            expect(
              within(footer).getByTestId("token-position-deposit"),
            ).toBeEnabled();
            fireEvent.click(withdraw);
            expect(onWithdraw).not.toHaveBeenCalled();
          },
        );

        it.each([
          ["another token", { assetId: XLM_SAC }],
          ["another pool", { poolId: OTHER_POOL_ID }],
          ["another account", { publicKey: "GOTHER" }],
          ["another network", { network: NETWORKS.TESTNET }],
        ])("leaves Withdraw on through a change to %s", async (_, over) => {
          const footer = await openAwaiting({
            change: { ...WITHDRAWAL, ...over },
          });

          const withdraw = within(footer).getByTestId(
            "token-position-withdraw",
          );
          expect(withdraw).toBeEnabled();
          expect(withdraw.querySelector(".Loader")).toBeNull();
        });

        // Home's wait follows the account whose positions Home shows, which
        // Home passes in. Redux can hold another one: after a quick account
        // switch, a late write from the load before it puts that load's
        // account back on Home.
        it("follows the account Home shows, as Home's wait does, not Redux's", async () => {
          const footer = await openAwaiting({
            change: { ...WITHDRAWAL, publicKey: "GOTHER" },
            state: { auth: { publicKey: "GOTHER" } },
          });
          const withdraw = within(footer).getByTestId(
            "token-position-withdraw",
          );
          expect(withdraw).toBeEnabled();

          act(() => {
            getTestStore()!.dispatch(saveAwaitedPositionChange(WITHDRAWAL));
          });

          expect(withdraw).toBeDisabled();
        });

        it("turns Withdraw back on once Home stops waiting", async () => {
          const onWithdraw = jest.fn();
          await openAwaiting({ change: WITHDRAWAL, onWithdraw });
          expect(screen.getByTestId("token-position-withdraw")).toBeDisabled();

          act(() => {
            getTestStore()!.dispatch(saveAwaitedPositionChange(null));
          });

          const withdraw = screen.getByTestId("token-position-withdraw");
          expect(withdraw).toBeEnabled();
          expect(withdraw.querySelector(".Loader")).toBeNull();
          fireEvent.click(withdraw);
          expect(onWithdraw).toHaveBeenCalledTimes(1);
        });
      });

      describe("without the token's trustline", () => {
        const USDC_ISSUER =
          "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
        const USDC_ICON = "https://example.com/usdc.png";
        // Mainnet USDC, whose SAC its name is checked against: a classic
        // token, so its payout needs the account's trustline.
        const classicPositions = withSupply([
          supply({ name: `USDC:${USDC_ISSUER}` }),
          supply({
            assetId: XLM_SAC,
            symbol: null,
            name: null,
            usdValue: 120.04,
          }),
        ]);
        const xlm = {
          token: { type: "native", code: "XLM" },
          total: new BigNumber("100"),
        } as unknown as AssetType;
        const usdcTrustline = {
          token: { code: "USDC", issuer: { key: USDC_ISSUER } },
          total: new BigNumber("0"),
        } as unknown as AssetType;

        /** The open add-token prompt. Closed, it stays mounted under the screen. */
        const openPrompt = () => {
          const prompt = screen.getByTestId("add-token-prompt");
          expect(prompt.closest(".SlideupModal")).toHaveClass("open");
          return prompt;
        };

        it("says to add the token in place of any liquidity line, and holds Withdraw back", async () => {
          answerReads({ [USDC_SAC]: LIMITED, [XLM_SAC]: ENOUGH });
          renderTab({
            positions: classicPositions,
            pools: [pool],
            state: withdrawOn,
            onWithdraw: jest.fn(),
            heldBalances: [xlm],
          });
          await openPool();
          await openToken();
          await settleReads();

          const footer = screen.getByTestId("token-position-footer");
          const line = within(footer).getByTestId(
            "token-position-withdraw-line",
          );
          expect(line).toHaveTextContent(
            "Add {{code}} to your wallet to withdraw it.",
          );
          expect(
            within(line).getByTestId("token-position-withdraw-line-info-icon")
              .innerHTML,
          ).toBe(drawnIcon(<Icon.InfoCircle />));
          expect(footer).not.toHaveTextContent(
            "Withdrawals temporarily limited",
          );
          expect(
            within(footer).getByTestId("token-position-withdraw"),
          ).toBeDisabled();
          expect(
            within(footer).getByTestId("token-position-deposit"),
          ).toBeEnabled();
        });

        it("keeps a frozen pool's restricted alert over the line", async () => {
          answerReads({ [USDC_SAC]: LIMITED, [XLM_SAC]: ENOUGH });
          renderTab({
            positions: classicPositions,
            pools: [{ ...pool, status: "FROZEN" }],
            state: withdrawOn,
            onWithdraw: jest.fn(),
            heldBalances: [xlm],
          });
          await openPool();
          const tokenScreen = await openToken();

          expect(
            await within(tokenScreen).findByTestId(
              "token-position-restricted-alert",
            ),
          ).toHaveTextContent("Deposits and withdrawals restrictions");
          const footer = screen.getByTestId("token-position-footer");
          expect(
            within(footer).getByTestId("token-position-withdraw-line"),
          ).toHaveTextContent("Add {{code}} to your wallet to withdraw it.");
          expect(
            within(footer).queryByTestId("earn-pool-frozen-notice"),
          ).not.toBeInTheDocument();
          expect(
            within(footer).getByTestId("token-position-withdraw"),
          ).toBeDisabled();
        });

        it("opens the prompt from the line, then the add-token sheet with the position's token", async () => {
          renderTab({
            positions: classicPositions,
            pools: [pool],
            state: withdrawOn,
            onWithdraw: jest.fn(),
            heldBalances: [xlm],
            assetIcons: { [`USDC:${USDC_ISSUER}`]: USDC_ICON },
          });
          await openPool();
          await openToken();

          fireEvent.click(screen.getByTestId("token-position-withdraw-line"));

          const prompt = openPrompt();
          expect(prompt).toHaveTextContent("Add {{code}} to withdraw it");
          expect(prompt).toHaveTextContent(
            "You need to add {{code}} to your wallet before you can withdraw it. This requires a 0.5 XLM reserve.",
          );
          expect(
            screen.queryByTestId("add-trustline-sheet"),
          ).not.toBeInTheDocument();

          fireEvent.click(within(prompt).getByTestId("add-token-prompt-add"));

          expect(prompt.closest(".SlideupModal")).toHaveClass("closed");
          const sheet = screen.getByTestId("add-trustline-sheet");
          expect(sheet).toHaveAttribute("data-code", "USDC");
          expect(sheet).toHaveAttribute("data-issuer", USDC_ISSUER);
          expect(sheet).toHaveAttribute("data-image", USDC_ICON);
          expect(sheet).toHaveAttribute("data-domain", "null");
          expect(sheet).toHaveAttribute("data-add-trustline", "true");
          // The active account signs, as in Manage Assets: the store's
          // (the test wrapper's "G123"), not the account the positions are
          // for.
          expect(sheet).toHaveAttribute("data-public-key", "G123");
          expect(sheet.closest(".SlideupModal")).toHaveClass("open");

          // Closing it leaves the token's screen as it was.
          fireEvent.click(within(sheet).getByText("close sheet"));
          expect(sheet.closest(".SlideupModal")).toHaveClass("closed");
          // The review unmounts once the slide-out ends.
          await waitFor(() =>
            expect(
              screen.queryByTestId("add-trustline-sheet"),
            ).not.toBeInTheDocument(),
          );
          expect(
            screen.getByTestId("token-position-screen"),
          ).toBeInTheDocument();
        });

        it("looks up the icon of a token the account no longer holds for the add-token sheet", async () => {
          jest
            .spyOn(ApiInternal, "getAssetIconCache")
            .mockResolvedValue({ icons: {} });
          const getAssetIcons = jest
            .spyOn(ApiInternal, "getAssetIcons")
            .mockResolvedValue({ [`USDC:${USDC_ISSUER}`]: USDC_ICON });
          try {
            renderTab({
              positions: classicPositions,
              pools: [pool],
              state: {
                ...withdrawOn,
                cache: {
                  ...cacheReducer(undefined, { type: "init" }),
                  tokenLists: [{ assets: [] }],
                },
              },
              onWithdraw: jest.fn(),
              heldBalances: [xlm],
              // Home's icons cover only the balances.
              assetIcons: {},
            });
            await openPool();
            await openToken();

            // USDC alone: XLM's icon is bundled.
            await waitFor(() =>
              expect(getAssetIcons).toHaveBeenCalledWith(
                expect.objectContaining({
                  additionalAssetIds: [`USDC:${USDC_ISSUER}`],
                }),
              ),
            );
            fireEvent.click(screen.getByTestId("token-position-withdraw-line"));
            fireEvent.click(
              within(openPrompt()).getByTestId("add-token-prompt-add"),
            );
            expect(screen.getByTestId("add-trustline-sheet")).toHaveAttribute(
              "data-image",
              USDC_ICON,
            );
            expect(getAssetIcons).toHaveBeenCalledTimes(1);
          } finally {
            jest.restoreAllMocks();
          }
        });

        it("turns Withdraw on once the token is added and the balances hold it", async () => {
          const onTrustlineAdded = jest.fn();
          const onWithdraw = jest.fn();
          // Home re-reads the balances when told the token was added.
          const Host = () => {
            const [held, setHeld] = React.useState<AssetType[]>([xlm]);
            return (
              <AccountPositions
                positions={classicPositions}
                isLoading={false}
                hasError={false}
                assetIcons={{}}
                networkDetails={MAINNET_NETWORK_DETAILS}
                publicKey={TEST_PUBLIC_KEY}
                projectedUsd={null}
                bestApy={null}
                onStartEarning={() => {}}
                pools={[pool]}
                onDeposit={() => {}}
                onPoolDeposit={() => {}}
                onTokenPositionOpen={() => {}}
                onWithdraw={onWithdraw}
                heldBalances={held}
                onTrustlineAdded={() => {
                  onTrustlineAdded();
                  setHeld([xlm, usdcTrustline]);
                }}
              />
            );
          };
          render(
            <Wrapper state={{ ...defaultState, ...withdrawOn }} routes={["/"]}>
              <Host />
            </Wrapper>,
          );
          await openPool();
          await openToken();
          await settleReads();
          const footer = screen.getByTestId("token-position-footer");
          expect(
            within(footer).getByTestId("token-position-withdraw"),
          ).toBeDisabled();

          fireEvent.click(
            within(footer).getByTestId("token-position-withdraw-line"),
          );
          fireEvent.click(
            within(openPrompt()).getByTestId("add-token-prompt-add"),
          );
          fireEvent.click(screen.getByText("trustline added"));

          expect(onTrustlineAdded).toHaveBeenCalledTimes(1);
          expect(
            within(footer).queryByTestId("token-position-withdraw-line"),
          ).not.toBeInTheDocument();
          const withdraw = within(footer).getByTestId(
            "token-position-withdraw",
          );
          expect(withdraw).toBeEnabled();
          fireEvent.click(withdraw);
          expect(onWithdraw).toHaveBeenCalledTimes(1);
        });

        it("reports no liquidity sheet from the line, which opens the prompt", async () => {
          answerReads({ [USDC_SAC]: LIMITED, [XLM_SAC]: ENOUGH });
          renderTab({
            positions: classicPositions,
            pools: [pool],
            state: withdrawOn,
            onWithdraw: jest.fn(),
            heldBalances: [xlm],
          });
          await openPool();
          await openToken();
          await settleReads();

          fireEvent.click(screen.getByTestId("token-position-withdraw-line"));

          openPrompt();
          expect(infoSheetsOpened()).toEqual([]);
        });

        it("asks nothing of XLM, which needs no trustline", async () => {
          renderTab({
            positions: classicPositions,
            pools: [pool],
            state: withdrawOn,
            onWithdraw: jest.fn(),
            heldBalances: [],
          });
          await openPool();
          await openToken("XLM");
          await settleReads();

          expect(
            screen.queryByTestId("token-position-withdraw-line"),
          ).not.toBeInTheDocument();
          expect(screen.getByTestId("token-position-withdraw")).toBeEnabled();
        });
      });

      it("offers no Withdraw, labels nothing and reads nothing with the flag off", async () => {
        answerReads({ [USDC_SAC]: LIMITED, [XLM_SAC]: NONE });
        renderTab({
          positions: twoAssetPositions,
          pools: [{ ...pool, status: "FROZEN" }],
          state: depositOn,
          onWithdraw: jest.fn(),
        });

        await openPool();
        expect(screen.getByTestId("position-apy-USDC")).toBeInTheDocument();
        await openToken();
        await settleReads();

        expect(
          screen.queryByTestId("position-row-label-USDC"),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByTestId("position-row-label-XLM"),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByTestId("token-position-withdraw"),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByTestId("token-position-withdraw-line"),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByTestId("token-position-restricted-alert"),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByTestId(`pool-card-restricted-${POOL_ID}`),
        ).not.toBeInTheDocument();
        expect(mockReadLiquidity).not.toHaveBeenCalled();
      });
    });

    describe("on Home", () => {
      it("marks Earn's frozen pool Restricted once a token can't be withdrawn in full", async () => {
        answerReads({ [USDC_SAC]: LIMITED, [XLM_SAC]: ENOUGH });
        renderTab({
          positions: twoAssetPositions,
          pools: [{ ...pool, status: "FROZEN" }],
          state: withdrawOn,
        });

        // Frozen until a read says otherwise.
        expect(
          screen.getByTestId(`pool-card-frozen-${POOL_ID}`),
        ).toHaveTextContent("Frozen");
        expect(
          await screen.findByTestId(`pool-card-restricted-${POOL_ID}`),
        ).toHaveTextContent("Restricted");
        expect(
          screen.queryByTestId(`pool-card-frozen-${POOL_ID}`),
        ).not.toBeInTheDocument();
      });

      it("keeps Frozen while every token can be withdrawn in full", async () => {
        answerReads({ [USDC_SAC]: ENOUGH, [XLM_SAC]: ENOUGH });
        renderTab({
          positions: twoAssetPositions,
          pools: [{ ...pool, status: "FROZEN" }],
          state: withdrawOn,
        });
        await settleReads();

        expect(mockReadLiquidity).toHaveBeenCalledTimes(2);
        expect(
          screen.getByTestId(`pool-card-frozen-${POOL_ID}`),
        ).toHaveTextContent("Frozen");
        expect(
          screen.queryByTestId(`pool-card-restricted-${POOL_ID}`),
        ).not.toBeInTheDocument();
      });

      // As on the pool's and the token's screens: restricted only where
      // Deposit is offered.
      it("keeps Frozen, and reads nothing, while Deposit isn't offered", async () => {
        answerReads({ [USDC_SAC]: LIMITED, [XLM_SAC]: ENOUGH });
        renderTab({
          positions: twoAssetPositions,
          pools: [{ ...pool, status: "FROZEN" }],
          state: {
            remoteConfig: { ...withdrawOn.remoteConfig, earn_deposit: false },
          },
        });
        await settleReads();

        expect(mockReadLiquidity).not.toHaveBeenCalled();
        expect(
          screen.getByTestId(`pool-card-frozen-${POOL_ID}`),
        ).toHaveTextContent("Frozen");
        expect(
          screen.queryByTestId(`pool-card-restricted-${POOL_ID}`),
        ).not.toBeInTheDocument();
      });

      it("reads nothing while Earn's pool isn't frozen", async () => {
        renderTab({
          positions: twoAssetPositions,
          pools: [pool],
          state: withdrawOn,
        });
        await settleReads();

        expect(mockReadLiquidity).not.toHaveBeenCalled();
      });
    });

    // Each sheet explaining a withdrawal's limits is reported as it opens,
    // for the position's pool and from where.
    describe("reporting a liquidity sheet", () => {
      it("reports the pool's restricted alert, for no one token, each time it opens", async () => {
        answerReads({ [USDC_SAC]: LIMITED, [XLM_SAC]: ENOUGH });
        renderTab({
          positions: twoAssetPositions,
          pools: [{ ...pool, status: "FROZEN" }],
          state: withdrawOn,
        });
        const poolScreen = await openPool();
        const alert = await within(poolScreen).findByTestId(
          "pool-position-restricted-alert",
        );
        const opened = {
          protocol: "blend",
          asset_code: null,
          pool_id: POOL_ID,
          sheet: "restricted",
          source: "pool_screen",
        };

        fireEvent.click(alert);

        expect(infoSheetsOpened()).toEqual([opened]);

        fireEvent.click(
          within(openWithdrawSheet("restricted")).getByTestId(
            "withdraw-info-sheet-action",
          ),
        );
        fireEvent.click(alert);

        expect(infoSheetsOpened()).toEqual([opened, opened]);
      });

      it.each([
        ["restricted", LIMITED],
        ["restricted_unavailable", NONE],
      ])(
        "reports a token's restricted alert as %s",
        async (sheet, available) => {
          answerReads({ [USDC_SAC]: available, [XLM_SAC]: ENOUGH });
          renderTab({
            positions: twoAssetPositions,
            pools: [{ ...pool, status: "FROZEN" }],
            state: withdrawOn,
            onWithdraw: jest.fn(),
          });
          await openPool();
          const tokenScreen = await openToken();

          fireEvent.click(
            await within(tokenScreen).findByTestId(
              "token-position-restricted-alert",
            ),
          );

          expect(infoSheetsOpened()).toEqual([
            {
              protocol: "blend",
              asset_code: "USDC",
              pool_id: POOL_ID,
              sheet,
              source: "token_screen",
            },
          ]);
        },
      );

      it.each([
        ["limited", LIMITED],
        ["unavailable", NONE],
      ])("reports a token's %s line", async (sheet, available) => {
        answerReads({ [USDC_SAC]: available, [XLM_SAC]: ENOUGH });
        renderTab({
          positions: twoAssetPositions,
          pools: [pool],
          state: withdrawOn,
          onWithdraw: jest.fn(),
        });
        await openPool();
        await openToken();

        fireEvent.click(
          await within(
            screen.getByTestId("token-position-footer"),
          ).findByTestId("token-position-withdraw-line"),
        );

        expect(infoSheetsOpened()).toEqual([
          {
            protocol: "blend",
            asset_code: "USDC",
            pool_id: POOL_ID,
            sheet,
            source: "token_screen",
          },
        ]);
      });
    });

    // The pool's screen now reads its tokens' liquidity, so Home re-reads
    // the positions it labels, as it does for a token's screen.
    it("re-reads positions as a pool's screen opens, while Withdraw is offered", async () => {
      const onPoolPositionOpen = jest.fn();
      renderTab({
        positions: twoAssetPositions,
        pools: [pool],
        state: withdrawOn,
        onPoolPositionOpen,
      });

      await openPool();

      expect(onPoolPositionOpen).toHaveBeenCalledTimes(1);
    });

    it("leaves a pool's screen to the tab's figures with the flag off", async () => {
      const onPoolPositionOpen = jest.fn();
      renderTab({
        positions: twoAssetPositions,
        pools: [pool],
        state: depositOn,
        onPoolPositionOpen,
      });

      await openPool();

      expect(onPoolPositionOpen).not.toHaveBeenCalled();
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
