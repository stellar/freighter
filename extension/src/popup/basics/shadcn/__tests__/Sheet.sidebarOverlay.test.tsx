import React from "react";
import { cleanup, render, screen } from "@testing-library/react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "popup/basics/shadcn/Sheet";
import {
  getCoveredSheetsExitMs,
  SheetVisibilityContext,
} from "popup/helpers/sidebarOverlay";

// A request in the sidebar hides open sheets on the screen under it without
// telling that screen, so they come back when the request is done.

const BaseSheet = ({
  isCovered,
  onOpenChange,
}: {
  isCovered: boolean;
  onOpenChange: (open: boolean) => void;
}) => (
  <SheetVisibilityContext.Provider
    value={{ isHidden: isCovered, isCoveringBase: true }}
  >
    <Sheet open onOpenChange={onOpenChange}>
      <SheetContent aria-describedby={undefined}>
        <SheetTitle>Asset</SheetTitle>
        <SheetDescription>Details</SheetDescription>
        <div data-testid="sheet-body">Asset details</div>
      </SheetContent>
    </Sheet>
  </SheetVisibilityContext.Provider>
);

describe("Sheet under a sidebar request", () => {
  afterEach(cleanup);

  it("hides while covered and comes back afterwards, without telling its screen", () => {
    const onOpenChange = jest.fn();
    const view = render(
      <BaseSheet isCovered={false} onOpenChange={onOpenChange} />,
    );
    expect(screen.getByTestId("sheet-body")).toBeInTheDocument();

    view.rerender(<BaseSheet isCovered onOpenChange={onOpenChange} />);
    expect(screen.queryByTestId("sheet-body")).toBeNull();
    // The request sheet waits for it to slide down.
    expect(getCoveredSheetsExitMs()).toBe(300);

    view.rerender(<BaseSheet isCovered={false} onOpenChange={onOpenChange} />);
    expect(screen.getByTestId("sheet-body")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(getCoveredSheetsExitMs()).toBe(0);
  });
});
