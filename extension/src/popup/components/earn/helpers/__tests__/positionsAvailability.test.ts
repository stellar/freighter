import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { AppState } from "popup/App";
import { canWithdrawSelector } from "../positionsAvailability";

const CUSTOM_NETWORK = {
  ...MAINNET_NETWORK_DETAILS,
  network: "CUSTOM",
  networkName: "Custom",
  networkPassphrase: "Custom Network ; 2026",
};

const makeState = ({
  positions = true,
  withdraw = true,
  networkDetails = MAINNET_NETWORK_DETAILS,
  isInitialized = true,
}: {
  positions?: boolean;
  withdraw?: boolean;
  networkDetails?: typeof MAINNET_NETWORK_DETAILS;
  isInitialized?: boolean;
} = {}) =>
  ({
    settings: { networkDetails },
    remoteConfig: {
      isInitialized,
      positions_enabled: positions,
      earn_withdraw: withdraw,
    },
  }) as unknown as AppState;

describe("canWithdrawSelector", () => {
  it("is true with Positions and Withdraw on, on a network with an Earn pool", () => {
    expect(canWithdrawSelector(makeState())).toBe(true);
  });

  it("is false with earn_withdraw off", () => {
    expect(canWithdrawSelector(makeState({ withdraw: false }))).toBe(false);
  });

  it("is false with positions_enabled off", () => {
    expect(canWithdrawSelector(makeState({ positions: false }))).toBe(false);
  });

  it("is false on a network where Earn has no pool", () => {
    expect(
      canWithdrawSelector(makeState({ networkDetails: CUSTOM_NETWORK })),
    ).toBe(false);
  });

  it("is false until the flags have loaded", () => {
    expect(canWithdrawSelector(makeState({ isInitialized: false }))).toBe(
      false,
    );
  });
});
