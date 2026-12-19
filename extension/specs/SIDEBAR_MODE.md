# Sidebar Mode Implementation Spec

## Overview

Freighter's sidebar mode allows the extension to render in the browser's side panel instead of a popup window. When active, signing requests navigate within the sidebar rather than opening separate popup windows.

## How Sidebar Mode Is Detected

**File:** `src/popup/helpers/isSidebarMode.ts`

```ts
export const isSidebarMode = () =>
  /^(chrome|moz)-extension:$/.test(window.location.protocol) &&
  new URLSearchParams(window.location.search).get("mode") === "sidebar";
```

The URL `index.html?mode=sidebar` is set in the manifest and passed by `openSidebar()`.

## How Sidebar Mode Is Activated

**UI entry point:** `src/popup/views/Settings/index.tsx`

Settings → General shows a "Sidebar mode" row (test ID: `settings-sidebar-mode`), conditionally rendered only when the browser supports it (`chrome.sidePanel.open` or `browser.sidebarAction.open`). It previously lived in the account options dropdown, which the header restructure deleted.

**Activation function:** `src/popup/helpers/navigate.ts` — `openSidebar()`

- **Chrome:** Calls `chrome.sidePanel.setOptions({ path: "index.html?mode=sidebar" })` then `chrome.sidePanel.open({ windowId })`.
- **Firefox:** Calls `browser.sidebarAction.open()`.
- In both cases, `window.close()` is called afterward to close the popup.

**Manifest config:**

```json
"permissions": ["storage", "alarms", "sidePanel"],
"side_panel": { "default_path": "index.html?mode=sidebar" },
"sidebar_action": {
  "default_panel": "index.html?mode=sidebar",
  "open_at_install": false
}
```

## Architecture: Signing Flow in Sidebar Mode

### 1. Sidebar connects to background

When `isSidebarMode()` returns true, `Router.tsx` mounts `<SidebarSigningListener />` and renders its routes through `<SidebarRoutes />` (see "Requests Drawn Over Home").

**File:** `src/popup/components/SidebarSigningListener/index.tsx`

On mount, the component (once: it reads `navigate` and the location through refs, so screen changes don't reconnect):

1. Opens a long-lived port to the background: `browser.runtime.connect({ name: "sidebar" })`
2. Sends the window ID to the background: `port.postMessage({ windowId: win.id })`. When the port ends, it reconnects at once and sends the window ID again: Chrome stops an idle background service worker, which ends the port, and the new service worker must know the sidebar is open. A sidebar page opened in a tab doesn't reconnect: the background turns away ports from tabs, so retrying would loop. Without this, a request to an open sidebar went to a popup window (after the hand-off waited for a connection).
3. Overrides `window.close()` so it never closes the panel. Outside a request it goes to the account route. On a request screen or the interstitial (the user just confirmed or rejected), it posts `SIDEBAR_REQUEST_DONE` to the background, slides the request sheet down (`leaveSidebarRequest()`), and returns to Home. A request that arrives while the sheet slides down waits for it to finish, then replaces the finished one directly, without the interstitial, so it visibly slides up as a new request. Any further request that arrived meanwhile goes through the interstitial.
4. Listens for `SIDEBAR_NAVIGATE` and `SIDEBAR_CLOSE` messages on the port. `SIDEBAR_CLOSE` calls the browser's own `window.close()`, which closes the panel (see "Closing a Sidebar the Hand-off Opened").

### 2. Background registers the sidebar

**File:** `src/background/index.ts` — `initSidebarConnectionListener()` (line 65)

When the background receives a port connection named "sidebar":

1. **Validates the sender** — rejects content scripts (`!port.sender?.tab` check ensures only extension pages connect)
2. Stores the port via `setSidebarPort(port)` (in `src/background/helpers/sidebarPort.ts`)
3. Stores the window ID via `setSidebarWindowId()` when the sidebar sends its first message
4. Handles `SIDEBAR_REQUEST_DONE` from the sidebar (`handleSidebarRequestDone()`)
5. On disconnect, clears state (including the close state, `resetSidebarCloseState()`) and schedules a 500ms deferred cleanup (to allow quick sidebar reloads without dropping requests)

### 3. Signing request routing

**File:** `src/background/messageListener/freighterApiMessageListener.ts` — `openSigningWindow()` (line 76)

When a dApp triggers a signing request:

1. Checks `getSidebarWindowId()` — if not null, sidebar is active. While a sidebar is closing (`isSidebarClosing()`), requests go to the popup window.
2. **Sidebar path:** Cancels a pending close (`cancelSidebarClose()`), adds the UUID to `sidebarQueueUuids`, sends `{ type: SIDEBAR_NAVIGATE, route: hashRoute }` over the port, then calls `chrome.sidePanel.open()` to focus it. Returns `null` (no popup created).
3. **Sidebar hand-off (Chrome only):** If no sidebar is open (no port and no window ID) and "Open in sidebar by default" is on, tries to open the sidebar from the dApp tab's recent click. See "Opening the Sidebar for dApp Requests" below. If the sidebar opens and connects in time, the request takes the sidebar path above.
4. **Popup fallback:** Otherwise, creates a standalone popup window via `browser.windows.create()`

### 4. Sidebar handles navigation

Back in `SidebarSigningListener`, the port handler receives the `SIDEBAR_NAVIGATE` message:

1. **Route validation:** Only allows navigation to known signing routes (`signTransaction`, `signAuthEntry`, `signMessage`, `grantAccess`, `addToken`, `reviewAuthorization`)
2. **Concurrent request handling:** If the user is already on a signing route, navigates to `ConfirmSidebarRequest` interstitial instead of silently swapping the screen. The check reads `window.location.hash`, which changes as soon as `navigate()` runs, so two quick requests see each other. A request that arrives while the previous one's sheet slides down is held until it finishes (see step 3 of "Sidebar connects to background").
3. **Otherwise:** Navigates directly to the signing route via React Router

### 5. Concurrent request interstitial

**File:** `src/popup/views/ConfirmSidebarRequest/index.tsx`

Shows "New Signing Request" with two options:

- **Reject:** Extracts the UUID from the pending route's query string, calls `rejectSigningRequest()` to clean up all queues (including `sidebarQueueUuids`, since that request's screen never mounted), then calls `window.close()` in sidebar mode, which returns to Home and reports `SIDEBAR_REQUEST_DONE`. Outside sidebar mode it navigates to account. A Reject after the screen has unmounted does nothing.

