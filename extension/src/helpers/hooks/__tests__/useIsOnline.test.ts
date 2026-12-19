import { act, renderHook } from "@testing-library/react";

import { useIsOnline } from "../useIsOnline";

const setNavigatorOnLine = (value: boolean) =>
  jest.spyOn(window.navigator, "onLine", "get").mockReturnValue(value);

describe("useIsOnline", () => {
  afterEach(() => jest.restoreAllMocks());

  it("reads navigator.onLine, then follows the offline and online events", () => {
    setNavigatorOnLine(true);
    const { result } = renderHook(() => useIsOnline());
    expect(result.current).toBe(true);

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(result.current).toBe(false);

    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(result.current).toBe(true);
  });

  it("starts offline when the browser is offline", () => {
    setNavigatorOnLine(false);
    const { result } = renderHook(() => useIsOnline());
    expect(result.current).toBe(false);
  });
});
