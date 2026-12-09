import React from "react";
import { cleanup, render } from "@testing-library/react";

import { Sheet } from "popup/basics/shadcn/Sheet";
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
