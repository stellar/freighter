import React from "react";
import { render, screen } from "@testing-library/react";

import { AlertCard, AlertCardVariant } from "popup/components/AlertCard";

describe("AlertCard", () => {
  it("is neutral by default, with the body alone", () => {
    render(<AlertCard data-testid="card">Body copy</AlertCard>);

    const card = screen.getByTestId("card");
    expect(card).toHaveClass("AlertCard--neutral");
    expect(card).toHaveTextContent("Body copy");
    expect(card.querySelector(".AlertCard__title")).toBeNull();
    expect(card.querySelector(".AlertCard__icon")).toBeNull();
  });

  it("puts the icon and title on the top row and the body under them", () => {
    render(
      <AlertCard
        variant={AlertCardVariant.Warning}
        icon={<svg data-testid="icon" />}
        title="Title copy"
        data-testid="card"
      >
        Body copy
      </AlertCard>,
    );

    const card = screen.getByTestId("card");
    expect(card).toHaveClass("AlertCard--warning");
    const title = card.querySelector(".AlertCard__title");
    expect(title).toHaveTextContent("Title copy");
    expect(title).toContainElement(screen.getByTestId("icon"));
    expect(card.querySelector(".AlertCard__body")).toHaveTextContent(
      "Body copy",
    );
  });

  it("leads the body with the icon when there is no title", () => {
    render(
      <AlertCard icon={<svg data-testid="icon" />} data-testid="card">
        Body copy
      </AlertCard>,
    );

    const body = screen.getByTestId("card").querySelector(".AlertCard__body");
    expect(body).toContainElement(screen.getByTestId("icon"));
    expect(body).toHaveTextContent("Body copy");
  });
});
