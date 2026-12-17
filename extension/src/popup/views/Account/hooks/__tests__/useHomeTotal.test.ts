import BigNumber from "bignumber.js";
import { act, renderHook } from "@testing-library/react";

import { HOME_TOTAL_WAIT_MS } from "popup/constants/home";
import {
  HomeTotalPositionsPart,
  HomeTotalTokensPart,
  HomePartStatus,
} from "popup/helpers/homeTotal";
import { mockPrices } from "popup/__testHelpers__";

import { toPositionsPart, toTokensPart, useHomeTotal } from "../useHomeTotal";
import { HomePositions } from "../useHomePositions";
import { HomeSectionStatus } from "popup/views/Account/hooks/homeSection";

const XLM = {
  token: { type: "native", code: "XLM" },
  total: new BigNumber("100"),
  available: new BigNumber("100"),
} as any;

const TOKENS_LOADING: HomeTotalTokensPart = {
  status: HomePartStatus.LOADING,
  balances: [],
  isFunded: null,
  tokenPrices: undefined,
};
const TOKENS_LOADED: HomeTotalTokensPart = {
  status: HomePartStatus.LOADED,
  balances: [XLM],
  isFunded: true,
  tokenPrices: mockPrices,
};
const POSITIONS_LOADING: HomeTotalPositionsPart = {
  status: HomePartStatus.LOADING,
  positions: [],
  isUpdating: false,
};
const POSITIONS_LOADED: HomeTotalPositionsPart = {
  status: HomePartStatus.LOADED,
  positions: [],
  isUpdating: false,
};
const NOT_OFFERED: HomeTotalPositionsPart = {
  status: HomePartStatus.NOT_OFFERED,
  positions: [],
  isUpdating: false,
};

interface Props {
  accountKey: string | null;
  tokens: HomeTotalTokensPart;
  positions: HomeTotalPositionsPart;
  hasPriceFeed: boolean;
}

const START: Props = {
  accountKey: "PUBLIC:A",
  tokens: TOKENS_LOADING,
  positions: POSITIONS_LOADING,
  hasPriceFeed: true,
};

const renderTotal = (props: Partial<Props> = {}) =>
  renderHook((p: Props) => useHomeTotal(p), {
    initialProps: { ...START, ...props },
  });

const wait = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

describe("useHomeTotal", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("shimmers until the first part lands, then for 2 s", () => {
    const { result, rerender } = renderTotal();
    expect(result.current.look).toBe("loading");
    wait(HOME_TOTAL_WAIT_MS);
    expect(result.current.look).toBe("loading");

    rerender({ ...START, tokens: TOKENS_LOADED });
    wait(HOME_TOTAL_WAIT_MS - 1);
    expect(result.current.look).toBe("loading");
    wait(1);
    expect(result.current.look).toBe("partialLoading");
    expect(result.current.reasons).toEqual(["positions_loading"]);
  });

  it("shows the figure as soon as both parts land", () => {
    const { result, rerender } = renderTotal();
    rerender({ ...START, tokens: TOKENS_LOADED });
    rerender({ ...START, tokens: TOKENS_LOADED, positions: POSITIONS_LOADED });

    expect(result.current.look).toBe("complete");
    expect(result.current.totalUsd?.toString()).toBe("27.633884304166495");
  });

  it("restarts the wait for a new account", () => {
    const { result, rerender } = renderTotal({ tokens: TOKENS_LOADED });
    wait(HOME_TOTAL_WAIT_MS);
    expect(result.current.look).toBe("partialLoading");

    rerender({ ...START, accountKey: "PUBLIC:B" });
    rerender({ ...START, accountKey: "PUBLIC:B", tokens: TOKENS_LOADED });
    expect(result.current.look).toBe("loading");
    wait(HOME_TOTAL_WAIT_MS - 1);
    expect(result.current.look).toBe("loading");
    wait(1);
    expect(result.current.look).toBe("partialLoading");

    // Back on A, whose earlier wait no longer counts.
    rerender(START);
    rerender({ ...START, tokens: TOKENS_LOADED });
    expect(result.current.look).toBe("loading");
    wait(HOME_TOTAL_WAIT_MS);
    expect(result.current.look).toBe("partialLoading");
  });

  it("positions not offered: no wait", () => {
    const { result, rerender } = renderTotal({ positions: NOT_OFFERED });
    expect(result.current.look).toBe("loading");

    rerender({ ...START, positions: NOT_OFFERED, tokens: TOKENS_LOADED });

    expect(result.current.look).toBe("complete");
  });

  it("flags still loading count as positions loading (R14)", () => {
    const section: HomePositions = {
      status: HomeSectionStatus.IDLE,
      positions: null,
      isUpdating: false,
    };
    const flagsPending = toPositionsPart({
      section,
      isOffered: false,
      isFlagsReady: false,
      isEarnNetwork: true,
    });
    expect(flagsPending.status).toBe("loading");
    // Off an Earn network the flags can't offer positions anyway.
    expect(
      toPositionsPart({
        section,
        isOffered: false,
        isFlagsReady: false,
        isEarnNetwork: false,
      }).status,
    ).toBe(HomePartStatus.NOT_OFFERED);

    const { result } = renderTotal({
      tokens: TOKENS_LOADED,
      positions: flagsPending,
    });
    expect(result.current.look).toBe("loading");
    wait(HOME_TOTAL_WAIT_MS);
    expect(result.current.look).toBe("partialLoading");
    expect(result.current.reasons).toEqual(["positions_loading"]);
  });
});

describe("toTokensPart", () => {
  it("maps the balances section's state onto the tokens part", () => {
    expect(
      toTokensPart({
        status: HomeSectionStatus.IDLE,
        balances: null,
        tokenPrices: undefined,
        isScanAppended: false,
      }),
    ).toEqual(TOKENS_LOADING);
    expect(
      toTokensPart({
        status: HomeSectionStatus.ERROR,
        balances: null,
        tokenPrices: undefined,
        isScanAppended: false,
      }).status,
    ).toBe("failed");
    expect(
      toTokensPart({
        status: HomeSectionStatus.LOADED,
        balances: { balances: [XLM], isFunded: true, subentryCount: 0 },
        tokenPrices: mockPrices,
        isScanAppended: true,
      }),
    ).toEqual(TOKENS_LOADED);
  });
});

describe("toPositionsPart", () => {
  it("maps the positions section's state onto the positions part", () => {
    const flags = { isOffered: true, isFlagsReady: true, isEarnNetwork: true };
    expect(
      toPositionsPart({
        ...flags,
        section: {
          status: HomeSectionStatus.LOADING,
          positions: null,
          isUpdating: false,
        },
      }),
    ).toEqual(POSITIONS_LOADING);
    expect(
      toPositionsPart({
        ...flags,
        section: {
          status: HomeSectionStatus.ERROR,
          positions: null,
          isUpdating: false,
        },
      }).status,
    ).toBe("failed");
    expect(
      toPositionsPart({
        ...flags,
        section: {
          status: HomeSectionStatus.LOADED,
          positions: {
            address: "G",
            totalValueUsd: null,
            netApy: null,
            positions: [],
            backstop: [],
          },
          isUpdating: true,
        },
      }),
    ).toEqual({ status: "loaded", positions: [], isUpdating: true });
    expect(
      toPositionsPart({
        ...flags,
        isOffered: false,
        section: {
          status: HomeSectionStatus.IDLE,
          positions: null,
          isUpdating: false,
        },
      }),
    ).toEqual(NOT_OFFERED);
  });
});
