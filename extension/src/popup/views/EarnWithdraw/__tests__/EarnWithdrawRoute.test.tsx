import React from "react";
import { render, screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";

import {
  FUTURENET_NETWORK_DETAILS,
  MAINNET_NETWORK_DETAILS,
  NetworkDetails,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { ROUTES } from "popup/constants/routes";
import {
  EarnWithdrawSeed,
  initialState as earnInitialState,
} from "popup/ducks/earn";
import { EarnWithdrawRoute } from "popup/views/EarnWithdraw/EarnWithdrawRoute";
import {
  TEST_PUBLIC_KEY,
  TEST_REMOTE_CONFIG,
  Wrapper,
} from "popup/__testHelpers__";

const OTHER_PUBLIC_KEY =
  "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

const SEED: EarnWithdrawSeed = {
  publicKey: TEST_PUBLIC_KEY,
  network: TESTNET_NETWORK_DETAILS.network,
  poolId: "CPOOL",
  poolName: "Fixed Pool v2",
  assetId: "CUSDC",
  code: "USDC",
  issuer: OTHER_PUBLIC_KEY,
  decimals: 7,
  collateralTokens: "10000000000",
  suppliedTokens: "0",
  totalTokens: "10000000000",
  priceUsd: 1,
};

const renderAtWithdraw = ({
  isInitialized = true,
  isPositionsEnabled = true,
  isWithdrawEnabled = true,
  seed = SEED,
  publicKey = TEST_PUBLIC_KEY,
  networkDetails = TESTNET_NETWORK_DETAILS,
}: {
  isInitialized?: boolean;
  isPositionsEnabled?: boolean;
  isWithdrawEnabled?: boolean;
  seed?: EarnWithdrawSeed | null;
  publicKey?: string;
  networkDetails?: NetworkDetails;
}) =>
  render(
    <Wrapper
      routes={[ROUTES.earnWithdraw]}
      state={{
        auth: { allAccounts: [{ publicKey }], publicKey },
        settings: { networkDetails },
        remoteConfig: {
          ...TEST_REMOTE_CONFIG,
          isInitialized,
          positions_enabled: isPositionsEnabled,
          earn_withdraw: isWithdrawEnabled,
        },
        earn: { ...earnInitialState, withdraw: seed },
      }}
    >
      <Routes>
        <Route path={ROUTES.account} element={<div data-testid="home" />} />
        <Route
          path={ROUTES.earnWithdraw}
          element={
            <EarnWithdrawRoute>
              <div data-testid="earn-withdraw" />
            </EarnWithdrawRoute>
          }
        />
      </Routes>
    </Wrapper>,
  );

const expectHome = () => {
  expect(screen.getByTestId("home")).toBeInTheDocument();
  expect(screen.queryByTestId("earn-withdraw")).not.toBeInTheDocument();
};

describe("EarnWithdrawRoute", () => {
  it("opens the withdrawal a position row seeded for this account", () => {
    renderAtWithdraw({});

    expect(screen.getByTestId("earn-withdraw")).toBeInTheDocument();
  });

  it("waits for the flags rather than turning a fresh load away", () => {
    // Until the flags load, earn_withdraw reads as off whatever it really is.
    renderAtWithdraw({ isInitialized: false });

    expect(screen.getByTestId("Loading")).toBeInTheDocument();
    expect(screen.queryByTestId("earn-withdraw")).not.toBeInTheDocument();
    expect(screen.queryByTestId("home")).not.toBeInTheDocument();
  });

  it("sends the user Home when earn_withdraw is off", () => {
    renderAtWithdraw({ isWithdrawEnabled: false });

    expectHome();
  });

  it("sends the user Home when Positions is off", () => {
    renderAtWithdraw({ isPositionsEnabled: false });

    expectHome();
  });

  it("sends the user Home on a network with no pool", () => {
    renderAtWithdraw({
      networkDetails: FUTURENET_NETWORK_DETAILS,
      seed: { ...SEED, network: FUTURENET_NETWORK_DETAILS.network },
    });

    expectHome();
  });

  it("sends the user Home with no withdrawal seeded", () => {
    // A typed or restored #/earn-withdraw: nothing to withdraw from.
    renderAtWithdraw({ seed: null });

    expectHome();
  });

  it("sends the user Home when the withdrawal is another account's", () => {
    renderAtWithdraw({ publicKey: OTHER_PUBLIC_KEY });

    expectHome();
  });

  it("sends the user Home when the withdrawal is another network's", () => {
    renderAtWithdraw({ networkDetails: MAINNET_NETWORK_DETAILS });

    expectHome();
  });
});
