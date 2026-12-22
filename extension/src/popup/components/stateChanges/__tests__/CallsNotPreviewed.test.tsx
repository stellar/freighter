import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import en from "popup/locales/en/translation.json";
import pt from "popup/locales/pt/translation.json";

import {
  CallsNotPreviewedBanner,
  CallsNotPreviewedList,
} from "../CallsNotPreviewed";
import { StateChangeTone } from "../types";

describe("CallsNotPreviewedBanner", () => {
  it("uses the plural entry for every count", () => {
    render(<CallsNotPreviewedBanner count={1} onClick={jest.fn()} />);

    // The count is filled in by i18n, which these tests do not set up.
    expect(screen.getByTestId("calls-not-previewed-banner")).toHaveTextContent(
      "{{count}} calls not previewed",
    );
  });

  it.each([
    ["en", 1, "1 call not previewed"],
    ["en", 3, "3 calls not previewed"],
    ["pt", 1, "1 chamada não pré-visualizada"],
  ])("words the count in %s for %s call(s)", async (lng, count, text) => {
    const i18n = jest.requireActual("i18next").createInstance();
    await i18n.init({
      lng,
      keySeparator: false,
      nsSeparator: false,
      resources: { en: { translation: en }, pt: { translation: pt } },
    });

    expect(i18n.t("{{count}} calls not previewed", { count })).toBe(text);
  });

  it("opens the list when clicked", () => {
    const onClick = jest.fn();
    render(<CallsNotPreviewedBanner count={2} onClick={onClick} />);

    fireEvent.click(screen.getByTestId("calls-not-previewed-banner"));

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("CallsNotPreviewedList", () => {
  it("shows one box per call, with its rows", () => {
    render(
      <CallsNotPreviewedList
        calls={[
          {
            key: "a",
            title: "transfer",
            rows: [
              { label: "Token", text: "USDC" },
              {
                label: "Amount",
                text: "5,000.00 USDC",
                tone: StateChangeTone.NEGATIVE,
              },
            ],
          },
          { key: "b", title: "Contract creation", rows: [] },
        ]}
      />,
    );

    expect(screen.getAllByTestId("not-previewed-call")).toHaveLength(2);
    expect(screen.getByText("transfer")).toBeInTheDocument();
    expect(screen.getByText("5,000.00 USDC")).toHaveClass(
      "CallsNotPreviewed__Call__Text--negative",
    );
    expect(screen.getByText("Contract creation")).toBeInTheDocument();
  });
});
