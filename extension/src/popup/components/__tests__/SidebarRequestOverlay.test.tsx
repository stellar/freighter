import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";

import { SidebarRequestOverlay } from "popup/components/SidebarRequestOverlay";
import {
  SLIDEUP_MODAL_TRANSITION_MS,
  SlideupModal,
} from "popup/components/SlideupModal";
import { Loading } from "popup/components/Loading";
import {
  leaveSidebarRequest,
  SidebarHomeState,
} from "popup/helpers/sidebarOverlay";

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
  const onShowsHomeChange = jest.fn();
  const Layers = ({ hasRequest }: { hasRequest: boolean }) => (
    <>
      {hasRequest && (
        <SidebarRequestOverlay onShowsHomeChange={onShowsHomeChange}>
          {request}
        </SidebarRequestOverlay>
      )}
    </>
  );
  const view = render(<Layers hasRequest={false} />);
  view.rerender(<Layers hasRequest />);
  return { onShowsHomeChange, view, Layers };
};

const advance = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });
// The sheet opens two animation frames after it mounts.
const enter = () => advance(50);

describe("SidebarRequestOverlay", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    jest.useRealTimers();
  });

  it("slides the request sheet up over home", () => {
    const { onShowsHomeChange } = renderLayers();

    expect(sheetState("request-sheet")).toContain("closed");
    enter();
    expect(sheetState("request-sheet")).toContain("open");
    expect(onShowsHomeChange).toHaveBeenLastCalledWith(true);
  });

  it("slides up a sheet that mounts once the request has loaded", () => {
    const Request = ({ isLoaded }: { isLoaded: boolean }) =>
      isLoaded ? <RequestSheet /> : <Loading />;
    const view = render(
      <SidebarRequestOverlay onShowsHomeChange={jest.fn()}>
        <Request isLoaded={false} />
      </SidebarRequestOverlay>,
    );
    advance(250);

    view.rerender(
      <SidebarRequestOverlay onShowsHomeChange={jest.fn()}>
        <Request isLoaded />
      </SidebarRequestOverlay>,
    );

    expect(sheetState("request-sheet")).toContain("closed");
    enter();
    expect(sheetState("request-sheet")).toContain("open");
  });

  it("slides the request sheet down before leaving", () => {
    renderLayers();
    enter();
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
    const { onShowsHomeChange } = renderLayers({
      request: <div data-testid="full-page">Loading</div>,
    });
    enter();
    const onLeft = jest.fn();

    act(() => {
      leaveSidebarRequest(onLeft);
    });

    expect(onLeft).toHaveBeenCalledTimes(1);
    expect(onShowsHomeChange).not.toHaveBeenCalledWith(true);
    expect(screen.getByTestId("SidebarRequestOverlay")).not.toHaveClass(
      "SidebarRequestOverlay--sheet",
    );
  });

  it("keeps home showing while the request loads, with no spinner of its own", () => {
    const { onShowsHomeChange } = renderLayers({ request: <Loading /> });

    expect(onShowsHomeChange).toHaveBeenLastCalledWith(true);
    // However long it takes: a spinner after home has shown would be a
    // second loading state.
    advance(5000);
    expect(screen.queryByTestId("Loading")).toBeNull();
    expect(onShowsHomeChange).toHaveBeenLastCalledWith(true);
  });

  it("shows the only spinner while home isn't rendered", () => {
    const onShowsHomeChange = jest.fn();
    render(
      <SidebarRequestOverlay
        onShowsHomeChange={onShowsHomeChange}
        homeState="none"
      >
        <Loading />
      </SidebarRequestOverlay>,
    );

    expect(screen.getByTestId("Loading")).toBeInTheDocument();
    expect(onShowsHomeChange).not.toHaveBeenCalledWith(true);
  });

  it("holds the sheet down while home loads, then slides it up", () => {
    const Layer = ({ homeState }: { homeState: SidebarHomeState }) => (
      <SidebarRequestOverlay
        onShowsHomeChange={jest.fn()}
        homeState={homeState}
      >
        <RequestSheet />
      </SidebarRequestOverlay>
    );
    const view = render(<Layer homeState="loading" />);
    enter();
    advance(SLIDEUP_MODAL_TRANSITION_MS);
    expect(sheetState("request-sheet")).toContain("closed");

    view.rerender(<Layer homeState="ready" />);
    expect(sheetState("request-sheet")).toContain("open");
  });

  it("doesn't hide home between the loading screen and the sheet", () => {
    const Request = ({ isLoaded }: { isLoaded: boolean }) =>
      isLoaded ? <RequestSheet /> : <Loading />;
    const onShowsHomeChange = jest.fn();
    const view = render(
      <SidebarRequestOverlay onShowsHomeChange={onShowsHomeChange}>
        <Request isLoaded={false} />
      </SidebarRequestOverlay>,
    );
    view.rerender(
      <SidebarRequestOverlay onShowsHomeChange={onShowsHomeChange}>
        <Request isLoaded />
      </SidebarRequestOverlay>,
    );

    // The first call is from mount, before the loading screen registers;
    // both land before paint.
    const calls = onShowsHomeChange.mock.calls.map(([shows]) => shows);
    expect(calls.slice(calls.indexOf(true))).toEqual([true]);
  });

  it("still finishes leaving if the request goes away during the slide-down", () => {
    const { view, Layers } = renderLayers();
    enter();
    const onLeft = jest.fn();

    act(() => {
      leaveSidebarRequest(onLeft);
    });
    view.rerender(<Layers hasRequest={false} />);
    advance(SLIDEUP_MODAL_TRANSITION_MS);

    expect(onLeft).toHaveBeenCalledTimes(1);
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
