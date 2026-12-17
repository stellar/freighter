import React from "react";
import BigNumber from "bignumber.js";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { getTestStore, mockAccounts, Wrapper } from "popup/__testHelpers__";
import { balancesSelector, saveBalancesForAccount } from "popup/ducks/cache";
import { AccountSheet } from "popup/components/account/AccountSheet";

import {
  HomeTotal,
  HomeTotalLook,
  HomeTotalReason,
} from "popup/helpers/homeTotal";

import * as WalletsDataHooks from "../hooks/useGetWalletsData";

/** A promise the test settles when it chooses. */
function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

const ACCOUNT_VALUES = { G1: "$1.00", G2: "$2.00", L1: "$3.00" };

const renderSheet = (
  onAccountChanged: () => Promise<void>,
  activeTotal?: HomeTotal,
) => {
  const onClose = jest.fn();
  const { unmount } = render(
    <Wrapper
      routes={["/"]}
      state={{
        auth: {
          publicKey: "G1",
          allAccounts: mockAccounts,
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
        },
        settings: { networkDetails: TESTNET_NETWORK_DETAILS },
      }}
    >
      <AccountSheet
        isOpen
        onClose={onClose}
        onAccountChanged={onAccountChanged}
        activeTotal={activeTotal}
      />
    </Wrapper>,
  );
  return { onClose, unmount };
};

const rows = () => screen.getAllByTestId("wallet-row-select");
const rowOf = (index: number) => rows()[index];

