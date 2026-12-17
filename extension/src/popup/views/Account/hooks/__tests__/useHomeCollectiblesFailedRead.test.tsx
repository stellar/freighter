import React from "react";
import { Provider } from "react-redux";
import { act, renderHook } from "@testing-library/react";

import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import * as InternalApi from "@shared/api/internal";
import { sendMessageToBackground } from "@shared/api/helpers/extensionMessaging";
import { HOME_POLL_INTERVAL_MS } from "popup/constants/home";
import { makeDummyStore, TEST_PUBLIC_KEY } from "popup/__testHelpers__";

import { useHomeCollectibles } from "../useHomeCollectibles";

jest.mock("@shared/api/internal", () => ({
  ...jest.requireActual("@shared/api/internal"),
  getCollectibles: jest.fn(),
}));
jest.mock("@shared/api/helpers/extensionMessaging", () => ({
  sendMessageToBackground: jest.fn(),
}));
jest.mock("@sentry/browser", () => ({ captureException: jest.fn() }));
jest.mock("helpers/utils/collectibles/collectiblesCache", () => ({
  getCachedCollections: jest.fn(),
  hasValidCache: jest.fn().mockReturnValue(false),
}));
jest.mock("helpers/utils/collectibles/imagePreloader", () => ({
  preloadImages: jest.fn().mockResolvedValue(undefined),
  extractImageUrls: jest.fn().mockReturnValue([]),
}));

const getCollectiblesMock = InternalApi.getCollectibles as jest.Mock;
const sendMessageMock = sendMessageToBackground as jest.Mock;

const tick = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

// The real useGetCollectibles and fetchCollectibles under it, with the
// backend's answer stubbed: a failed /collectibles request has to surface as
// Home's error status, not as an empty list.
describe("useHomeCollectibles with a failing /collectibles request", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    getCollectiblesMock.mockResolvedValue({ collectiblesList: [] });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows the error, then loads on the next poll once the backend is back", async () => {
    sendMessageMock.mockResolvedValue({ status: 500, body: { error: "down" } });
    const store = makeDummyStore({});
    const { result } = renderHook(
      () =>
        useHomeCollectibles({
          publicKey: TEST_PUBLIC_KEY,
          networkDetails: MAINNET_NETWORK_DETAILS,
          isOnline: true,
        }),
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <Provider store={store}>{children}</Provider>
        ),
      },
    );

    await tick(0);
    expect(result.current).toEqual({ status: "error", collections: [] });

    sendMessageMock.mockResolvedValue({
      status: 200,
      body: { data: { collections: [] } },
    });
    await tick(HOME_POLL_INTERVAL_MS);
    expect(result.current).toEqual({ status: "loaded", collections: [] });

    const calls = sendMessageMock.mock.calls.length;
    await tick(HOME_POLL_INTERVAL_MS * 2);
    expect(sendMessageMock.mock.calls.length).toBe(calls);
  });
});
