import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  FIXTURE_IMAGE_HOSTS,
  validPayload,
} from "@shared/helpers/promoBanner/fixtures";
import { BannerAction } from "@shared/helpers/promoBanner/types";
import { validateBannerPayload } from "@shared/helpers/promoBanner/validate";
import { useBannerRequirementGate } from "popup/components/promoBanner/BannerRequirementSheet";
import {
  canResolveRequirement,
  isRequirementMet,
} from "popup/helpers/promoBanner/requirements";
import { Wrapper } from "popup/__testHelpers__";

// The gate is run here with a kind that is not a trustline: rules the test
// sets, and a step with one button for each thing a step can report. It
// shows that the gate itself knows nothing about any one kind.
jest.mock("popup/helpers/promoBanner/requirements", () => ({
  isRequirementMet: jest.fn(),
  canResolveRequirement: jest.fn(),
}));

jest.mock("popup/components/promoBanner/requirementViews", () => ({
  getRequirementViews: () => ({
    PromptNote: () => <span>note-from-the-kind</span>,
    ResolveStep: ({
      onResolved,
      onCancel,
      onLockChange,
    }: {
      onResolved: () => void;
      onCancel: () => void;
      onLockChange: (isLocked: boolean) => void;
    }) => (
      <div data-testid="fake-step">
        <button type="button" onClick={onResolved}>
          step-resolved
        </button>
        <button type="button" onClick={onCancel}>
          step-cancelled
        </button>
        <button type="button" onClick={() => onLockChange(true)}>
          step-locked
        </button>
      </div>
    ),
  }),
}));

const mockIsMet = isRequirementMet as jest.Mock;
const mockCanResolve = canResolveRequirement as jest.Mock;

const action: BannerAction = {
  type: "screen",
  screen: "receive",
  requires: {
    type: "trustline",
    asset: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    prompt: {
      title: "Before you go on",
      body: "One thing first.",
      button: "Do it",
    },
  },
};

const validated = validateBannerPayload("ethena", validPayload, {
  allowedImageHosts: FIXTURE_IMAGE_HOSTS,
});
if (validated.status !== "valid") {
  throw new Error("the sample is not valid");
}
const { banner } = validated;

const run = jest.fn();

const Harness = () => {
  const { runWhenMet, sheet, isSheetOpen } = useBannerRequirementGate();
  return (
    <>
      <button type="button" onClick={() => runWhenMet(action, banner, run)}>
        go
      </button>
      <span data-testid="sheet-open">{String(isSheetOpen)}</span>
      {sheet}
    </>
  );
};

const renderGate = () =>
  render(
    <Wrapper state={{}} routes={["/"]}>
      <Harness />
    </Wrapper>,
  );

const openStep = async () => {
  await userEvent.click(screen.getByText("go"));
  await userEvent.click(screen.getByTestId("promo-banner-requirement-confirm"));
};

describe("useBannerRequirementGate, with any kind of requirement", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsMet.mockReturnValue(false);
    mockCanResolve.mockReturnValue(true);
  });

  it("runs the action at once when the kind says it is met", async () => {
    mockIsMet.mockReturnValue(true);
    renderGate();

    await userEvent.click(screen.getByText("go"));

    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("sheet-open")).toHaveTextContent("false");
  });

  it("holds nothing back when the kind cannot tell", async () => {
    mockIsMet.mockReturnValue(undefined);
    renderGate();

    await userEvent.click(screen.getByText("go"));

    expect(run).toHaveBeenCalledTimes(1);
  });

  it("drops the press when the kind's step cannot work for the account", async () => {
    mockCanResolve.mockReturnValue(false);
    renderGate();

    await userEvent.click(screen.getByText("go"));

    expect(run).not.toHaveBeenCalled();
    expect(screen.getByTestId("sheet-open")).toHaveTextContent("false");
  });

  it("shows the payload's prompt with the kind's note, then the kind's step", async () => {
    renderGate();
    await userEvent.click(screen.getByText("go"));

    const prompt = screen.getByTestId("promo-banner-requirement-prompt");
    expect(prompt).toHaveTextContent("Before you go on");
    expect(prompt).toHaveTextContent("One thing first. note-from-the-kind");
    expect(run).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByTestId("promo-banner-requirement-confirm"),
    );
    expect(screen.getByTestId("fake-step")).toBeInTheDocument();
    expect(run).not.toHaveBeenCalled();
  });

  it("runs the action once the step reports it resolved", async () => {
    renderGate();
    await openStep();

    await userEvent.click(screen.getByText("step-resolved"));

    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("sheet-open")).toHaveTextContent("false");
  });

  it("runs nothing when the step is cancelled", async () => {
    renderGate();
    await openStep();

    await userEvent.click(screen.getByText("step-cancelled"));

    expect(run).not.toHaveBeenCalled();
    expect(screen.getByTestId("sheet-open")).toHaveTextContent("false");
  });

  it("stays open for Esc while the step holds its lock", async () => {
    renderGate();
    await openStep();

    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.getByTestId("sheet-open")).toHaveTextContent("false"),
    );

    await openStep();
    await userEvent.click(screen.getByText("step-locked"));
    await userEvent.keyboard("{Escape}");

    expect(screen.getByTestId("sheet-open")).toHaveTextContent("true");
    expect(screen.getByTestId("fake-step")).toBeInTheDocument();
  });
});
