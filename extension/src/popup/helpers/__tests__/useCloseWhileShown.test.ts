import type { MockInstance } from "vitest";
import { renderHook } from "@testing-library/react";

import { useCloseWhileShown } from "popup/helpers/useCloseWhileShown";
import { useSetupSigningFlow } from "popup/helpers/useSetupSigningFlow";

// In the sidebar, a newer request can replace a request's screen while it
// awaits signing. Its late window.close() must not close the sidebar (which
// rejects the newer request) or leave the newer request's screen.

let mockIsSidebarMode = vi.hoisted(() => true);
vi.mock("popup/helpers/isSidebarMode", () => ({
  isSidebarMode: () => mockIsSidebarMode,
}));

const mockDispatch = vi.hoisted(() => vi.fn());
vi.mock("react-redux", () => ({
  useDispatch: () => mockDispatch,
  useSelector: (selector: any) => selector(),
}));

vi.mock("popup/ducks/accountServices", () => ({
  confirmPassword: vi.fn(),
  hardwareWalletTypeSelector: () => "",
  hasPrivateKeySelector: () => true,
}));

vi.mock("popup/ducks/transactionSubmission", () => ({
  ShowOverlayStatus: { IDLE: "IDLE" },
  startHwSign: vi.fn(),
  transactionSubmissionSelector: () => ({
    hardwareWalletData: { status: "IDLE" },
  }),
}));

describe("useCloseWhileShown", () => {
  let closeSpy: MockInstance;

  beforeEach(() => {
    mockIsSidebarMode = true;
    mockDispatch.mockReset();
    closeSpy = vi.spyOn(window, "close").mockImplementation(() => undefined);
  });

  afterEach(() => {
    closeSpy.mockRestore();
  });

  it("closes while the screen is shown", () => {
    const { result } = renderHook(() => useCloseWhileShown());

    result.current();

    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it("does nothing in the sidebar once the screen is gone", () => {
    const { result, unmount } = renderHook(() => useCloseWhileShown());
    const close = result.current;

    unmount();
    close();

    expect(closeSpy).not.toHaveBeenCalled();
  });

  it("still closes a popup window once the screen is gone", () => {
    mockIsSidebarMode = false;
    const { result, unmount } = renderHook(() => useCloseWhileShown());
    const close = result.current;

    unmount();
    close();

    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  describe("useSetupSigningFlow", () => {
    const setup = () =>
      renderHook(() =>
        useSetupSigningFlow(
          vi.fn() as any,
          vi.fn(() => ({ type: "sign" })) as any,
          "xdr",
          "uuid-a",
        ),
      );

    it("does not close after signing if a newer request replaced the screen", async () => {
      let finishSigning: () => void = () => undefined;
      mockDispatch.mockReturnValue(
        new Promise<void>((resolve) => {
          finishSigning = resolve;
        }),
      );
      const { result, unmount } = setup();

      const approving = result.current.handleApprove();
      // A newer request replaces this screen while signing is in progress.
      unmount();
      finishSigning();
      await approving;

      expect(closeSpy).not.toHaveBeenCalled();
    });

    it("closes after signing while the screen is shown", async () => {
      mockDispatch.mockResolvedValue(undefined);
      const { result } = setup();

      await result.current.handleApprove();

      expect(closeSpy).toHaveBeenCalledTimes(1);
    });
  });
});
