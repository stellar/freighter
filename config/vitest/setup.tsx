import "@testing-library/jest-dom/vitest";
import crypto from "crypto";
import React from "react";
import "vitest-canvas-mock";

global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// The jsdom environment installs jsdom's Uint8Array, which Node Buffers are not
// instances of. stellar-sdk rejects such Buffers, so put Node's back.
global.Uint8Array = Object.getPrototypeOf(Buffer.prototype).constructor;

// Vitest exposes window.close as an accessor, and a spy on an accessor ignores
// later assignments. Browsers have a plain property, which code can override.
Object.defineProperty(window, "close", {
  configurable: true,
  writable: true,
  value: window.close,
});

// Testing Library only advances fake timers when it finds a `jest` global.
// See https://github.com/testing-library/react-testing-library/issues/1197
Object.assign(globalThis, {
  jest: { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) },
});

global.DEV_SERVER = true;
global.DEV_SERVER_URL = "http://localhost:9000/";
global.DEV_EXTENSION = true;
global.PRODUCTION = false;
global.EXPERIMENTAL = false;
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

Object.defineProperty(global, "matchMedia", {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })),
});

process.env.INDEXER_URL = "http://localhost:3002/api/v1";
process.env.INDEXER_V2_URL = "http://localhost:3003/api/v1";

// Tests that need extension APIs mock this themselves.
vi.mock("webextension-polyfill", () => ({ default: {} }));

vi.mock("@amplitude/analytics-browser", () => ({
  init: vi.fn(),
  reset: vi.fn(),
  track: vi.fn(),
  setUserId: vi.fn(),
  setOptOut: vi.fn(),
  identify: vi.fn(),
  // A regular function, because the code calls it with `new`.
  Identify: vi.fn(function () {
    return { set: vi.fn() };
  }),
}));

vi.mock("helpers/metrics", () => ({
  registerHandler: () => {},
  emitMetric: () => {},
  emitScreenViewed: () => {},
  initAmplitude: () => {},
  getUserId: () => "test-user-id",
  metricsMiddleware: vi.fn(
    () => () => (next: any) => (action: any) => next(action),
  ),
  storeAccountMetricsData: () => {},
  FUNDING_NETWORK: "PUBLIC",
  getFundingRecord: () => undefined,
  saveFundingRecord: () => {},
  reconcileAnalyticsUserId: vi.fn().mockResolvedValue(undefined),
  resetAnalyticsUserIdReconciliation: vi.fn(),
  rotateAnalyticsIdentityAfterReset: vi.fn(),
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

vi.mock("popup/App", () => ({
  store: {
    getState: () => ({
      cache: {},
    }),
  },
}));

// Mock i18next before react-i18next
vi.mock("i18next", () => ({
  __esModule: true,
  default: {
    use: vi.fn().mockReturnThis(),
    init: vi.fn().mockResolvedValue(undefined),
    changeLanguage: vi.fn().mockResolvedValue(undefined),
    t: (str: string) => str,
    services: {
      languageDetector: {
        detect: vi.fn().mockReturnValue("en"),
      },
    },
  },
}));

vi.mock("i18next-resources-to-backend", () => {
  return {
    default: vi.fn(() => ({
      type: "backend",
      init: vi.fn(),
    })),
  };
});

vi.mock("i18next-browser-languagedetector", () => {
  return {
    default: vi.fn(() => ({
      type: "languageDetector",
      detect: vi.fn().mockReturnValue("en"),
      init: vi.fn(),
    })),
  };
});

vi.mock("react-i18next", () => ({
  // this mock makes sure any components using the translate hook can use it without a warning being shown
  useTranslation: () => ({
    t: (str: string) => str,
    i18n: {
      changeLanguage: vi.fn().mockResolvedValue(undefined),
      t: (str: string) => str,
      services: {
        languageDetector: {
          detect: vi.fn().mockReturnValue("en"),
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
    init: vi.fn(),
  },
}));

vi.mock("react-dom", async () => ({
  ...(await vi.importActual<typeof import("react-dom")>("react-dom")),
  createPortal: (element: React.ReactElement) => element,
}));
