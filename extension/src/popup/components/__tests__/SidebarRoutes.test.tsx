import React, { useEffect } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import {
  MemoryRouter,
  NavigateFunction,
  Route,
  useLocation,
  useNavigate,
} from "react-router-dom";

import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { WalletType } from "@shared/constants/hardwareWallet";
import { makeDummyStore } from "popup/__testHelpers__";
import { Sheet } from "popup/basics/shadcn/Sheet";
import { getBackgroundLocation } from "popup/helpers/sidebarOverlay";
import { SidebarRoutes } from "popup/components/SidebarRoutes";
import { ROUTES } from "popup/constants/routes";

// In the sidebar, a request route renders over the screen in its
// backgroundLocation state (or home), which stays mounted underneath.

let mounts: Record<string, number> = {};
const Screen = ({ name }: { name: string }) => {
  useEffect(() => {
    mounts[name] = (mounts[name] ?? 0) + 1;
  }, [name]);
  return <div data-testid={name}>{name}</div>;
};

let navigateTo: NavigateFunction = () => undefined;
let currentState: unknown = null;
const NavigateSpy = () => {
  navigateTo = useNavigate();
  currentState = useLocation().state;
  return null;
};

// A screen with an open Radix sheet, like Earn.
const SheetScreen = () => (
  <>
    <Screen name="earn" />
    <Sheet open onOpenChange={() => undefined} />
  </>
);

const routes = (
  <Route path="/">
    <Route index element={<Screen name="home" />} />
    <Route path={ROUTES.settings} element={<Screen name="settings" />} />
    <Route path={ROUTES.signMessage} element={<Screen name="request" />} />
    <Route path={ROUTES.addToken} element={<Screen name="add-token" />} />
    <Route path={ROUTES.discover} element={<SheetScreen />} />
  </Route>
);

const PUBLIC_KEY = "G_PUBLIC_KEY";
const authState = ({
  hardwareWalletType = WalletType.NONE,
  ...overrides
}: Record<string, unknown> = {}) => ({
  publicKey: PUBLIC_KEY,
  hasPrivateKey: true,
  applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
  allAccounts: [{ publicKey: PUBLIC_KEY, hardwareWalletType }],
  ...overrides,
});

const requestOver = (pathname: string) => ({
  pathname: ROUTES.signMessage,
  state: { backgroundLocation: { pathname, search: "", hash: "" } },
});

const renderRoutes = (
  initialEntry:
    | string
    | { pathname: string; state: ReturnType<typeof requestOver>["state"] },
  auth = authState(),
) =>
  render(
    <Provider store={makeDummyStore({ auth })}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <NavigateSpy />
        <SidebarRoutes routes={routes} />
      </MemoryRouter>
    </Provider>,
  );

