// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import { JSDOM } from "jsdom";
import crypto from "crypto";
import React from "react";
import fetch from "isomorphic-unfetch";
import "jest-localstorage-mock";
import "jsdom-global";
import { TextEncoder, TextDecoder } from "util";

global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// stellar-sdk v16 hashes/signs via @noble/hashes v2, which strictly rejects
// anything that is not `instanceof Uint8Array`. `jsdom-global` swaps the global
// Uint8Array for jsdom's, so Node Buffers (which extend Node's Uint8Array) fail
// that check. Restore the Node Uint8Array (the constructor Buffer extends) so
// hashing accepts Buffers in tests.
global.Uint8Array = Object.getPrototypeOf(Buffer.prototype).constructor;

// make a JSDOM thing so we can fuck with mount
const jsdom = new JSDOM("<!doctype html><html><body></body></html>");
const { window } = jsdom;

global.fetch = fetch;
window.fetch = fetch;
global.DEV_SERVER = true;
global.DEV_SERVER_URL = "http://localhost:9000/";
global.DEV_EXTENSION = true;
global.PRODUCTION = false;
global.EXPERIMENTAL = false;
global.TextEncoder = TextEncoder;
// @ts-expect-error
global.TextDecoder = TextDecoder;
global.__PACKAGE_VERSION__ = "5.0.0";
global.AMPLITUDE_KEY = "test-amplitude-key";
global.SENTRY_KEY = "test-sentry-key";
global.APP_VERSION = "5.0.0";
global.BUILD_TYPE = "development";
global.AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY = "test-experiment-key";

Object.defineProperty(global.self, "crypto", {
  value: {
    getRandomValues: crypto.getRandomValues,
    subtle: crypto.webcrypto.subtle,
  },
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: jest.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  })),
});

Object.defineProperty(global, "matchMedia", {
  writable: true,
  value: jest.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  })),
});

process.env.INDEXER_URL = "http://localhost:3002/api/v1";
process.env.INDEXER_V2_URL = "http://localhost:3003/api/v1";

jest.mock("@amplitude/analytics-browser", () => ({
  init: jest.fn(),
  reset: jest.fn(),
  track: jest.fn(),
  setUserId: jest.fn(),
  getUserId: jest.fn(),
  setOptOut: jest.fn(),
  identify: jest.fn(),
  Identify: jest.fn().mockImplementation(() => ({ set: jest.fn() })),
}));

jest.mock("helpers/metrics", () => ({
  registerHandler: () => {},
  emitMetric: () => {},
  emitScreenViewed: () => {},
  initAmplitude: () => {},
  getUserId: () => "test-user-id",
  metricsMiddleware: jest.fn(
    () => () => (next: any) => (action: any) => next(action),
  ),
  storeAccountMetricsData: () => {},
  FUNDING_NETWORK: "PUBLIC",
  getFundingRecord: () => undefined,
  saveFundingRecord: () => {},
  reconcileAnalyticsUserId: jest.fn().mockResolvedValue(undefined),
  resetAnalyticsUserIdReconciliation: jest.fn(),
  identifyNewWalletForAnalytics: jest.fn().mockResolvedValue(undefined),
  clearWalletUserIdForAnalytics: jest.fn(),
  whenAnalyticsUserIdReady: (callback: () => void) => callback(),
  isWalletUserId: (id: string | null | undefined) =>
    !!id && /^[0-9a-f]{64}$/.test(id),
  rotateAnalyticsIdentityAfterReset: jest.fn(),
  getAnalyticsDebugInfo: () => ({
    hasInitialized: false,
    hasAmplitudeKey: false,
    userId: null,
    isSendingToAmplitude: false,
  }),
  getDebugInfoSnapshot: () => ({
    hasInitialized: false,
    hasAmplitudeKey: false,
    userId: null,
    isSendingToAmplitude: false,
  }),
  subscribeToDebugInfo: () => () => {},
  getRecentEvents: () => [],
  clearRecentEvents: () => {},
  subscribeToDebugEvents: () => () => {},
}));

jest.mock("popup/App", () => ({
  store: {
    getState: () => ({
      cache: {},
    }),
  },
}));

// Mock i18next before react-i18next
jest.mock("i18next", () => ({
  __esModule: true,
  default: {
    use: jest.fn().mockReturnThis(),
    init: jest.fn().mockResolvedValue(undefined),
    changeLanguage: jest.fn().mockResolvedValue(undefined),
    t: (str: string) => str,
    services: {
      languageDetector: {
        detect: jest.fn().mockReturnValue("en"),
      },
    },
  },
}));

jest.mock("i18next-resources-to-backend", () => {
  return jest.fn(() => ({
    type: "backend",
    init: jest.fn(),
  }));
});

jest.mock("i18next-browser-languagedetector", () => {
  return jest.fn(() => ({
    type: "languageDetector",
    detect: jest.fn().mockReturnValue("en"),
    init: jest.fn(),
  }));
});

jest.mock("react-i18next", () => ({
  // this mock makes sure any components using the translate hook can use it without a warning being shown
  useTranslation: () => ({
    t: (str: string) => str,
    i18n: {
      changeLanguage: jest.fn().mockResolvedValue(undefined),
      t: (str: string) => str,
      services: {
        languageDetector: {
          detect: jest.fn().mockReturnValue("en"),
        },
      },
    },
  }),
  Trans: ({ children }: { children: React.ReactElement }) => {
    if (typeof children === "string") {
      return <span>{children}</span>;
    }
    return "";
  },
  initReactI18next: {
    type: "postProcessor",
    init: jest.fn(),
  },
}));

jest.mock("react-dom", () => ({
  ...jest.requireActual("react-dom"),
  createPortal: (element: React.ReactElement) => element,
}));
