import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { PoolCard } from "popup/components/earn/EarnAmount/PoolCard";

// The global mock returns keys as is, which would hide the pool's name and
// the rate this checks.
vi.mock("react-i18next", async () => ({
  ...(await vi.importActual<typeof import("react-i18next")>("react-i18next")),
  useTranslation: () => ({
    t: (key: string, values: Record<string, unknown> = {}) =>
      Object.entries(values).reduce(
        (text, [name, value]) => text.split(`{{${name}}}`).join(String(value)),
        key,
      ),
    i18n: { changeLanguage: () => Promise.resolve() },
  }),
}));

const identityLines = () =>
  Array.from(
    screen.getByTestId("earn-pool-card").querySelector(".PoolCard__identity")!
      .children,
  ).map((line) => line.textContent);

describe("PoolCard", () => {
  it("is the deposit's tappable pool, under its rate, by Blend", () => {
    const onOpenDetails = vi.fn();
    const { container } = render(
      <PoolCard
        poolName="Fixed v2"
        apy={0.1694}
        onOpenDetails={onOpenDetails}
      />,
    );

    expect(screen.getByTestId("earn-pool-apy")).toHaveTextContent(
      "Current APY: 16.94%",
    );
    const card = screen.getByTestId("earn-pool-card");
    expect(card.tagName).toBe("BUTTON");
    expect(identityLines()).toEqual(["Fixed v2 Pool", "by Blend"]);
    expect(container.querySelector(".PoolCard__chevron")).not.toBeNull();

    fireEvent.click(card);

    expect(onOpenDetails).toHaveBeenCalledTimes(1);
  });

  it("keeps the ribbon for an unknown rate", () => {
    render(<PoolCard poolName="Fixed v2" apy={null} onOpenDetails={vi.fn()} />);

    expect(screen.getByTestId("earn-pool-apy")).toHaveTextContent(
      "Current APY: --",
    );
  });

  it("shows no ribbon without a rate", () => {
    render(<PoolCard poolName="Fixed v2" onOpenDetails={vi.fn()} />);

    expect(screen.queryByTestId("earn-pool-apy")).not.toBeInTheDocument();
  });

  it("is a plain row, with no chevron, when nothing opens from it", () => {
    const { container } = render(<PoolCard poolName="Fixed v2" />);

    const card = screen.getByTestId("earn-pool-card");
    expect(card.tagName).toBe("DIV");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(container.querySelector(".PoolCard__chevron")).toBeNull();
  });

  it("puts its label above the name, in place of by Blend", () => {
    render(<PoolCard poolName="Fixed v2" label="From" />);

    expect(identityLines()).toEqual(["From", "Fixed v2 Pool"]);
    expect(screen.queryByText("by Blend")).not.toBeInTheDocument();
  });

  it("names a pool with no name as Blend's", () => {
    render(<PoolCard poolName={null} label="From" />);

    expect(identityLines()).toEqual(["From", "Blend pool"]);
  });
});
