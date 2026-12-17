import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { Wrapper } from "popup/__testHelpers__";
import { ROUTES } from "popup/constants/routes";
import { InlineAddButton } from "popup/components/account/InlineAddButton";

describe("InlineAddButton", () => {
  it("links to its route under its label", () => {
    render(
      <Wrapper routes={["/"]} state={{}}>
        <InlineAddButton
          label="Add token"
          route={ROUTES.searchAsset}
          data-testid="add-token-btn"
        />
      </Wrapper>,
    );

    const link = screen.getByTestId("add-token-btn");
    expect(link).toHaveTextContent("Add token");
    expect(link).toHaveAttribute("href", ROUTES.searchAsset);
  });

  it("disabled: not a link, not focusable", () => {
    const onClick = jest.fn();
    render(
      <Wrapper routes={["/"]} state={{}}>
        <InlineAddButton
          isDisabled
          label="Add token"
          route={ROUTES.searchAsset}
          onClick={onClick}
          data-testid="add-token-btn"
        />
      </Wrapper>,
    );

    const button = screen.getByRole("link", { name: "Add token" });
    expect(button.tagName).toBe("SPAN");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toHaveAttribute("href");
    expect(button).not.toHaveAttribute("tabindex");
    expect(button).toHaveClass("InlineAddButton--disabled");

    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
