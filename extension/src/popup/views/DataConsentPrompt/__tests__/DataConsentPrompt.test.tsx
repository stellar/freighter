import type { Mock } from "vitest";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";

import { ROUTES } from "popup/constants/routes";
import { PRIVACY_POLICY_URL } from "popup/constants/externalLinks";
import { Wrapper } from "popup/__testHelpers__";
import {
  PERSONAL_DATA,
  TECHNICAL_DATA,
  requestDataCollection,
} from "popup/helpers/dataCollectionConsent";
import { DataConsentPrompt } from "popup/views/DataConsentPrompt";

vi.mock("popup/helpers/dataCollectionConsent", async () => ({
  ...(await vi.importActual<
    typeof import("popup/helpers/dataCollectionConsent")
  >("popup/helpers/dataCollectionConsent")),
  readDataCollectionGrants: vi.fn().mockResolvedValue({
    status: "supported",
    technical: true,
    personal: true,
  }),
  requestDataCollection: vi.fn().mockResolvedValue(true),
}));

const renderPrompt = () =>
  render(
    <Wrapper
      routes={[
        {
          pathname: ROUTES.dataConsentPrompt,
          state: { destination: ROUTES.account },
        },
      ]}
      state={{
        settings: {
          dataCollectionGrants: {
            status: "supported",
            technical: false,
            personal: false,
          },
        },
      }}
    >
      <Routes>
        <Route
          path={ROUTES.dataConsentPrompt}
          element={<DataConsentPrompt />}
        />
        <Route
          path={ROUTES.account}
          element={<div data-testid="account-view-stub" />}
        />
      </Routes>
    </Wrapper>,
  );

describe("DataConsentPrompt", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses the Settings toggle's wording and links the privacy policy", () => {
    renderPrompt();

    expect(screen.getByText("Usage data sharing")).toBeInTheDocument();
    expect(
      screen.getByText(/^Help us improve Varial by sharing usage/),
    ).toHaveTextContent(/transaction amounts/);
    expect(screen.queryByText(/persistent ID/)).not.toBeInTheDocument();
    expect(screen.getByTestId("privacyPolicyLink")).toHaveAttribute(
      "href",
      PRIVACY_POLICY_URL,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("asks Firefox for every data type from the click, then continues", async () => {
    renderPrompt();

    fireEvent.click(screen.getByTestId("data-consent-continue"));

    // Checked before any await: Firefox only prompts for a call made while
    // handling the click.
    expect(requestDataCollection).toHaveBeenCalledWith([
      TECHNICAL_DATA,
      ...PERSONAL_DATA,
    ]);
    expect(await screen.findByTestId("account-view-stub")).toBeInTheDocument();
  });

  it("continues even when Firefox's prompt fails", async () => {
    (requestDataCollection as Mock).mockRejectedValueOnce(new Error("closed"));
    renderPrompt();

    fireEvent.click(screen.getByTestId("data-consent-continue"));

    expect(await screen.findByTestId("account-view-stub")).toBeInTheDocument();
  });

  it("asks only once when the button is clicked twice", () => {
    renderPrompt();

    fireEvent.click(screen.getByTestId("data-consent-continue"));
    fireEvent.click(screen.getByTestId("data-consent-continue"));

    expect(requestDataCollection).toHaveBeenCalledTimes(1);
  });
});
