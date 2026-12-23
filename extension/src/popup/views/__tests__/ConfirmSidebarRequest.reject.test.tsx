import type { Mock, MockInstance } from "vitest";
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import {
  MemoryRouter,
  NavigateFunction,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";

import { encodeObject } from "helpers/urls";
import { ROUTES } from "popup/constants/routes";
import { rejectSigningRequest } from "@shared/api/internal";
import { ConfirmSidebarRequest } from "popup/views/ConfirmSidebarRequest";

// Reject on the New Signing Request screen rejects the request, then calls
// window.close() (the sidebar listener goes home or closes the sidebar). A
// newer request can reuse the screen while the rejection is pending; the
// late close must not act on it.

vi.mock("@shared/api/internal", () => ({
  rejectSigningRequest: vi.fn(),
}));

vi.mock("popup/helpers/isSidebarMode", () => ({
  isSidebarMode: () => true,
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const routeFor = (uuid: string) =>
  `${ROUTES.confirmSidebarRequest}?next=${encodeURIComponent(
    `${ROUTES.signTransaction}?${encodeObject({ uuid })}`,
  )}`;

let navigateTo: NavigateFunction = () => undefined;
let currentSearch = "";
const LocationSpy = () => {
  navigateTo = useNavigate();
  currentSearch = useLocation().search;
  return null;
};

const renderScreen = () =>
  render(
    <MemoryRouter initialEntries={[routeFor("b")]}>
      <LocationSpy />
      <Routes>
        <Route
          path={ROUTES.confirmSidebarRequest}
          element={<ConfirmSidebarRequest />}
        />
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  );

describe("ConfirmSidebarRequest Reject", () => {
  let closeSpy: MockInstance;
  let finishRejecting: () => void;

  beforeEach(() => {
    (rejectSigningRequest as Mock).mockReturnValue(
      new Promise<void>((resolve) => {
        finishRejecting = resolve;
      }),
    );
    closeSpy = vi.spyOn(window, "close").mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    closeSpy.mockRestore();
    vi.clearAllMocks();
  });

  it("rejects the request, then closes", async () => {
    const { getByText } = renderScreen();

    fireEvent.click(getByText("Reject"));
    await act(async () => {
      finishRejecting();
    });

    expect(rejectSigningRequest).toHaveBeenCalledWith({ uuid: "b" });
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it("does not close if a newer request replaced it while rejecting", async () => {
    const { getByText } = renderScreen();

    fireEvent.click(getByText("Reject"));
    // Request C arrives and reuses this screen.
    act(() => {
      navigateTo(routeFor("c"));
    });
    await act(async () => {
      finishRejecting();
    });

    expect(rejectSigningRequest).toHaveBeenCalledWith({ uuid: "b" });
    expect(closeSpy).not.toHaveBeenCalled();
    expect(currentSearch).toBe(
      routeFor("c").split(ROUTES.confirmSidebarRequest)[1],
    );
  });

  it("does not close if the screen is gone while rejecting", async () => {
    const { getByText } = renderScreen();

    fireEvent.click(getByText("Reject"));
    act(() => {
      navigateTo(ROUTES.account);
    });
    await act(async () => {
      finishRejecting();
    });

    expect(closeSpy).not.toHaveBeenCalled();
  });
});
