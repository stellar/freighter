# Testing -- Freighter Extension

## Vitest unit tests

- Test files live in `__tests__/` directories alongside the source they test
- Environment: JSDOM
- Configuration in the root `vitest.config.mts`, shared setup in
  `config/vitest/setup.tsx`

### Mocking Pattern

Import the mocked module and wrap it in `vi.mocked` for type-safe mock access:

```typescript
import { someFunction } from "@shared/api/internal";

vi.mock("@shared/api/internal", async () => ({
  ...(await vi.importActual<typeof import("@shared/api/internal")>(
    "@shared/api/internal",
  )),
  someFunction: vi.fn(),
}));

vi.mocked(someFunction).mockResolvedValue("result");
```

Four differences from Jest cause most failures:

- A factory must return every export the code reads, including `default`. A
  missing one throws instead of being `undefined`.
- A mock called with `new` needs a `function` implementation. Arrow functions
  throw.
- `vi.mock` is hoisted above the imports, so a factory can only use variables
  created with `vi.hoisted`.
- A function returned from `beforeEach` runs as cleanup. Write
  `beforeEach(() => { mock.mockReset(); })` with braces, because `mockReset`
  returns the mock.

`scripts/codemods/jest-to-vitest.mjs` converts tests from branches that still
use Jest. It is safe to run more than once, and prints what needs doing by hand.

Factory functions create consistent test fixtures:

- `makeStore()` -- creates a Redux store with test-specific initial state
- `store.getState()` -- standard Redux method to get a snapshot of the current
  store state

### Testing Redux

1. Create a test store with `configureStore()` and the real reducers
2. Dispatch thunks against the test store
3. Assert state changes via `store.getState()`

```typescript
const store = makeStore({
  preloadedState: {
    /* ... */
  },
});
await store.dispatch(fetchAccountBalances("GABC..."));
expect(store.getState().accountBalances.status).toBe(ActionStatus.SUCCESS);
```

### Testing Background Handlers

Call handler functions directly with mock parameters:

```typescript
const response = await handleSignTransaction({
  transactionXdr: "AAAA...",
  publicKey: "GABC...",
});
expect(response).toEqual({ signedTransaction: "signed-xdr" });
expect(captureException).not.toHaveBeenCalled();
```

## Playwright End-to-End Tests

- **Browser:** Chromium only
- **Viewport:** 1280x720
- **Timeout:** 15 seconds per test
- **Retries:** 5
- **Workers:** 8 locally, 4 in CI

### Fixtures

The `test-fixtures.ts` file provides:

- A browser context with the extension loaded
- Extension ID extraction from the service worker URL
- Direct access to the service worker for background testing

### Snapshot Testing

- Snapshots stored in `[testName].test.ts-snapshots/`
- Update snapshots with `--update-snapshots` flag

## Running Tests

| Command                   | Description                           |
| ------------------------- | ------------------------------------- |
| `yarn test`               | Run Vitest on changed files, watching |
| `yarn test:ci`            | Run all unit tests once               |
| `yarn test:e2e`           | Run all Playwright e2e tests          |
| `yarn test:e2e --headed`  | Run e2e with visible browser          |
| `yarn test:e2e --ui`      | Run e2e with Playwright UI mode       |
| `PWDEBUG=1 yarn test:e2e` | Run e2e with Playwright debugger      |

## CI Pipeline

- **`runTests.yml`** -- runs the type check, ESLint, Vitest unit tests and
  Playwright e2e tests on every pull request
- **`codeql.yml`** -- runs CodeQL security analysis on every pull request
