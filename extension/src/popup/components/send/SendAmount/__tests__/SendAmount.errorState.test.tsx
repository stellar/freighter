import React from "react";
import { render, screen } from "@testing-library/react";

import { RequestState } from "constants/request";
import { Wrapper } from "popup/__testHelpers__";
import { SendAmount } from "popup/components/send/SendAmount";
import * as UseGetSendAmountData from "popup/components/send/SendAmount/hooks/useSendAmountData";

describe("SendAmount RequestState.ERROR", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the fetch-fail notification without throwing on RequestState.ERROR", () => {
    vi.spyOn(UseGetSendAmountData, "useGetSendAmountData").mockReturnValue({
      state: {
        state: RequestState.ERROR,
        data: null,
        error: new Error("boom"),
      },
      fetchData: vi.fn().mockResolvedValue(undefined),
    } as any);

    render(
      <Wrapper state={{}} routes={["/"]}>
        <SendAmount
          goBack={vi.fn()}
          goToNext={vi.fn()}
          goToChooseDest={vi.fn()}
          goToChooseAsset={vi.fn()}
          simulationState={
            {
              state: RequestState.IDLE,
              data: null,
              error: null,
            } as any
          }
          fetchSimulationData={vi.fn().mockResolvedValue(undefined)}
          networkCongestion={"LOW" as any}
          recommendedFee="0.00001"
        />
      </Wrapper>,
    );

    expect(screen.getByTestId("send-amount-fetch-fail")).toBeInTheDocument();
  });
});