describe("AccountSheet's account switch", () => {
  beforeEach(() => {
    jest.spyOn(WalletsDataHooks, "useGetWalletsData").mockReturnValue({
      state: {
        state: RequestState.SUCCESS,
        error: null,
        data: {
          type: AppDataType.RESOLVED,
          publicKey: "G1",
          accountValue: ACCOUNT_VALUES,
          isFetchingTokenPrices: false,
        },
      },
      fetchData: jest.fn(),
    } as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("dims the tapped row with a spinner centred over the row, keeps its balance, moves the selected badge to it, and disables the other rows without dimming them", async () => {
    const switching = deferred();
    const onAccountChanged = jest.fn(() => switching.promise);
    renderSheet(onAccountChanged);

    await act(async () => {
      fireEvent.click(rowOf(1));
    });

    expect(onAccountChanged).toHaveBeenCalledWith({ publicKey: "G2" });
    const tapped = rowOf(1);
    const spinner = screen.getByTestId("wallet-row-switching-spinner");
    expect(tapped).toHaveClass("WalletRow--switching");
    expect(tapped).toContainElement(spinner);
    expect(
      tapped.querySelector("[data-testid='wallet-row-balance']"),
    ).toHaveTextContent("$2.00");
    expect(
      tapped.querySelector("[data-testid='wallet-row-selected-check']"),
    ).not.toBeNull();
    // The badge leaves the account that was selected.
    expect(
      rowOf(0).querySelector("[data-testid='wallet-row-selected-check']"),
    ).toBeNull();
    [rowOf(0), rowOf(2)].forEach((row) => {
      expect(row).toHaveAttribute("aria-disabled", "true");
      expect(row).not.toHaveClass("WalletRow--switching");
    });

    // A second tap on another row does nothing while the switch runs.
    fireEvent.click(rowOf(2));
    expect(onAccountChanged).toHaveBeenCalledTimes(1);

    await act(async () => {
      switching.resolve();
    });
  });

  describe("once the new account is known", () => {
    beforeEach(() => {
      // setImmediate stays real: React's scheduler needs it while the sheet
      // is mounted.
      jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    });

    afterEach(() => {
      act(() => {
        jest.runOnlyPendingTimers();
      });
      jest.useRealTimers();
    });

    // As on mobile: Home updates under the sheet first.
    it("closes 500 ms later, the tapped row's spinner up and the other rows disabled until then", async () => {
      const switching = deferred();
      const { onClose } = renderSheet(() => switching.promise);

      await act(async () => {
        fireEvent.click(rowOf(1));
      });
      await act(async () => {
        switching.resolve();
      });

      act(() => {
        jest.advanceTimersByTime(499);
      });
      expect(onClose).not.toHaveBeenCalled();
      expect(rowOf(1)).toContainElement(
        screen.getByTestId("wallet-row-switching-spinner"),
      );
      [rowOf(0), rowOf(2)].forEach((row) => {
        expect(row).toHaveAttribute("aria-disabled", "true");
      });

      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("a failed switch doesn't wait or close later", async () => {
      const switching = deferred();
      const { onClose } = renderSheet(() => switching.promise);

      await act(async () => {
        fireEvent.click(rowOf(1));
      });
      await act(async () => {
        switching.reject(new Error("locked"));
      });

      expect(
        screen.queryByTestId("wallet-row-switching-spinner"),
      ).not.toBeInTheDocument();
      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect(onClose).not.toHaveBeenCalled();
    });

    it("doesn't close a sheet that went away during the wait", async () => {
      const switching = deferred();
      const { onClose, unmount } = renderSheet(() => switching.promise);

      await act(async () => {
        fireEvent.click(rowOf(1));
      });
      await act(async () => {
        switching.resolve();
      });
      unmount();

      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  // As on mobile: the account is already active, so there's nothing to switch
  // to, and its cached data stays for Home.
  it("closes without switching when the active account is tapped", async () => {
    const onAccountChanged = jest.fn(() => Promise.resolve());
    const { onClose } = renderSheet(onAccountChanged);
    const store = getTestStore()!;
    act(() => {
      store.dispatch(
        saveBalancesForAccount({
          publicKey: "G1",
          networkDetails: TESTNET_NETWORK_DETAILS,
          balances: { balances: {}, isFunded: true, subentryCount: 0 } as any,
        }),
      );
    });

    await act(async () => {
      fireEvent.click(rowOf(0));
    });

    expect(onAccountChanged).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByTestId("wallet-row-switching-spinner"),
    ).not.toBeInTheDocument();
    expect(
      balancesSelector(store.getState())[TESTNET_NETWORK_DETAILS.network]?.G1,
    ).toBeDefined();
  });

  it("a failed switch stops the spinner and keeps the sheet open", async () => {
    const switching = deferred();
    const { onClose } = renderSheet(() => switching.promise);

    await act(async () => {
      fireEvent.click(rowOf(1));
    });
    await act(async () => {
      switching.reject(new Error("locked"));
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.queryByTestId("wallet-row-switching-spinner"),
    ).not.toBeInTheDocument();
    rows().forEach((row) => {
      expect(row).not.toHaveAttribute("aria-disabled");
    });
    expect(
      rowOf(0).querySelector("[data-testid='wallet-row-selected-check']"),
    ).not.toBeNull();
  });
});

describe("AccountSheet's active row", () => {
  beforeEach(() => {
    jest.spyOn(WalletsDataHooks, "useGetWalletsData").mockReturnValue({
      state: {
        state: RequestState.SUCCESS,
        error: null,
        data: {
          type: AppDataType.RESOLVED,
          publicKey: "G1",
          accountValue: ACCOUNT_VALUES,
          isFetchingTokenPrices: false,
        },
      },
      fetchData: jest.fn(),
    } as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const balanceOf = (index: number) =>
    rowOf(index).querySelector("[data-testid='wallet-row-balance']");

  it("the active row shows Home's total", () => {
    const total: HomeTotal = {
      look: HomeTotalLook.PARTIAL,
      totalUsd: new BigNumber("795.1"),
      reasons: [HomeTotalReason.POSITIONS_FAILED],
    };
    renderSheet(() => Promise.resolve(), total);

    expect(balanceOf(0)).toHaveTextContent("$795.10");
    // The other rows keep what the list read.
    expect(balanceOf(1)).toHaveTextContent("$2.00");
    expect(balanceOf(2)).toHaveTextContent("$3.00");
  });

  it("the active row shimmers while Home's total is loading", () => {
    renderSheet(() => Promise.resolve(), {
      look: HomeTotalLook.LOADING,
      totalUsd: null,
      reasons: [],
    });

    expect(
      balanceOf(0)!.querySelector("[data-testid='wallet-row-balance-shimmer']"),
    ).not.toBeNull();
  });

  it("during a running switch the active row shows the list's own figure, not Home's", async () => {
    const switching = deferred();
    renderSheet(() => switching.promise, {
      look: HomeTotalLook.COMPLETE,
      totalUsd: new BigNumber("795.1"),
      reasons: [],
    });
    expect(balanceOf(0)).toHaveTextContent("$795.10");

    await act(async () => {
      fireEvent.click(rowOf(1));
    });

    // Home's total now follows the account being switched to.
    expect(balanceOf(0)).toHaveTextContent("$1.00");

    await act(async () => {
      switching.resolve();
    });
  });
});

describe("AccountSheet while its read is starting", () => {
  beforeEach(() => {
    jest.spyOn(WalletsDataHooks, "useGetWalletsData").mockReturnValue({
      state: { state: RequestState.LOADING, error: null, data: null },
      fetchData: jest.fn(),
    } as any);
    // G2 has a value settled on this network, L1 has none yet.
    jest
      .spyOn(WalletsDataHooks, "getSettledRowValue")
      .mockImplementation((networkDetails, publicKey) =>
        networkDetails.network === TESTNET_NETWORK_DETAILS.network &&
        publicKey === "G2"
          ? "$9.00"
          : undefined,
      );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("shows each row's last settled value until the read resolves the accounts", () => {
    renderSheet(() => Promise.resolve());

    const balanceOf = (index: number) =>
      rowOf(index).querySelector("[data-testid='wallet-row-balance']");
    expect(balanceOf(1)).toHaveTextContent("$9.00");
    expect(balanceOf(2)).toHaveTextContent("");
    expect(WalletsDataHooks.getSettledRowValue).toHaveBeenCalledWith(
      TESTNET_NETWORK_DETAILS,
      "L1",
    );
  });
});
