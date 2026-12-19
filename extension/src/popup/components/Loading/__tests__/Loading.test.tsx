import React from "react";
import { render, screen } from "@testing-library/react";

import { Loading } from "popup/components/Loading";

describe("Loading", () => {
  it("shows its spinner at once by default", () => {
    render(<Loading />);

    const spinner = screen.getByTestId("Loading");
    expect(spinner).toHaveClass("Loading");
    expect(spinner).not.toHaveClass("Loading--delayed");
  });

  it("marks a delayed spinner, which stays rendered while hidden", () => {
    render(<Loading isDelayed />);

    expect(screen.getByTestId("Loading")).toHaveClass("Loading--delayed");
  });
});
