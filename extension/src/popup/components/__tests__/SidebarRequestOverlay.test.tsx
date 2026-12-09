import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";

import { SidebarRequestOverlay } from "popup/components/SidebarRequestOverlay";
import {
  SLIDEUP_MODAL_TRANSITION_MS,
  SlideupModal,
} from "popup/components/SlideupModal";
import { leaveSidebarRequest } from "popup/helpers/sidebarOverlay";

// In the sidebar, a request is drawn over Home. The request sheet slides up
// over it, and slides down before Home shows again.

const sheetState = (testId: string) =>
  screen.getByTestId(testId).closest(".SlideupModal")?.className;

const RequestSheet = () => (
  <SlideupModal isModalOpen setIsModalOpen={() => undefined}>
    <div data-testid="request-sheet">Confirm Transaction</div>
  </SlideupModal>
);

const renderLayers = ({
  request = <RequestSheet />,
}: {
  request?: React.ReactNode;
} = {}) => {
  const onHasSheetChange = jest.fn();
  const Layers = ({ hasRequest }: { hasRequest: boolean }) => (
    <>
      {hasRequest && (
        <SidebarRequestOverlay onHasSheetChange={onHasSheetChange}>
          {request}
        </SidebarRequestOverlay>
      )}
    </>
  );
  const view = render(<Layers hasRequest={false} />);
  view.rerender(<Layers hasRequest />);
  return { onHasSheetChange };
};

const advance = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

describe("SidebarRequestOverlay", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    jest.useRealTimers();
  });

  it("slides the request sheet up over home", () => {
    const { onHasSheetChange } = renderLayers();

    expect(sheetState("request-sheet")).toContain("closed");
    advance(0);
    expect(sheetState("request-sheet")).toContain("open");
    expect(onHasSheetChange).toHaveBeenLastCalledWith(true);
  });

  it("slides the request sheet down before leaving", () => {
    renderLayers();
    advance(0);
    const onLeft = jest.fn();

    act(() => {
      leaveSidebarRequest(onLeft);
    });

    expect(sheetState("request-sheet")).toContain("closed");
    expect(onLeft).not.toHaveBeenCalled();
    advance(SLIDEUP_MODAL_TRANSITION_MS);
    expect(onLeft).toHaveBeenCalledTimes(1);
  });

  it("covers home and leaves at once for a request that isn't a sheet", () => {
    const { onHasSheetChange } = renderLayers({
      request: <div data-testid="full-page">Loading</div>,
    });
    advance(0);
    const onLeft = jest.fn();

    act(() => {
      leaveSidebarRequest(onLeft);
    });

    expect(onLeft).toHaveBeenCalledTimes(1);
    expect(onHasSheetChange).not.toHaveBeenCalledWith(true);
    expect(screen.getByTestId("SidebarRequestOverlay")).not.toHaveClass(
      "SidebarRequestOverlay--sheet",
    );
  });

  it("lets clicks through to the sheet only, over a visible home", () => {
    renderLayers();

    expect(screen.getByTestId("SidebarRequestOverlay")).toHaveClass(
      "SidebarRequestOverlay--sheet",
    );
  });

  it("leaves at once with no request on screen", () => {
    const onLeft = jest.fn();

    leaveSidebarRequest(onLeft);

    expect(onLeft).toHaveBeenCalledTimes(1);
  });
});
