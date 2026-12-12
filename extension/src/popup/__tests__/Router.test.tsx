import React from "react";
import * as ReactRedux from "react-redux";
import { render, screen } from "@testing-library/react";

import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { makeDummyStore, TEST_PUBLIC_KEY } from "popup/__testHelpers__";

// The routes under test render stand-ins. Home, where an unknown route lands,
// is one too: the real one loads the account.
jest.mock("popup/views/Debug", () => ({
  Debug: () => <div data-testid="debug-page" />,
}));
jest.mock("popup/views/IntegrationTest", () => ({
  IntegrationTest: () => <div data-testid="integration-test-page" />,
}));
jest.mock("popup/views/Account", () => ({
  Account: () => <div data-testid="home-page" />,
}));
// The session-lock listener the Router mounts listens to the background.
jest.mock("webextension-polyfill", () => ({
  runtime: {
    onMessage: { addListener: jest.fn(), removeListener: jest.fn() },
  },
}));

/**
 * The Router as a build defines its constants: the dev server sets
 * DEV_SERVER and DEV_EXTENSION, `yarn build:extension` (unpacked dev builds,
 * e2e's) only DEV_EXTENSION, a production build neither. Each loads a fresh
 * copy, sharing React and react-redux with this file's renderer and store.
 */
const loadRouter = ({
  isDevServer,
  isDev,
}: {
  isDevServer: boolean;
  isDev: boolean;
}) => {
  let Router!: typeof import("popup/Router").Router;
  jest.isolateModules(() => {
    jest.doMock("react", () => React);
    jest.doMock("react-redux", () => ReactRedux);
    jest.doMock("@shared/constants/services", () => ({
      ...jest.requireActual("@shared/constants/services"),
      DEV_SERVER: isDevServer,
    }));
    jest.doMock("@shared/helpers/dev", () => ({ isDev }));
    ({ Router } = require("popup/Router"));
  });
  return Router;
};

const DEV_BUILD = loadRouter({ isDevServer: false, isDev: true });
const PRODUCTION_BUILD = loadRouter({ isDevServer: false, isDev: false });

const renderAt = (Router: ReturnType<typeof loadRouter>, hash: string) => {
  window.location.hash = hash;
  const store = makeDummyStore({
    auth: {
      allAccounts: [{ publicKey: TEST_PUBLIC_KEY }],
      publicKey: TEST_PUBLIC_KEY,
      applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
    },
  });
  render(
    <ReactRedux.Provider store={store}>
      <Router />
    </ReactRedux.Provider>,
  );
};

describe("Router", () => {
  afterEach(() => {
    window.location.hash = "";
  });

  it("opens the Debug page in a dev build", async () => {
    renderAt(DEV_BUILD, "#/debug");

    expect(await screen.findByTestId("debug-page")).toBeInTheDocument();
  });

  it("has no Debug page in a production build: its route lands on Home", async () => {
    renderAt(PRODUCTION_BUILD, "#/debug");

    expect(await screen.findByTestId("home-page")).toBeInTheDocument();
    expect(screen.queryByTestId("debug-page")).not.toBeInTheDocument();
  });

  // It clears the app's data: only the dev server serves it.
  it.each([
    ["a dev build", DEV_BUILD],
    ["a production build", PRODUCTION_BUILD],
  ])(
    "has no integration test page in %s: its route lands on Home",
    async (_, Router) => {
      renderAt(Router, "#/integration-test");

      expect(await screen.findByTestId("home-page")).toBeInTheDocument();
      expect(
        screen.queryByTestId("integration-test-page"),
      ).not.toBeInTheDocument();
    },
  );
});
