import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { Networks } from "stellar-sdk";

import { StateChangesViewState } from "@shared/api/types/state-changes";

import {
  StateChangesRequestType,
  StateChangesSection,
} from "../StateChangesSection";
import {
  StateChangeGroup,
  StateChangeRowLayout,
  StateChangeTone,
} from "../types";

jest.mock("popup/components/account/AccountAssets", () => ({
  AssetIcon: () => <div data-testid="asset-icon" />,
}));
jest.mock("popup/components/identicons/IdenticonImg", () => ({
  IdenticonImg: () => <div data-testid="identicon" />,
}));

const GROUPS: StateChangeGroup[] = [
  {
    key: "balances",
    rows: [
      {
        layout: StateChangeRowLayout.VALUES,
        label: "You send",
        values: [
          {
            text: "-100.00 XLM",
            tone: StateChangeTone.NEGATIVE,
            secondary: "$40.40",
            token: { token_id: "CXLM", code: "XLM", decimals: 7 },
          },
        ],
      },
      {
        layout: StateChangeRowLayout.VALUES,
        label: "Signer added",
        values: [
          {
            text: "Account 3",
            tone: StateChangeTone.DEFAULT,
            ownAccountAddress: "GOWN",
          },
        ],
      },
    ],
  },
  {
    key: "data",
    rows: [
      {
        layout: StateChangeRowLayout.DETAILS,
        label: "Data entry added",
        pairs: [
          { label: "Key", text: "note" },
          { label: "Value", text: "hello" },
        ],
      },
    ],
  },
];

const renderSection = (
  props: Partial<React.ComponentProps<typeof StateChangesSection>> = {},
) =>
  render(
    <StateChangesSection
      state={StateChangesViewState.CHANGES}
      groups={GROUPS}
      requestType={StateChangesRequestType.TRANSACTION}
      networkPassphrase={Networks.PUBLIC}
      icons={{}}
      {...props}
    />,
  );

describe("StateChangesSection", () => {
  it("shows the groups, with the token icon and the account's identicon", () => {
    renderSection();

    expect(screen.getAllByTestId("state-changes-group")).toHaveLength(2);
    expect(screen.getByText("-100.00 XLM")).toBeInTheDocument();
    expect(screen.getByText("$40.40")).toBeInTheDocument();
    expect(screen.getByTestId("asset-icon")).toBeInTheDocument();
    expect(screen.getByTestId("identicon")).toBeInTheDocument();
    expect(screen.getByText("hello")).toBeInTheDocument();
    expect(screen.queryByTestId("state-changes-no-rows")).toBeNull();
  });

  it.each([
    [StateChangesViewState.LOADING, "state-changes-loading"],
    [StateChangesViewState.NO_ROWS, "state-changes-no-rows"],
    [StateChangesViewState.MAY_FAIL, "state-changes-may-fail"],
    [StateChangesViewState.UNAVAILABLE, "state-changes-unavailable"],
  ])("shows only the %s state", (state, testId) => {
    renderSection({ state });

    expect(screen.getByTestId(testId)).toBeInTheDocument();
    expect(screen.queryByTestId("state-changes-group")).toBeNull();
  });

  it("treats changes without groups as no rows", () => {
    renderSection({ groups: [] });

    expect(screen.getByTestId("state-changes-no-rows")).toBeInTheDocument();
  });

  it("words the warnings for an auth entry", () => {
    renderSection({
      state: StateChangesViewState.MAY_FAIL,
      requestType: StateChangesRequestType.AUTH_ENTRY,
    });

    expect(screen.getByTestId("state-changes-may-fail")).toHaveTextContent(
      "This authorization may fail",
    );
  });

  it("shows the request's other warnings with its own", () => {
    renderSection({
      state: StateChangesViewState.MAY_FAIL,
      banners: <div data-testid="other-banner" />,
    });

    expect(screen.getByTestId("other-banner")).toBeInTheDocument();
    expect(screen.getByTestId("state-changes-may-fail")).toBeInTheDocument();
  });

  it("opens and closes the notice from the heading", () => {
    renderSection();
    expect(screen.queryByTestId("state-changes-notice")).toBeNull();

    fireEvent.click(screen.getByTestId("state-changes-heading"));
    expect(screen.getByTestId("state-changes-notice")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("state-changes-heading"));
    expect(screen.queryByTestId("state-changes-notice")).toBeNull();
  });
});
