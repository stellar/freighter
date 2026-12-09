import React, { useState } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";

import { SidebarRequestOverlay } from "popup/components/SidebarRequestOverlay";
import {
  SLIDEUP_MODAL_TRANSITION_MS,
  SlideupModal,
} from "popup/components/SlideupModal";
import {
  leaveSidebarRequest,
  SheetVisibilityContext,
} from "popup/helpers/sidebarOverlay";

// In the sidebar, a request is drawn over the screen the user was on. Open
// sheets on that screen slide down first and come back afterwards, and the
// request sheet slides down before the base shows again.

const BASE_COVERED = { isHidden: true, isCoveringBase: true };
const BASE_SHOWN = { isHidden: false, isCoveringBase: true };

const sheetState = (testId: string) =>
  screen.getByTestId(testId).closest(".SlideupModal")?.className;

const BaseSheet = ({ isCovered }: { isCovered: boolean }) => {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <SheetVisibilityContext.Provider
      value={isCovered ? BASE_COVERED : BASE_SHOWN}
    >
      <SlideupModal isModalOpen={isOpen} setIsModalOpen={setIsOpen}>
        <div data-testid="base-sheet">Asset details</div>
      </SlideupModal>
    </SheetVisibilityContext.Provider>
  );
};

const RequestSheet = () => (
  <SlideupModal isModalOpen setIsModalOpen={() => undefined}>
    <div data-testid="request-sheet">Confirm Transaction</div>
  </SlideupModal>
);

const renderLayers = ({
  hasBaseSheet,
  request = <RequestSheet />,
}: {
  hasBaseSheet: boolean;
  request?: React.ReactNode;
}) => {
  const onHasSheetChange = jest.fn();
  const Layers = ({ hasRequest }: { hasRequest: boolean }) => (
    <>
      {hasBaseSheet && <BaseSheet isCovered={hasRequest} />}
      {hasRequest && (
        <SidebarRequestOverlay onHasSheetChange={onHasSheetChange}>
          {request}
        </SidebarRequestOverlay>
      )}
    </>
  );
  const view = render(<Layers hasRequest={false} />);
  view.rerender(<Layers hasRequest />);
  const endRequest = () => view.rerender(<Layers hasRequest={false} />);
  return { onHasSheetChange, endRequest };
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

  it("slides the request sheet up at once over a screen with no open sheet", () => {
    const { onHasSheetChange } = renderLayers({ hasBaseSheet: false });

    expect(sheetState("request-sheet")).toContain("closed");
    advance(0);
    expect(sheetState("request-sheet")).toContain("open");
    expect(onHasSheetChange).toHaveBeenLastCalledWith(true);
  });

  it("slides an open base sheet down before the request sheet slides up", () => {
    renderLayers({ hasBaseSheet: true });

    expect(sheetState("base-sheet")).toContain("closed");
    expect(sheetState("request-sheet")).toContain("closed");

    advance(SLIDEUP_MODAL_TRANSITION_MS - 1);
    expect(sheetState("request-sheet")).toContain("closed");
    advance(1);
    expect(sheetState("request-sheet")).toContain("open");
  });

  it("brings the base sheet back, unchanged, once the request ends", () => {
    const { endRequest } = renderLayers({ hasBaseSheet: true });
    advance(SLIDEUP_MODAL_TRANSITION_MS);

    // Its screen still thinks it is open: hiding it told the screen nothing.
    expect(screen.getByTestId("base-sheet")).toHaveTextContent("Asset details");

    endRequest();
    expect(sheetState("base-sheet")).toContain("open");
  });

  it("slides the request sheet down before leaving", () => {
    renderLayers({ hasBaseSheet: false });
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

  it("covers the base and leaves at once for a request that isn't a sheet", () => {
    const { onHasSheetChange } = renderLayers({
      hasBaseSheet: false,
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

  it("lets clicks through to the sheet only, over a visible base", () => {
    renderLayers({ hasBaseSheet: false });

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
