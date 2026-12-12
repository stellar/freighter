import React, { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { Wrapper } from "popup/__testHelpers__";
import { AddTokenPrompt } from "popup/components/AddTokenPrompt";

// The global mock returns keys as they are. This one fills in {{code}}, so
// the prompt's own copy is checked with the token it was given.
jest.mock("react-i18next", () => {
  const fill = (key: string, values?: { code?: string }) =>
    values?.code ? key.split("{{code}}").join(values.code) : key;
  return {
    useTranslation: () => ({
      t: fill,
      i18n: { changeLanguage: () => Promise.resolve(), t: fill },
    }),
    Trans: ({
      i18nKey,
      values,
    }: {
      i18nKey: string;
      values?: { code?: string };
    }) => fill(i18nKey, values),
    initReactI18next: { type: "3rdParty", init: () => {} },
  };
});

const TITLE = "Add USDC to withdraw it";
const BODY =
  "You need to add USDC to your wallet before you can withdraw it. This requires a 0.5 XLM reserve.";

const renderPrompt = (
  props: Partial<React.ComponentProps<typeof AddTokenPrompt>> = {},
) => {
  const onAdd = jest.fn();
  const onClose = jest.fn();
  render(
    <Wrapper state={{}} routes={["/"]}>
      <AddTokenPrompt
        isOpen
        code="USDC"
        title={TITLE}
        body={BODY}
        onAdd={onAdd}
        onClose={onClose}
        {...props}
      />
    </Wrapper>,
  );
  return { onAdd, onClose };
};

describe("AddTokenPrompt", () => {
  it("says why the token must be added, in the caller's words, and offers to add it", () => {
    renderPrompt();

    const prompt = screen.getByTestId("add-token-prompt");
    expect(prompt).toHaveTextContent(TITLE);
    expect(prompt).toHaveTextContent(`${BODY} What is a trustline?`);
    expect(screen.getByTestId("add-token-prompt-add")).toHaveTextContent(
      "Add USDC",
    );
    // The screen's own md action, as a position's Deposit is.
    expect(screen.getByTestId("add-token-prompt-add")).toHaveClass(
      "Button--md",
    );
    expect(screen.getByRole("dialog")).toHaveAccessibleName(TITLE);
  });

  it("explains a trustline in place, and goes back to the prompt", () => {
    renderPrompt();

    fireEvent.click(screen.getByTestId("add-token-prompt-trustline-link"));

    const sheet = screen.getByTestId("trustline-info-sheet");
    expect(sheet).toHaveTextContent("This will add a trustline to USDC");
    expect(screen.queryByTestId("add-token-prompt")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("trustline-info-sheet-close"));
    expect(screen.getByTestId("add-token-prompt")).toBeInTheDocument();
    expect(
      screen.queryByTestId("trustline-info-sheet"),
    ).not.toBeInTheDocument();

    // Got it goes back too.
    fireEvent.click(screen.getByTestId("add-token-prompt-trustline-link"));
    fireEvent.click(
      within(screen.getByTestId("trustline-info-sheet")).getByText("Got it"),
    );
    expect(screen.getByTestId("add-token-prompt")).toBeInTheDocument();
  });

  it("hands Add to the caller, and leaves closing to it", () => {
    const { onAdd, onClose } = renderPrompt();

    fireEvent.click(screen.getByTestId("add-token-prompt-add"));

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes from its X", () => {
    const { onAdd, onClose } = renderPrompt();

    fireEvent.click(screen.getByTestId("add-token-prompt-close"));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("opens on the prompt again after it was closed on the explanation", () => {
    const Host = () => {
      const [isOpen, setIsOpen] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setIsOpen(true)}>
            reopen
          </button>
          <AddTokenPrompt
            isOpen={isOpen}
            code="USDC"
            title={TITLE}
            body={BODY}
            onAdd={() => {}}
            onClose={() => setIsOpen(false)}
          />
        </>
      );
    };
    render(
      <Wrapper state={{}} routes={["/"]}>
        <Host />
      </Wrapper>,
    );
    fireEvent.click(screen.getByTestId("add-token-prompt-trustline-link"));
    // Escape closes the open sheet, as its backdrop does.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog", { hidden: true })).toHaveClass("closed");

    fireEvent.click(screen.getByText("reopen"));

    expect(screen.getByTestId("add-token-prompt")).toBeInTheDocument();
    expect(
      screen.queryByTestId("trustline-info-sheet"),
    ).not.toBeInTheDocument();
  });
});
