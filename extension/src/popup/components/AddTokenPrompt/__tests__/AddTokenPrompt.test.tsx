import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { Wrapper } from "popup/__testHelpers__";
import { AddTokenPrompt } from "popup/components/AddTokenPrompt";
import { openTab } from "popup/helpers/navigate";

vi.mock("popup/helpers/navigate", async () => ({
  ...(await vi.importActual<typeof import("popup/helpers/navigate")>(
    "popup/helpers/navigate",
  )),
  openTab: vi.fn(),
}));

// The global mock returns keys as they are. This one fills in {{code}}, so
// the prompt's own copy is checked with the token it was given.
vi.mock("react-i18next", () => {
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
  const onAdd = vi.fn();
  const onClose = vi.fn();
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
    expect(prompt).toHaveTextContent(BODY);
    expect(prompt).not.toHaveTextContent("What is a trustline?");
    expect(screen.getByTestId("add-token-prompt-add")).toHaveTextContent(
      "Add USDC",
    );
    // The screen's own md action, as a position's Deposit is.
    expect(screen.getByTestId("add-token-prompt-add")).toHaveClass(
      "Button--md",
    );
    expect(screen.getByRole("dialog")).toHaveAccessibleName(TITLE);
  });

  it("opens the help center's article on adding a token from Learn more", () => {
    const { onAdd, onClose } = renderPrompt();

    const link = screen.getByTestId("add-token-prompt-learn-more");
    expect(link).toHaveTextContent("Learn more");
    // The external-link icon follows the text.
    expect(link.querySelector("svg")).toBeInTheDocument();

    fireEvent.click(link);

    expect(openTab).toHaveBeenCalledTimes(1);
    expect(openTab).toHaveBeenCalledWith(
      "https://help.varialwallet.com/article/p3fdg4vwkd-add-a-token",
    );
    // The prompt stays as it was.
    expect(screen.getByTestId("add-token-prompt")).toBeInTheDocument();
    expect(onAdd).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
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
});
