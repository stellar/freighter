import React from "react";
import { render } from "@testing-library/react";

import { MultiPaneSlider } from "popup/components/SlidingPaneSwitcher";

const panes = [<p key="a">Pane A</p>, <p key="b">Pane B</p>];

describe("MultiPaneSlider", () => {
  // The Account view does this when a `?tab=` link names a tab that is then
  // gated off: it switches away and straight back before the slide finishes.
  it("settles on one pane when the active index returns before the slide ends", () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { container, rerender } = render(
        <MultiPaneSlider panes={panes} activeIndex={0} />,
      );
      rerender(<MultiPaneSlider panes={panes} activeIndex={1} />);
      rerender(<MultiPaneSlider panes={panes} activeIndex={0} />);

      const rendered = container.querySelectorAll(".multi-pane-slider__pane");
      expect(rendered).toHaveLength(1);
      expect(rendered[0]).toHaveTextContent("Pane A");
      expect(
        container.querySelector(".multi-pane-slider__container--transitioning"),
      ).toBeNull();
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
