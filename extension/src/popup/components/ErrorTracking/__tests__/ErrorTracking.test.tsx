import React from "react";
import { act, render } from "@testing-library/react";
import * as Sentry from "@sentry/browser";

import { Wrapper, getTestStore } from "popup/__testHelpers__";
import { ROUTES } from "popup/constants/routes";
import { setDataCollectionGrants } from "popup/ducks/settings";
import { ErrorTracking } from "popup/components/ErrorTracking";

jest.mock("constants/env", () => ({
  ...jest.requireActual("constants/env"),
  SENTRY_KEY: "test-sentry-key",
}));
jest.mock("@sentry/browser", () => ({
  init: jest.fn(),
  setUser: jest.fn(),
  browserTracingIntegration: jest.fn(),
  close: jest.fn(),
}));

describe("ErrorTracking", () => {
  it("stops sending once Firefox's diagnostics grant is revoked", () => {
    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          settings: {
            dataCollectionGrants: {
              status: "supported",
              technical: true,
              personal: false,
            },
          },
        }}
      >
        <ErrorTracking />
      </Wrapper>,
    );
    const { beforeSend, beforeSendTransaction } = (Sentry.init as jest.Mock)
      .mock.calls[0][0];
    expect(beforeSend({ message: "before" })).not.toBeNull();

    act(() => {
      getTestStore()!.dispatch(
        setDataCollectionGrants({
          status: "supported",
          technical: false,
          personal: false,
        }),
      );
    });

    expect(beforeSend({ message: "after" })).toBeNull();
    // Tracing is on; transactions skip beforeSend.
    expect(beforeSendTransaction).toBeDefined();
    expect(beforeSendTransaction({ transaction: "after" })).toBeNull();
  });
});
