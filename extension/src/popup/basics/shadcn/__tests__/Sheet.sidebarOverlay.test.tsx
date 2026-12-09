import React from "react";
import { cleanup, render, screen } from "@testing-library/react";

import { Sheet } from "popup/basics/shadcn/Sheet";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "popup/basics/shadcn/Popover";
import {
  getOpenBaseRadixSheetCount,
  SheetVisibilityContext,
} from "popup/helpers/sidebarOverlay";

// In the sidebar, a request that arrives while a Radix sheet is open on the
// screen under it replaces that screen with home (SidebarRoutes), so the
// sheet reports while it's open.

const BaseSheet = ({ open }: { open: boolean }) => (
  <SheetVisibilityContext.Provider
    value={{ isHidden: false, isCoveringBase: true }}
  >
    <Sheet open={open} onOpenChange={() => undefined} />
  </SheetVisibilityContext.Provider>
);

describe("Sheet in the sidebar's base screen", () => {
  afterEach(cleanup);

  it("counts itself as open only while open", () => {
    const view = render(<BaseSheet open />);
    expect(getOpenBaseRadixSheetCount()).toBe(1);

    view.rerender(<BaseSheet open={false} />);
    expect(getOpenBaseRadixSheetCount()).toBe(0);

    view.rerender(<BaseSheet open />);
    view.unmount();
    expect(getOpenBaseRadixSheetCount()).toBe(0);
  });

  it("doesn't count outside the sidebar's base screen", () => {
    render(<Sheet open onOpenChange={() => undefined} />);

    expect(getOpenBaseRadixSheetCount()).toBe(0);
  });
});

describe("Popover under a sidebar request", () => {
  afterEach(cleanup);

  const BasePopover = ({ isCovered }: { isCovered: boolean }) => (
    <SheetVisibilityContext.Provider
      value={{ isHidden: isCovered, isCoveringBase: true }}
    >
      <Popover defaultOpen>
        <PopoverTrigger>Options</PopoverTrigger>
        <PopoverContent>
          <div data-testid="popover-body">Copy address</div>
        </PopoverContent>
      </Popover>
    </SheetVisibilityContext.Provider>
  );

  it("closes while covered, since it portals outside its screen, and comes back after", () => {
    const view = render(<BasePopover isCovered={false} />);
    expect(screen.getByTestId("popover-body")).toBeInTheDocument();

    view.rerender(<BasePopover isCovered />);
    expect(screen.queryByTestId("popover-body")).toBeNull();

    view.rerender(<BasePopover isCovered={false} />);
    expect(screen.getByTestId("popover-body")).toBeInTheDocument();
  });
});