describe("SidebarRoutes", () => {
  beforeEach(() => {
    mounts = {};
  });

  afterEach(cleanup);

  it("renders other screens as usual", () => {
    renderRoutes(ROUTES.settings);

    expect(screen.getByTestId("settings")).toBeInTheDocument();
    expect(screen.queryByTestId("SidebarRequestOverlay")).toBeNull();
  });

  it("draws a request over the screen the user was on", () => {
    renderRoutes(requestOver(ROUTES.settings));

    expect(screen.getByTestId("settings")).toBeInTheDocument();
    expect(screen.getByTestId("SidebarRequestOverlay")).toContainElement(
      screen.getByTestId("request"),
    );
  });

  it("draws a request over home when no screen was given", () => {
    renderRoutes(ROUTES.signMessage);

    expect(screen.getByTestId("home")).toBeInTheDocument();
    expect(screen.getByTestId("request")).toBeInTheDocument();
  });

  it("keeps the screen underneath mounted through the request", () => {
    renderRoutes(ROUTES.settings);

    act(() => {
      navigateTo(ROUTES.signMessage, {
        state: requestOver(ROUTES.settings).state,
      });
    });
    act(() => {
      navigateTo(ROUTES.settings, { replace: true });
    });

    expect(mounts.settings).toBe(1);
    expect(screen.queryByTestId("request")).toBeNull();
  });

  it("draws nothing underneath while the wallet is locked", () => {
    renderRoutes(
      requestOver(ROUTES.settings),
      authState({ hasPrivateKey: false }),
    );

    expect(screen.queryByTestId("settings")).toBeNull();
    expect(screen.getByTestId("request")).toBeInTheDocument();
  });

  it("uses a freshly loaded home underneath with a hardware wallet", () => {
    renderRoutes(
      ROUTES.account,
      authState({ hardwareWalletType: WalletType.LEDGER }),
    );
    expect(mounts.home).toBe(1);

    act(() => {
      navigateTo(ROUTES.signMessage, {
        state: requestOver(ROUTES.settings).state,
      });
    });

    expect(screen.queryByTestId("settings")).toBeNull();
    expect(screen.getByTestId("home")).toBeInTheDocument();
    expect(mounts.home).toBe(2);
  });

  it("keeps the base while app data loads", () => {
    // Fetching app data sets APPLICATION_LOADING, even from the cache.
    renderRoutes(
      requestOver(ROUTES.settings),
      authState({ applicationState: APPLICATION_STATE.APPLICATION_LOADING }),
    );

    expect(screen.getByTestId("settings")).toBeInTheDocument();
  });

  it("draws nothing underneath before onboarding is done", () => {
    renderRoutes(
      requestOver(ROUTES.settings),
      authState({ applicationState: APPLICATION_STATE.APPLICATION_STARTED }),
    );

    expect(screen.queryByTestId("settings")).toBeNull();
  });

  it("uses a freshly loaded home underneath Add Token", () => {
    renderRoutes({
      pathname: ROUTES.addToken,
      state: requestOver(ROUTES.settings).state,
    });

    expect(screen.queryByTestId("settings")).toBeNull();
    expect(screen.getByTestId("home")).toBeInTheDocument();
  });

  it("keeps the base out of reach under a request, and back after it", () => {
    renderRoutes(ROUTES.settings);
    const base = () =>
      screen.getByTestId("settings").closest(".SidebarBaseLayer");
    expect(base()).not.toHaveAttribute("inert");

    act(() => {
      navigateTo(ROUTES.signMessage, {
        state: requestOver(ROUTES.settings).state,
      });
    });
    expect(base()).toHaveAttribute("inert");
    expect(base()).toHaveClass("SidebarBaseLayer--covered");

    act(() => {
      navigateTo(ROUTES.settings, { replace: true });
    });
    expect(base()).not.toHaveAttribute("inert");
    expect(base()).not.toHaveClass("SidebarBaseLayer--covered");
  });

  it("records home underneath once the screen is discarded", () => {
    renderRoutes({
      pathname: ROUTES.addToken,
      state: requestOver(ROUTES.settings).state,
    });

    // A replacing request and the return afterwards use home too.
    expect(getBackgroundLocation(currentState)?.pathname).toBe(ROUTES.account);
    // Recording it doesn't remount the request.
    expect(mounts["add-token"]).toBe(1);
  });

  it("uses home underneath when a Radix sheet is open", () => {
    renderRoutes(ROUTES.discover);
    expect(screen.getByTestId("earn")).toBeInTheDocument();

    act(() => {
      navigateTo(ROUTES.signMessage, {
        state: requestOver(ROUTES.discover).state,
      });
    });

    expect(screen.queryByTestId("earn")).toBeNull();
    expect(screen.getByTestId("home")).toBeInTheDocument();
    expect(getBackgroundLocation(currentState)?.pathname).toBe(ROUTES.account);
  });

  it("reloads the base when a request switches the active account", () => {
    const store = makeDummyStore({ auth: authState() });
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={[requestOver(ROUTES.settings)]}>
          <NavigateSpy />
          <SidebarRoutes routes={routes} />
        </MemoryRouter>
      </Provider>,
    );
    expect(mounts.settings).toBe(1);

    // The request signs with another account, and makes it active.
    act(() => {
      store.dispatch({
        type: "auth/saveAccount",
        payload: {
          ...authState(),
          publicKey: "G_OTHER_KEY",
          allAccounts: [
            { publicKey: "G_OTHER_KEY", hardwareWalletType: WalletType.NONE },
          ],
        },
      });
    });

    expect(mounts.settings).toBe(2);
  });
});
