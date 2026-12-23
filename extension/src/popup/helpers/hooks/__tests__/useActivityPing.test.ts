import type { Mock } from "vitest";
import { renderHook } from "@testing-library/react";

import { sendMessageToBackground } from "@shared/api/helpers/extensionMessaging";
import { SERVICE_TYPES } from "@shared/constants/services";
import { useActivityPing } from "../useActivityPing";

vi.mock("@shared/api/helpers/extensionMessaging", () => ({
  sendMessageToBackground: vi.fn().mockResolvedValue({}),
}));

const activityEvents = ["mousedown", "keydown", "touchstart", "wheel"];

describe("useActivityPing", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    (sendMessageToBackground as Mock).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends USER_ACTIVITY on the first event and throttles events within 5 seconds", () => {
    renderHook(() => useActivityPing(true));

    window.dispatchEvent(new MouseEvent("mousedown"));
    window.dispatchEvent(new KeyboardEvent("keydown"));

    expect(sendMessageToBackground).toHaveBeenCalledTimes(1);
    expect(sendMessageToBackground).toHaveBeenCalledWith({
      type: SERVICE_TYPES.USER_ACTIVITY,
      activePublicKey: "",
    });
  });

  it("sends another ping after the 5 second throttle window", () => {
    renderHook(() => useActivityPing(true));

    window.dispatchEvent(new MouseEvent("mousedown"));
    vi.setSystemTime(14_999);
    window.dispatchEvent(new WheelEvent("wheel"));
    vi.setSystemTime(15_000);
    window.dispatchEvent(new WheelEvent("wheel"));

    expect(sendMessageToBackground).toHaveBeenCalledTimes(2);
  });

  it("listens to all configured activity events", () => {
    renderHook(() => useActivityPing(true));

    for (const eventName of activityEvents) {
      (sendMessageToBackground as Mock).mockClear();
      vi.setSystemTime(Date.now() + 5_000);
      window.dispatchEvent(new Event(eventName));
      expect(sendMessageToBackground).toHaveBeenCalledTimes(1);
    }
  });

  it("cleans up listeners on unmount", () => {
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");

    const { unmount } = renderHook(() => useActivityPing(true));
    unmount();

    for (const eventName of activityEvents) {
      expect(addSpy).toHaveBeenCalledWith(eventName, expect.any(Function), {
        passive: true,
      });
      expect(removeSpy).toHaveBeenCalledWith(eventName, expect.any(Function));
    }

    addSpy.mockRestore();
    removeSpy.mockRestore();
  });

  it("does not register listeners when locked", () => {
    const addSpy = vi.spyOn(window, "addEventListener");

    renderHook(() => useActivityPing(false));
    window.dispatchEvent(new MouseEvent("mousedown"));

    for (const eventName of activityEvents) {
      expect(addSpy).not.toHaveBeenCalledWith(
        eventName,
        expect.any(Function),
        expect.anything(),
      );
    }
    expect(sendMessageToBackground).not.toHaveBeenCalled();

    addSpy.mockRestore();
  });

  it("does not ping on mount (only user input resets the timer)", () => {
    renderHook(() => useActivityPing(true));

    expect(sendMessageToBackground).not.toHaveBeenCalled();
  });

  it("does not ping on mount when locked", () => {
    renderHook(() => useActivityPing(false));

    expect(sendMessageToBackground).not.toHaveBeenCalled();
  });
});
