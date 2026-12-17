import React from "react";
import { act, render, screen } from "@testing-library/react";

import { MultiPaneSlider } from "../index";

const panes = [
  <div key="first" data-testid="pane-first" />,
  <div key="second" data-testid="pane-second" />,
];

describe("MultiPaneSlider", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  // A tab tapped and tapped back within the slide: the pane still shown is
  // the one asked for again, so it shows once and the slide stops.
  it("shows the first pane once when the tab returns to it mid-slide", () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(
      <MultiPaneSlider panes={panes} activeIndex={0} />,
    );

    rerender(<MultiPaneSlider panes={panes} activeIndex={1} />);
    expect(screen.getByTestId("pane-second")).toBeInTheDocument();
    rerender(<MultiPaneSlider panes={panes} activeIndex={0} />);

    expect(screen.getAllByTestId("pane-first")).toHaveLength(1);
    expect(screen.queryByTestId("pane-second")).not.toBeInTheDocument();
    act(() => {
      jest.runAllTimers();
    });
    expect(screen.getAllByTestId("pane-first")).toHaveLength(1);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
