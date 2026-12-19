import React from "react";
import { render, screen } from "@testing-library/react";

import { Wrapper } from "popup/__testHelpers__";
import { HomeOfflineNotice } from "popup/components/account/HomeOfflineNotice";

describe("HomeOfflineNotice", () => {
  it("says there is no connection and that figures may be stale", () => {
    render(
      <Wrapper routes={["/"]} state={{}}>
        <HomeOfflineNotice />
      </Wrapper>,
    );

    const notice = screen.getByTestId("home-offline-notice");
    expect(notice).toHaveTextContent(
      "No internet connection. Your balances and prices may be out of date or unavailable.",
    );
  });
});
