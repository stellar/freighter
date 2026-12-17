import { renderHook } from "@testing-library/react";

import { trackHomeTabErrorShown } from "popup/metrics/home";
import { TabsList } from "popup/views/Account/contexts/activeTabContext";
import {
  resetReportedHomeTabErrors,
  useTabErrorShownMetric,
} from "popup/views/Account/hooks/useTabErrorShownMetric";

jest.mock("popup/metrics/home", () => ({
  trackHomeTabErrorShown: jest.fn(),
}));
const tracked = trackHomeTabErrorShown as jest.Mock;

const NO_ERRORS = {
  [TabsList.TOKENS]: false,
  [TabsList.POSITIONS]: false,
  [TabsList.COLLECTIBLES]: false,
};
const tokensError = { ...NO_ERRORS, [TabsList.TOKENS]: true };
const NONE_LOADED = NO_ERRORS;
const ALL_LOADED = {
  [TabsList.TOKENS]: true,
  [TabsList.POSITIONS]: true,
  [TabsList.COLLECTIBLES]: true,
};

type Params = Parameters<typeof useTabErrorShownMetric>[0];
const setup = (initial: Params) =>
  renderHook((params: Params) => useTabErrorShownMetric(params), {
    initialProps: initial,
  });

describe("useTabErrorShownMetric", () => {
  beforeEach(() => {
    tracked.mockReset();
    resetReportedHomeTabErrors();
  });

  it("fires once when the panel shows", () => {
    setup({
      accountKey: "G1:PUBLIC",
      activeTab: TabsList.TOKENS,
      errorTabs: tokensError,
      loadedTabs: NONE_LOADED,
    });

    expect(tracked).toHaveBeenCalledTimes(1);
    expect(tracked).toHaveBeenCalledWith(TabsList.TOKENS);
  });

  it("doesn't fire again on re-renders, polls or retries", () => {
    const params = {
      accountKey: "G1:PUBLIC",
      activeTab: TabsList.TOKENS,
      errorTabs: tokensError,
      loadedTabs: NONE_LOADED,
    };
    const { rerender } = setup(params);
    rerender({
      ...params,
      errorTabs: { ...tokensError },
      loadedTabs: NONE_LOADED,
    });
    rerender({
      ...params,
      errorTabs: { ...tokensError },
      loadedTabs: NONE_LOADED,
    });

    expect(tracked).toHaveBeenCalledTimes(1);
  });

  it("doesn't fire again when the user leaves the tab and comes back while it's still in error", () => {
    const { rerender } = setup({
      accountKey: "G1:PUBLIC",
      activeTab: TabsList.TOKENS,
      errorTabs: tokensError,
      loadedTabs: NONE_LOADED,
    });
    rerender({
      accountKey: "G1:PUBLIC",
      activeTab: TabsList.COLLECTIBLES,
      errorTabs: tokensError,
      loadedTabs: NONE_LOADED,
    });
    rerender({
      accountKey: "G1:PUBLIC",
      activeTab: TabsList.TOKENS,
      errorTabs: tokensError,
      loadedTabs: NONE_LOADED,
    });

    expect(tracked).toHaveBeenCalledTimes(1);
  });

  it("fires again after a good read cleared it and it fails again", () => {
    const params = {
      accountKey: "G1:PUBLIC",
      activeTab: TabsList.TOKENS,
    };
    const { rerender } = setup({
      ...params,
      errorTabs: tokensError,
      loadedTabs: NONE_LOADED,
    });
    rerender({ ...params, errorTabs: NO_ERRORS, loadedTabs: ALL_LOADED });
    rerender({ ...params, errorTabs: tokensError, loadedTabs: NONE_LOADED });

    expect(tracked).toHaveBeenCalledTimes(2);
  });

  it("doesn't fire again when Home remounts through loading back to the error", () => {
    const params = { accountKey: "G1:PUBLIC", activeTab: TabsList.TOKENS };
    const first = setup({
      ...params,
      errorTabs: tokensError,
      loadedTabs: NONE_LOADED,
    });
    first.unmount();
    // The remounted section restarts as loading: neither error nor loaded.
    const second = setup({
      ...params,
      errorTabs: NO_ERRORS,
      loadedTabs: NONE_LOADED,
    });
    second.rerender({
      ...params,
      errorTabs: tokensError,
      loadedTabs: NONE_LOADED,
    });

    expect(tracked).toHaveBeenCalledTimes(1);
  });

  it("fires for another account on its own", () => {
    const { rerender } = setup({
      accountKey: "G1:PUBLIC",
      activeTab: TabsList.TOKENS,
      errorTabs: tokensError,
      loadedTabs: NONE_LOADED,
    });
    rerender({
      accountKey: "G2:PUBLIC",
      activeTab: TabsList.TOKENS,
      errorTabs: tokensError,
      loadedTabs: NONE_LOADED,
    });

    expect(tracked).toHaveBeenCalledTimes(2);
  });

  it("doesn't fire for an error tab that isn't on screen until it is", () => {
    const errors = { ...NO_ERRORS, [TabsList.COLLECTIBLES]: true };
    const { rerender } = setup({
      accountKey: "G1:PUBLIC",
      activeTab: TabsList.TOKENS,
      errorTabs: errors,
      loadedTabs: NONE_LOADED,
    });
    expect(tracked).not.toHaveBeenCalled();

    rerender({
      accountKey: "G1:PUBLIC",
      activeTab: TabsList.COLLECTIBLES,
      errorTabs: errors,
      loadedTabs: NONE_LOADED,
    });
    expect(tracked).toHaveBeenCalledTimes(1);
    expect(tracked).toHaveBeenCalledWith(TabsList.COLLECTIBLES);
  });

  it("doesn't fire again when Home remounts on an error still on screen", () => {
    const params = {
      accountKey: "G1:PUBLIC",
      activeTab: TabsList.TOKENS,
      errorTabs: tokensError,
      loadedTabs: NONE_LOADED,
    };
    const first = setup(params);
    first.unmount();
    setup(params);

    expect(tracked).toHaveBeenCalledTimes(1);
  });
});
