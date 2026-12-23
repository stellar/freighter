import type { Mock } from "vitest";
import React from "react";
import { act, render } from "@testing-library/react";
import * as Sentry from "@sentry/browser";

import { Wrapper, getTestStore } from "popup/__testHelpers__";
import { ROUTES } from "popup/constants/routes";
import { setDataCollectionGrants } from "popup/ducks/settings";
import { ErrorTracking } from "popup/components/ErrorTracking";

vi.mock("constants/env", async () => ({
  ...(await vi.importActual<typeof import("constants/env")>("constants/env")),
  SENTRY_KEY: "test-sentry-key",
}));
vi.mock("@sentry/browser", () => ({
  init: vi.fn(),
  setUser: vi.fn(),
  browserTracingIntegration: vi.fn(),
  close: vi.fn(),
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
    const { beforeSend, beforeSendTransaction } = (Sentry.init as Mock).mock
      .calls[0][0];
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

describe("ErrorTracking page URLs", () => {
  // A signing window's URL carries the request (dApp, transaction) as a
  // base64 query after the hash route.
  const PAYLOAD = "eyJ1cmwiOiJodHRwczovL2RhcHAuZXhhbXBsZSJ9";
  const G_ADDRESS = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
  const event = () => ({
    request: {
      url: `moz-extension://abc/index.html#/sign-transaction?${PAYLOAD}`,
      headers: {
        Referer: `moz-extension://abc/index.html#/grant-access?${PAYLOAD}`,
      },
    },
    contexts: {
      trace: {
        data: {
          "url.full": `moz-extension://abc/index.html#/sign-transaction?${PAYLOAD}`,
        },
      },
    },
    breadcrumbs: [
      {
        category: "navigation",
        data: {
          from: `/index.html#/grant-access?${PAYLOAD}`,
          to: "/index.html#/account",
        },
      },
    ],
  });

  const hooksFor = (status: "supported" | "unsupported") => {
    (Sentry.init as Mock).mockClear();
    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          settings: {
            isDataSharingAllowed: true,
            dataCollectionGrants: { status, technical: true, personal: true },
          },
        }}
      >
        <ErrorTracking />
      </Wrapper>,
    );
    return (Sentry.init as Mock).mock.calls[0][0];
  };

  it("drops the request payload from every page URL on Firefox, keeping the route", () => {
    const { beforeSend, beforeSendTransaction } = hooksFor("supported");
    for (const sent of [beforeSend(event()), beforeSendTransaction(event())]) {
      expect(JSON.stringify(sent)).not.toContain(PAYLOAD);
      expect(sent.request.url).toBe(
        "moz-extension://abc/index.html#/sign-transaction",
      );
    }
  });

  it("keeps Sentry's internal metadata as is, even when it can't be serialized", () => {
    const { beforeSend } = hooksFor("supported");
    const scope: Record<string, unknown> = {};
    scope.self = scope;
    const sent = beforeSend({
      ...event(),
      sdkProcessingMetadata: { capturedSpanScope: scope },
    });
    expect(sent.sdkProcessingMetadata.capturedSpanScope).toBe(scope);
    expect(JSON.stringify(sent.request)).not.toContain(PAYLOAD);
  });

  it("scrubs a quoted page URL in a message without throwing", () => {
    const { beforeSend } = hooksFor("supported");
    const sent = beforeSend({
      message: `Failed: "moz-extension://abc/index.html#/sign-transaction?${PAYLOAD}" bad`,
    });
    expect(sent.message).toBe(
      'Failed: "moz-extension://abc/index.html#/sign-transaction" bad',
    );
  });

  it("redacts wallet addresses on Firefox", () => {
    const { beforeSend } = hooksFor("supported");
    const sent = beforeSend({
      breadcrumbs: [
        {
          category: "fetch",
          data: {
            url: `https://indexer.example/account-history/${G_ADDRESS}?network=PUBLIC`,
          },
        },
      ],
    });
    expect(JSON.stringify(sent)).not.toContain(G_ADDRESS);
  });

  it("drops request URL queries on Firefox without the browsing-activity grant", () => {
    const DAPP = "https%3A%2F%2Fdapp.example";
    const scanEvent = () => ({
      request: { url: `https://indexer.example/scan-dapp?url=${DAPP}` },
      breadcrumbs: [
        {
          category: "fetch",
          data: { url: `https://indexer.example/scan-dapp?url=${DAPP}` },
        },
      ],
      spans: [
        { data: { "http.query": `?url=${DAPP}`, "http.fragment": "" } },
        { data: { "url.query": `?url=${DAPP}`, "url.fragment": "" } },
      ],
    });
    const hooksWithPersonal = (personal: boolean) => {
      (Sentry.init as Mock).mockClear();
      render(
        <Wrapper
          routes={[ROUTES.account]}
          state={{
            settings: {
              isDataSharingAllowed: true,
              dataCollectionGrants: {
                status: "supported",
                technical: true,
                personal,
              },
            },
          }}
        >
          <ErrorTracking />
        </Wrapper>,
      );
      return (Sentry.init as Mock).mock.calls[0][0];
    };

    const withoutGrant = hooksWithPersonal(false);
    for (const sent of [
      withoutGrant.beforeSend(scanEvent()),
      withoutGrant.beforeSendTransaction(scanEvent()),
    ]) {
      expect(JSON.stringify(sent)).not.toContain(DAPP);
      expect(sent.breadcrumbs[0].data.url).toBe(
        "https://indexer.example/scan-dapp",
      );
    }

    const withGrant = hooksWithPersonal(true);
    expect(withGrant.beforeSend(scanEvent()).breadcrumbs[0].data.url).toBe(
      `https://indexer.example/scan-dapp?url=${DAPP}`,
    );
  });

  it("drops amount fields on Firefox without the personal grants", () => {
    // The shape useSimulateTxData attaches when a simulation fails.
    const simulationError = () => ({
      extra: {
        amount: "20",
        destinationAmount: 19.5,
        allowedSlippage: "1",
        nested: { amountUsd: 20 },
      },
    });
    const hooksWithPersonal = (personal: boolean) => {
      (Sentry.init as Mock).mockClear();
      render(
        <Wrapper
          routes={[ROUTES.account]}
          state={{
            settings: {
              isDataSharingAllowed: true,
              dataCollectionGrants: {
                status: "supported",
                technical: true,
                personal,
              },
            },
          }}
        >
          <ErrorTracking />
        </Wrapper>,
      );
      return (Sentry.init as Mock).mock.calls[0][0];
    };

    const withoutGrant = hooksWithPersonal(false).beforeSend(simulationError());
    expect(withoutGrant.extra).toEqual({ allowedSlippage: "1", nested: {} });

    const withGrant = hooksWithPersonal(true).beforeSend(simulationError());
    expect(withGrant.extra).toEqual(simulationError().extra);
  });

  it("redacts muxed and contract addresses on Firefox", () => {
    const M_ADDRESS = `M${"A".repeat(68)}`;
    const C_ADDRESS = `C${"A".repeat(55)}`;
    const { beforeSend } = hooksFor("supported");
    const sent = beforeSend({ message: `from ${M_ADDRESS} via ${C_ADDRESS}` });
    expect(sent.message).not.toContain(M_ADDRESS);
    expect(sent.message).not.toContain(C_ADDRESS);
  });

  it("leaves page URLs and wallet addresses alone elsewhere (Chrome)", () => {
    const { beforeSend } = hooksFor("unsupported");
    const withAddress = () => ({ ...event(), message: G_ADDRESS });
    expect(beforeSend(withAddress())).toEqual(withAddress());
  });
});
