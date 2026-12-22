import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { StrKey } from "stellar-sdk";

import { getTokenPrices } from "@shared/api/internal";
import {
  StateChangeVariant,
  StateChangesViewState,
} from "@shared/api/types/state-changes";
import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { TokenLegitimacy } from "popup/components/stateChanges/types";

import { useSimulatedStateChanges } from "../useSimulatedStateChanges";
import { useStateChangeGroups } from "../useStateChangeGroups";
import { useTokenLegitimacy } from "../useTokenLegitimacy";

jest.mock("../useSimulatedStateChanges");
jest.mock("../useTokenLegitimacy");
jest.mock("@shared/api/internal", () => ({ getTokenPrices: jest.fn() }));
jest.mock("@shared/api/helpers/getIconUrlFromIssuer", () => ({
  getIconUrlFromIssuer: jest.fn().mockResolvedValue("https://icon/usdc.png"),
}));
jest.mock("@shared/api/helpers/token-list", () => ({
  getCombinedAssetListData: jest.fn().mockResolvedValue([]),
}));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const mockSimulated = useSimulatedStateChanges as jest.Mock;
const mockPrices = getTokenPrices as jest.Mock;
const mockLegitimacy = useTokenLegitimacy as jest.Mock;

const ACCOUNT = "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF";
const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC = StrKey.encodeContract(Buffer.alloc(32, 1));
const usdc = { token_id: USDC, code: "USDC", issuer: ISSUER, decimals: 7 };

const simulated = {
  state: StateChangesViewState.CHANGES,
  isLoading: false,
  changes: [
    {
      variant: StateChangeVariant.BALANCE,
      type: "BALANCE",
      reason: "DEBIT",
      account_address: ACCOUNT,
      operation_index: 0,
      token_id: USDC,
      amount: "20000000",
    },
  ],
  tokens: new Map([[USDC, usdc]]),
  callsCompared: true,
  callsNotPreviewed: [],
};

const renderWithFlag = (isEnabled: boolean) => {
  const store = configureStore({
    reducer: {
      remoteConfig: () => ({ sign_state_changes_enabled: isEnabled }),
      auth: () => ({
        allAccounts: [{ publicKey: ACCOUNT, name: "Account 1" }],
      }),
      cache: () => ({ icons: {}, tokenLists: [] }),
      settings: () => ({ assetsLists: {} }),
    },
  });

  return renderHook(
    () =>
      useStateChangeGroups({
        transactionXdr: "AAAA",
        accountAddress: ACCOUNT,
        networkDetails: MAINNET_NETWORK_DETAILS,
      }),
    {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      ),
    },
  );
};

describe("useStateChangeGroups", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSimulated.mockReturnValue(simulated);
    mockLegitimacy.mockReturnValue({
      legitimacy: new Map([[USDC, TokenLegitimacy.VERIFIED]]),
      isLoading: false,
    });
    mockPrices.mockResolvedValue({
      [`USDC:${ISSUER}`]: { currentPrice: "1.5" },
    });
  });

  it("simulates nothing while the feature is off", () => {
    const { result } = renderWithFlag(false);

    expect(result.current.isEnabled).toBe(false);
    expect(mockSimulated.mock.calls[0][0]).toMatchObject({
      transactionXdr: undefined,
      authEntryXdr: undefined,
    });
  });

  it("groups the changes, with the fiat value and the icon of each token", async () => {
    const { result } = renderWithFlag(true);

    expect(result.current.isEnabled).toBe(true);
    expect(mockSimulated.mock.calls[0][0]).toMatchObject({
      transactionXdr: "AAAA",
      accountAddress: ACCOUNT,
    });

    await waitFor(() =>
      expect(result.current.icons[`USDC:${ISSUER}`]).toBe(
        "https://icon/usdc.png",
      ),
    );
    expect(mockPrices.mock.calls[0][0]).toEqual([`USDC:${ISSUER}`]);
    expect(result.current.groups[0].rows[0]).toMatchObject({
      label: "You send",
      values: [
        {
          text: "-2.00 USDC",
          secondary: "$3.00",
          token: usdc,
          legitimacy: TokenLegitimacy.VERIFIED,
        },
      ],
    });
  });

  it("keeps loading until the marks are in", () => {
    mockLegitimacy.mockReturnValue({ legitimacy: new Map(), isLoading: true });

    const { result } = renderWithFlag(true);

    expect(result.current.state).toBe(StateChangesViewState.LOADING);
    expect(result.current.isLoading).toBe(true);
    expect(result.current.groups).toEqual([]);
  });

  it("shows the rows without a fiat value when prices fail", async () => {
    mockPrices.mockRejectedValue(new Error("boom"));

    const { result } = renderWithFlag(true);
    await waitFor(() =>
      expect(result.current.icons[`USDC:${ISSUER}`]).toBeDefined(),
    );

    expect(result.current.groups[0].rows[0]).toMatchObject({
      values: [{ text: "-2.00 USDC", secondary: undefined }],
    });
  });
});
