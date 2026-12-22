import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Route, Routes, useLocation, useNavigate } from "react-router-dom";

import * as ApiInternal from "@shared/api/internal";
import { ROUTES } from "popup/constants/routes";
import { Wrapper, getTestStore } from "popup/__testHelpers__";
import { setDataCollectionGrants } from "popup/ducks/settings";
import { DataCollectionGrants } from "popup/helpers/dataCollectionConsent";
import { useDataConsentPrompt } from "popup/helpers/dataConsentPrompt";

const Home = ({ isReady }: { isReady: boolean }) => {
  useDataConsentPrompt(isReady);
  const navigate = useNavigate();
  return (
    <div data-testid="home">
      <button onClick={() => navigate(ROUTES.sendPayment)}>Send</button>
    </div>
  );
};

const PromptStub = () => {
  const location = useLocation();
  return (
    <div data-testid="data-consent-prompt-stub">
      {(location.state as { destination?: string })?.destination}
    </div>
  );
};

const renderHome = (
  dataCollectionGrants: DataCollectionGrants,
  isReady = true,
) =>
  render(
    <Wrapper
      routes={[ROUTES.account]}
      state={{ settings: { dataCollectionGrants } }}
    >
      <Routes>
        <Route path={ROUTES.account} element={<Home isReady={isReady} />} />
        <Route path={ROUTES.dataConsentPrompt} element={<PromptStub />} />
        <Route
          path={ROUTES.sendPayment}
          element={<div data-testid="send-stub" />}
        />
      </Routes>
    </Wrapper>,
  );

const firefox = (technical: boolean, personal: boolean) => ({
  status: "supported" as const,
  technical,
  personal,
});

describe("useDataConsentPrompt", () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ["nothing", firefox(false, false)],
    ["diagnostics only", firefox(true, false)],
  ])(
    "sends a Firefox user who granted %s to the prompt, then back home",
    async (_, grants) => {
      jest.spyOn(ApiInternal, "claimDataConsentPrompt").mockResolvedValue(true);
      renderHome(grants);

      expect(
        await screen.findByTestId("data-consent-prompt-stub"),
      ).toHaveTextContent(ROUTES.account);
    },
  );

  it("stays home once the prompt has been shown", async () => {
    const claim = jest
      .spyOn(ApiInternal, "claimDataConsentPrompt")
      .mockResolvedValue(false);
    renderHome(firefox(false, false));

    await waitFor(() => expect(claim).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("home")).toBeInTheDocument();
  });

  it("stays home when the claim fails", async () => {
    const claim = jest
      .spyOn(ApiInternal, "claimDataConsentPrompt")
      .mockRejectedValue(new Error("no background"));
    renderHome(firefox(false, false));

    await waitFor(() => expect(claim).toHaveBeenCalled());
    expect(screen.getByTestId("home")).toBeInTheDocument();
  });

  it.each([
    [
      "Chrome",
      { status: "unsupported" as const, technical: false, personal: false },
    ],
    ["a Firefox user who granted everything", firefox(true, true)],
  ])("doesn't ask %s", async (_, grants) => {
    const claim = jest.spyOn(ApiInternal, "claimDataConsentPrompt");
    renderHome(grants);

    await act(async () => {});
    expect(claim).not.toHaveBeenCalled();
  });

  it("doesn't claim before Home is ready", async () => {
    const claim = jest.spyOn(ApiInternal, "claimDataConsentPrompt");
    renderHome(firefox(false, false), false);

    await act(async () => {});
    expect(claim).not.toHaveBeenCalled();
  });

  it("decides once the grants have been read, not before", async () => {
    const claim = jest
      .spyOn(ApiInternal, "claimDataConsentPrompt")
      .mockResolvedValue(true);
    renderHome({ status: "unknown", technical: false, personal: false });

    await act(async () => {});
    expect(claim).not.toHaveBeenCalled();

    act(() => {
      getTestStore()!.dispatch(setDataCollectionGrants(firefox(false, false)));
    });

    expect(
      await screen.findByTestId("data-consent-prompt-stub"),
    ).toBeInTheDocument();
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it("doesn't pull the user off a screen they moved to while it was claimed", async () => {
    let resolveClaim: (value: boolean) => void = () => {};
    jest
      .spyOn(ApiInternal, "claimDataConsentPrompt")
      .mockReturnValue(new Promise((resolve) => (resolveClaim = resolve)));
    renderHome(firefox(false, false));

    fireEvent.click(screen.getByText("Send"));
    await act(async () => resolveClaim(true));

    expect(screen.getByTestId("send-stub")).toBeInTheDocument();
    expect(screen.queryByTestId("data-consent-prompt-stub")).toBeNull();
  });
});