The sidebar has no queue: the request the interstitial replaces is never shown again. Its view unmounts, so `useMarkQueueActive` removes it from `sidebarQueueUuids`, and the dApp gets a decline only when `QUEUE_ITEM_TTL_MS` expires. A request the interstitial itself showed, which a newer one replaces before the user opens it, never mounted a view: the sidebar rejects it (`rejectSigningRequest`), so the dApp gets an answer and the background can close the sidebar.

- **Continue to review:** Navigates to the new signing route (passed via `?next=` query param, validated against open redirect).

The interstitial is a full page; making it a sheet is tracked in stellar/freighter#3177.

## Requests Drawn Over Home

**Files:** `src/popup/components/SidebarRoutes/index.tsx`, `src/popup/components/SidebarRequestOverlay/index.tsx`, `src/popup/helpers/sidebarOverlay.ts`

In the sidebar, a request route (the signing routes, `grantAccess`, `addToken`, and the interstitial) is drawn over Home, whatever screen the user was on, like a modal route. Afterwards the user is on Home. As before this mode existed, a request ends whatever the user was doing on another screen.

- `SidebarRoutes` renders the routes twice: a base layer (Home while a request is on screen) and the request in `SidebarRequestOverlay`, keyed on the location so each request enters fresh. The request always renders in the overlay, so it doesn't remount when Home appears. Off request routes, only the base layer renders, so leaving a request keeps Home mounted.
- If the user was on Home, Home stays as it is under the request, rather than remounting and flashing its loading screen. If a dialog, menu or sheet is open on it (a token's details, Wallets, say), Home remounts instead, without the URL that may have opened it (`?asset_detail=`), which closes it: Radix draws dialogs and menus in a portal on `<body>`, outside the inert base layer, so one would sit over the request and keep its focus trap, and a `SlideupModal` sheet would still be open after the request, its Escape handler listening meanwhile. From any other screen, Home mounts fresh. It stays mounted through back-to-back requests and the interstitial.
- Home renders only when the wallet is unlocked and onboarded (`publicKey`, `hasPrivateKey`, and `applicationState` past `APPLICATION_STARTED`; fetching app data sets `APPLICATION_LOADING` even from the cache, so that state counts). Until then, the request sends the user to the unlock screen, and Home could redirect at the same time.
- When a request switches the active account (to the account it signs with), Home remounts, so it doesn't keep the previous account's data.
- Under a request, Home is `inert` (no focus or clicks, so Tab can't leave the request) and isolated, so its header and tab bar stack beneath the request layer.
- The request sheet mounts closed and slides up, once its request has loaded (`SlideupModal` holds a request sheet closed for its first paint). When the user confirms or rejects, it slides down (`leaveSidebarRequest()`), then Home comes back. The request layer holds its sheet down through `SheetVisibilityContext`.
- A request that isn't a sheet (password, Add Token, the interstitial) hides Home (`visibility: hidden`) as a full page did before. A request sheet shows Home under its backdrop; only the sheet, its backdrop and the hardware wallet screen take clicks.
- Home and the request show one loading state between them:
  - While the request loads, its `<Loading />` draws nothing and Home stays visible, however long it takes: Home itself, or Home's own loading screen.
  - While Home is loading (a request that opens the sidebar arrives as Home loads), the request sheet waits, held down, and slides up once Home's shell has loaded (the app data; each section then loads on its own under the sheet). `SidebarRoutes` knows Home is loading from its `<Loading />` registering (`SidebarBaseLoadingContext`).
  - Only with no Home rendered (the wallet isn't known to be unlocked yet) does the request's `<Loading />` show the spinner, in the same place as Home's.
  - Sheets and loading screens register with the request layer before paint, so Home doesn't blink as one replaces the other.

The popup window and fullscreen are unchanged.

## Queue Tracking

**File:** `src/background/helpers/queueCleanup.ts`

`sidebarQueueUuids: Set<string>` tracks which signing requests were routed to the sidebar. UUIDs are added at routing time in `openSigningWindow()` (in `freighterApiMessageListener.ts`) when the sidebar path is chosen — not at view mount time. This ensures requests behind the `ConfirmSidebarRequest` interstitial are tracked before the signing view mounts.

When the sidebar disconnects (and doesn't reconnect within 500ms), only these UUIDs are rejected — standalone popup requests have their own `onWindowRemoved` cleanup. The disconnect cleanup only fires when the disconnecting port is the currently active sidebar port; stale port disconnects are ignored.

## Key Constants

| Constant                       | Value                        | Location                             |
| ------------------------------ | ---------------------------- | ------------------------------------ |
| `SIDEBAR_PORT_NAME`            | `"sidebar"`                  | `SidebarSigningListener/index.tsx`   |
| `SIDEBAR_NAVIGATE`             | `"SIDEBAR_NAVIGATE"`         | `@shared/constants/services.ts`      |
| `SIDEBAR_REQUEST_DONE`         | `"SIDEBAR_REQUEST_DONE"`     | `@shared/constants/services.ts`      |
| `SIDEBAR_CLOSE`                | `"SIDEBAR_CLOSE"`            | `@shared/constants/services.ts`      |
| `SIDEBAR_CLOSE_DELAY_MS`       | `500`                        | `background/helpers/sidebarClose.ts` |
| `ROUTES.confirmSidebarRequest` | `"/confirm-sidebar-request"` | `popup/constants/routes.ts`          |

## "Open Sidebar Mode by Default" — Chrome Only

The Preferences page (`src/popup/views/Preferences/index.tsx`, line 185) has a toggle labeled "Open sidebar mode by default" that makes the extension icon click open the sidebar instead of the popup. This toggle is **only shown on Chrome** — it's gated behind `typeof globalThis.chrome?.sidePanel?.open === "function"`.

**Why it's hidden on Firefox:**

The toggle works by calling `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` (in `src/background/index.ts` — `initSidebarBehavior()`, line 217, and `src/background/messageListener/handlers/saveSettings.ts`, line 44). This is a Chrome-only API that tells the browser to open the side panel instead of the popup when the user clicks the extension's toolbar icon.

Firefox has no equivalent API. `browser.sidebarAction` can open/close the sidebar programmatically, but:

1. `sidebarAction.open()` requires a synchronous user gesture (it cannot be called from a background script in response to an action click)
2. There is no `setPanelBehavior` equivalent to redirect action clicks to the sidebar

The same setting also makes dApp requests open the sidebar on Chrome; see "Opening the Sidebar for dApp Requests".

The setting is persisted in `localStorage` under `IS_OPEN_SIDEBAR_BY_DEFAULT_ID` (`"isOpenSidebarByDefault"`). On Chrome, `initSidebarBehavior()` reads this on startup and applies it via `setPanelBehavior`. On Firefox, the function is a no-op — the comment at line 228 documents this explicitly.

Firefox users can still open sidebar mode manually via the "Sidebar mode" row in Settings → General, or via the browser's native sidebar toggle.

## Opening the Sidebar for dApp Requests — Chrome Only

**Files:** `src/background/helpers/sidebarHandoff.ts`, `src/contentScript/helpers/listenForSidebarHandoff.ts`

When "Open in sidebar by default" is on and no sidebar is open, a dApp request (connect, sign transaction, sign message, sign auth entry, add token) tries to open the sidebar before it falls back to the popup window.

Chrome only allows `chrome.sidePanel.open()` in response to a user gesture. The background loses the gesture while it awaits other work, so the open call goes through the dApp tab:

1. `openSigningWindow()` calls `requestSidebarHandoff()`. It makes a one-time nonce for the dApp's tab and frame, and sends `SIDEBAR_HANDOFF_TYPES.REQUEST_OPEN_SIDEBAR` to that tab's content script.
2. The content script checks `navigator.userActivation.isActive` (true for about 5 seconds after a click on the page). With no click, it replies `{ userActivation: false }`. With a click, it sends `SIDEBAR_HANDOFF_TYPES.CONTENT_OPEN_SIDEBAR` with the nonce, and replies `{ userActivation: true }` only once the background has handled that message.
3. `handleSidebarHandoffMessage()`, registered first in `public/background.ts` as its own listener, checks that the sender is Freighter's content script in the same tab and frame, and that the nonce is known and unused. Then it calls `chrome.sidePanel.open()` **with no `await` before it**. A check that fails does not use up the nonce.
4. The hand-off has no timer: it ends with the open result, or, if the content script's reply arrives first (no click, or the open message never arrived or failed its checks), with that reply. If the sidebar opened, `openSigningWindow()` waits for the sidebar of the dApp tab's window to connect (`setSidebarWindowId()` calls `notifySidebarConnected()`). The wait ends if the user closes that panel first (`chrome.sidePanel.onClosed`, Chrome 142+), or after `SIDEBAR_CONNECT_FALLBACK_TIMEOUT_MS` (10 s), so a page that never connects (or a Chrome without `onClosed`) can't leave the request waiting. A sidebar that connects in another window does not count. If the right sidebar connects, the request takes the normal sidebar path: `SIDEBAR_NAVIGATE` plus `sidebarQueueUuids`. Once the hand-off is tried, whatever its result, the request goes only to the sidebar of the dApp tab's window. If the connected sidebar belongs to another window (for example, one that connected while the hand-off was in progress), the popup window opens instead.
5. Otherwise the popup window opens. A sidebar that connects after the wait ends does not get the request, so a request never shows in both places.

### Closing a Sidebar the Hand-off Opened

**File:** `src/background/helpers/sidebarClose.ts`

A sidebar the hand-off opened closes when the user is done, as the popup window does, but the background decides when, because a dApp often sends a second request right after the first (connect, then sign):

1. The routed request marks the sidebar as opened by the hand-off (`markSidebarOpenedByHandoff()`), and tells the sidebar (`SIDEBAR_OPENED_BY_HANDOFF`). The background forgets the mark when the port drops or its service worker restarts, so a reconnecting sidebar sends it back with its window ID (`{ windowId, openedByHandoff: true }`).
2. After Confirm or Reject, the sidebar returns to Home and posts `SIDEBAR_REQUEST_DONE`.
3. The background waits `SIDEBAR_CLOSE_DELAY_MS` (500 ms). A request routed in that time cancels the close and shows in the open sidebar.
4. Then, if no sidebar request is still pending (`sidebarQueueUuids` is empty) and the same port is connected, it sends `SIDEBAR_CLOSE` and the sidebar closes the panel. A request the background is still preparing (memo checks, network lookups; counted from when the message arrives until a window opens or the request ends, `beginRequestPreparation()`) holds the close until it has been routed. From then until the port disconnects, new requests go to the popup window.

A connect-only dApp (one that asks for access to read the public key and sends nothing more) closes the sidebar too. A sidebar the user opened stays open. The close state resets when the sidebar disconnects.

Request screens that call `window.close()` after an await (signing, granting access, adding a token) use `useCloseWhileShown()`: in the sidebar, a newer request may have replaced the screen by then, and a late close would leave its screen, so it does nothing once the screen has unmounted.

Notes:

- The async `initExtensionMessageListener` ignores hand-off messages, so it does not answer them before the hand-off listener does.
- The hand-off listener cannot await storage, so the background keeps an in-memory copy of the setting (`setIsOpenSidebarByDefaultCache()`, set by `initSidebarBehavior()` and `saveSettings`). After a service worker restart, the first request may use the popup window until storage has been read.
- Web pages cannot send `CONTENT_OPEN_SIDEBAR` themselves: the content script only forwards `EXTERNAL_SERVICE_TYPES` from the page, and the manifest has no `externally_connectable`. The nonce, tab and sender checks are defense in depth: they make sure the background only opens the sidebar for a hand-off it started, for the tab that made the request.
- This only applies when the sidebar is **closed**. If the sidebar is already open, every request goes to it, with or without a click (the existing sidebar path).
- Verified manually on Chrome (Dec 2026), with the sidebar closed before each request: a request sent at once or 2 s after a click opened the sidebar (`opened`); a request 6 s after a click, or on page load, did not (`no_user_activation`), and the popup window opened instead.
- Firefox is unchanged: `sidebarAction.open()` needs a synchronous user input handler, and background messages do not count.

## E2E Testing Limitations

**Playwright cannot test true sidebar mode.** The background's `initSidebarConnectionListener` rejects port connections from pages that have `port.sender.tab` set. In Playwright, the extension page runs in a regular browser tab (not a real side panel), so the port is always rejected. This means:

- `getSidebarWindowId()` is always null in Playwright
- `openSigningWindow()` always falls back to creating popup windows
- The `SidebarSigningListener` component mounts but its port connection is rejected

To properly E2E test sidebar signing flow, Playwright would need to support Chrome's Side Panel API so the extension page runs without a tab context.

**What was tried and why it failed:** We attempted to create sidebar-specific E2E tests by navigating to `?mode=sidebar` in Playwright. While `isSidebarMode()` returns true on the frontend, the background rejects the `SidebarSigningListener` port connection because the page runs in a tab (`port.sender.tab` is set). All signing requests fall back to popup windows, making the tests functionally identical to the existing popup tests. True sidebar E2E tests require either Playwright support for Chrome's Side Panel API, or removing the `!port.sender.tab` guard in the background (which would weaken security).

## File Reference

| File                                                            | Role                                                                             |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `src/popup/helpers/isSidebarMode.ts`                            | Detects sidebar mode via URL param                                               |
| `src/popup/helpers/navigate.ts`                                 | `openSidebar()` — opens side panel                                               |
| `src/popup/components/SidebarSigningListener/index.tsx`         | Port connection, navigation listener, window.close override                      |
| `src/popup/views/ConfirmSidebarRequest/index.tsx`               | Concurrent request interstitial                                                  |
| `src/popup/Router.tsx`                                          | Conditionally mounts SidebarSigningListener, defines confirmSidebarRequest route |
| `src/popup/components/SidebarRoutes/index.tsx`                  | Home and request layers in the sidebar                                           |
| `src/popup/components/SidebarRequestOverlay/index.tsx`          | Request layer: sheet entry and exit                                              |
| `src/popup/helpers/sidebarOverlay.ts`                           | Request routes, request sheet visibility, leave handler                          |
| `src/background/helpers/sidebarClose.ts`                        | Delayed close of a sidebar the hand-off opened                                   |
| `src/popup/views/Settings/index.tsx`                            | "Sidebar mode" row in Settings → General                                         |
| `src/background/index.ts`                                       | `initSidebarConnectionListener()` — port validation, state management, cleanup   |
| `src/background/helpers/sidebarPort.ts`                         | Global sidebar port state                                                        |
| `src/background/helpers/queueCleanup.ts`                        | `sidebarQueueUuids` set                                                          |
| `src/background/messageListener/freighterApiMessageListener.ts` | `openSigningWindow()` — routes to sidebar or popup                               |
| `src/background/helpers/sidebarHandoff.ts`                      | Opens the sidebar for dApp requests from the tab's recent click (Chrome)         |
| `src/contentScript/helpers/listenForSidebarHandoff.ts`          | Content-script side of the sidebar hand-off                                      |
