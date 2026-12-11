import { renderHook } from "@testing-library/react";

import { useCloseWhileShown } from "popup/helpers/useCloseWhileShown";
import { useSetupSigningFlow } from "popup/helpers/useSetupSigningFlow";

// In the sidebar, a newer request can replace a request's screen while it
// awaits signing. Its late window.close() must not close the sidebar (which
// rejects the newer request) or leave the newer request's screen.

let mockIsSidebarMode = true;
jest.mock("popup/helpers/isSidebarMode", () => ({
  isSidebarMode: () => mockIsSidebarMode,
}));

const mockDispatch = jest.fn();
jest.mock("react-redux", () => ({
  useDispatch: () => mockDispatch,
  useSelector: (selector: any) => selector(),
}));

jest.mock("popup/ducks/accountServices", () => ({
  confirmPassword: jest.fn(),
  hardwareWalletTypeSelector: () => "",
  hasPrivateKeySelector: () => true,
}));

jest.mock("popup/ducks/transactionSubmission", () => ({
  ShowOverlayStatus: { IDLE: "IDLE" },
  startHwSign: jest.fn(),
  transactionSubmissionSelector: () => ({
    hardwareWalletData: { status: "IDLE" },
  }),
}));

describe("useCloseWhileShown", () => {
  let closeSpy: jest.SpyInstance;

  beforeEach(() => {
    mockIsSidebarMode = true;
    mockDispatch.mockReset();
    closeSpy = jest.spyOn(window, "close").mockImplementation(() => undefined);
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
          jest.fn() as any,
          jest.fn(() => ({ type: "sign" })) as any,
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
