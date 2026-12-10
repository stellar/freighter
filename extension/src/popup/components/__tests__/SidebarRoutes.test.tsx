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
import { SidebarRoutes } from "popup/components/SidebarRoutes";
import { ROUTES } from "popup/constants/routes";

// In the sidebar, a request route renders over Home, whatever screen the user
// was on. Home already on screen stays as it is.

let mounts: Record<string, number> = {};
const Screen = ({ name }: { name: string }) => {
  useEffect(() => {
    mounts[name] = (mounts[name] ?? 0) + 1;
  }, [name]);
  const { search } = useLocation();
  return (
    <div data-testid={name} data-search={search}>
      {name}
    </div>
  );
};

let navigateTo: NavigateFunction = () => undefined;
const NavigateSpy = () => {
  navigateTo = useNavigate();
  return null;
};

const routes = (
  <Route path="/">
    <Route index element={<Screen name="home" />} />
    <Route path={ROUTES.settings} element={<Screen name="settings" />} />
    <Route path={ROUTES.signMessage} element={<Screen name="request" />} />
    <Route
      path={ROUTES.confirmSidebarRequest}
      element={<Screen name="new-request" />}
    />
  </Route>
);

const PUBLIC_KEY = "G_PUBLIC_KEY";
const authState = (overrides: Record<string, unknown> = {}) => ({
  publicKey: PUBLIC_KEY,
  hasPrivateKey: true,
  applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
  allAccounts: [{ publicKey: PUBLIC_KEY, hardwareWalletType: WalletType.NONE }],
  ...overrides,
});

const renderRoutes = (initialEntry: string, auth = authState()) => {
  const store = makeDummyStore({ auth });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <NavigateSpy />
        <SidebarRoutes routes={routes} />
      </MemoryRouter>
    </Provider>,
  );
  return store;
};

const go = (to: string) =>
  act(() => {
    navigateTo(to, { replace: true });
  });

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

  it("draws a request over home, whatever screen the user was on", () => {
    renderRoutes(ROUTES.settings);

    go(ROUTES.signMessage);

    expect(screen.queryByTestId("settings")).toBeNull();
    expect(screen.getByTestId("home")).toBeInTheDocument();
    expect(screen.getByTestId("SidebarRequestOverlay")).toContainElement(
      screen.getByTestId("request"),
    );
  });

  it("keeps home as it is when a request starts on it", () => {
    renderRoutes(ROUTES.account);
    expect(mounts.home).toBe(1);

    go(ROUTES.signMessage);
    expect(mounts.home).toBe(1);

    go(ROUTES.account);
    expect(mounts.home).toBe(1);
    expect(screen.queryByTestId("request")).toBeNull();
  });

  it("mounts home fresh when a request starts while a dialog is open on it", () => {
    renderRoutes(ROUTES.account);
    // Like a token's details: Radix draws it in a portal on <body>.
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    document.body.appendChild(dialog);

    go(ROUTES.signMessage);
    dialog.remove();

    expect(mounts.home).toBe(2);
  });

  it("mounts home without the URL that opened its dialog", () => {
    // Back from Send, Home's URL opens a token's details.
    renderRoutes(`${ROUTES.account}?asset_detail=XLM`);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    document.body.appendChild(dialog);

    go(ROUTES.signMessage);
    dialog.remove();

    expect(screen.getByTestId("home").dataset.search).toBe("");
  });

  it("keeps home's URL when it stays as it is", () => {
    renderRoutes(`${ROUTES.account}?tab=collectibles`);

    go(ROUTES.signMessage);

    expect(screen.getByTestId("home").dataset.search).toBe("?tab=collectibles");
  });

  it("mounts home fresh when a request starts over another screen", () => {
    renderRoutes(ROUTES.settings);

    go(ROUTES.signMessage);
    expect(mounts.home).toBe(1);

    go(ROUTES.account);
    expect(mounts.home).toBe(1);
  });

  it("keeps home mounted through back-to-back requests", () => {
    renderRoutes(ROUTES.settings);

    go(ROUTES.signMessage);
    go(ROUTES.confirmSidebarRequest);
    go(`${ROUTES.signMessage}?next`);
    go(ROUTES.account);
    go(`${ROUTES.signMessage}?again`);

    expect(mounts.home).toBe(1);
  });

  it("draws nothing underneath while the wallet is locked", () => {
    renderRoutes(ROUTES.signMessage, authState({ hasPrivateKey: false }));

    expect(screen.queryByTestId("home")).toBeNull();
    expect(screen.getByTestId("request")).toBeInTheDocument();
  });

  it("keeps home while app data loads", () => {
    // Fetching app data sets APPLICATION_LOADING, even from the cache.
    renderRoutes(
      ROUTES.signMessage,
      authState({ applicationState: APPLICATION_STATE.APPLICATION_LOADING }),
    );

    expect(screen.getByTestId("home")).toBeInTheDocument();
  });

  it("draws nothing underneath before onboarding is done", () => {
    renderRoutes(
      ROUTES.signMessage,
      authState({ applicationState: APPLICATION_STATE.APPLICATION_STARTED }),
    );

    expect(screen.queryByTestId("home")).toBeNull();
  });

  it("keeps home out of reach under a request, and back after it", () => {
    renderRoutes(ROUTES.account);
    const base = () => screen.getByTestId("home").closest(".SidebarBaseLayer");
    expect(base()).not.toHaveAttribute("inert");

    go(ROUTES.signMessage);
    expect(base()).toHaveAttribute("inert");
    expect(base()).toHaveClass("SidebarBaseLayer--covered");

    go(ROUTES.account);
    expect(base()).not.toHaveAttribute("inert");
    expect(base()).not.toHaveClass("SidebarBaseLayer--covered");
  });

  it("remounts home when a request switches the active account", () => {
    const store = renderRoutes(ROUTES.signMessage);
    expect(mounts.home).toBe(1);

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

    expect(mounts.home).toBe(2);
  });
});
