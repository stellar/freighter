import React from "react";
import { render, screen } from "@testing-library/react";

import { WalletType } from "@shared/constants/hardwareWallet";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { RequestState } from "constants/request";
import { EarnSubmit } from "popup/components/earn/EarnSubmit";
import * as UseSubmitEarnTxData from "popup/components/earn/EarnSubmit/hooks/useSubmitEarnTxData";
import { initialState as earnInitialState } from "popup/ducks/earn";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import {
  TEST_PUBLIC_KEY,
  TEST_USDC_CANONICAL,
  Wrapper,
} from "popup/__testHelpers__";

// The global mock returns keys as is, which would hide the interpolated amount
// this checks.
vi.mock("react-i18next", async () => ({
  ...(await vi.importActual<typeof import("react-i18next")>("react-i18next")),
  useTranslation: () => ({
    t: (key: string, values: Record<string, unknown> = {}) =>
      Object.entries(values).reduce(
        (text, [name, value]) => text.split(`{{${name}}}`).join(String(value)),
        key,
      ),
    i18n: { changeLanguage: () => Promise.resolve() },
  }),
}));

vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitMetric: vi.fn(),
  emitScreenViewed: vi.fn(),
}));

const renderSubmit = (amount: string, reviewedAmount: string | null = null) =>
  render(
    <Wrapper
      routes={["/"]}
      state={{
        auth: {
          allAccounts: [
            { publicKey: TEST_PUBLIC_KEY, hardwareWalletType: WalletType.NONE },
          ],
          publicKey: TEST_PUBLIC_KEY,
        },
        settings: { networkDetails: TESTNET_NETWORK_DETAILS },
        transactionSubmission: {
          ...transactionSubmissionInitialState,
          transactionData: {
            ...transactionSubmissionInitialState.transactionData,
            amount,
            asset: TEST_USDC_CANONICAL,
          },
        },
        earn: { ...earnInitialState, pool: null, reviewedAmount },
      }}
    >
      <EarnSubmit xdr="AAAA" onExit={vi.fn()} />
    </Wrapper>,
  );

describe("EarnSubmit summary", () => {
  beforeEach(() => {
    // Held in flight: the summary is the same in both states, and nothing is
    // submitted.
    vi.spyOn(UseSubmitEarnTxData, "useSubmitEarnTxData").mockReturnValue({
      state: { state: RequestState.LOADING, data: null, error: null },
      fetchData: vi.fn(),
    } as any);
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows an amount of 1,000 or more as the input showed it", () => {
    // Redux holds the amount as typed, with its thousands separator.
    renderSubmit("1,234.56");

    expect(screen.getByTestId("earn-submit")).not.toHaveTextContent("NaN");
    expect(screen.getByTestId("earn-submit-caption")).toHaveTextContent(
      "1,234.56 USDC to Blend pool",
    );
  });

  it("shows the amount Review showed, not what the field says now", () => {
    // The amount the deposit was built and signed with is recorded when Review
    // opens; the field is only a fallback.
    renderSubmit("999", "1234.56");

    expect(screen.getByTestId("earn-submit-caption")).toHaveTextContent(
      "1,234.56 USDC to Blend pool",
    );
  });
});
