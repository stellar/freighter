import browser from "webextension-polyfill";
import {
  DEV_EXTENSION,
  SIDEBAR_HANDOFF_DEBUG_SOURCE,
  SIDEBAR_HANDOFF_TYPES,
} from "@shared/constants/services";

// Dev builds only: show the hand-off outcome to the page, so a test page can
// display it. Production builds never tell the page about the sidebar.
const reportToPage = (detail: Record<string, unknown>) => {
  if (!DEV_EXTENSION) return;
  window.postMessage(
    { source: SIDEBAR_HANDOFF_DEBUG_SOURCE, at: Date.now(), ...detail },
    window.location.origin,
  );
};

/*
  The background asks whether this page has a recent click (see
  background/helpers/sidebarHandoff.ts). If it does, ask the background to
  open the sidebar. Chrome only lets the background open the sidebar while
  it is handling a message that came from a user gesture.
*/
export const listenForSidebarHandoff = () => {
  browser.runtime.onMessage.addListener(
    (message: unknown, sender: browser.Runtime.MessageSender) => {
      if (
        typeof message !== "object" ||
        message === null ||
        (message as { type?: unknown }).type !==
          SIDEBAR_HANDOFF_TYPES.REQUEST_OPEN_SIDEBAR
      ) {
        return undefined;
      }
      // Web pages cannot message a content script, but check anyway.
      if (sender.id !== browser.runtime.id) return undefined;

      const { nonce } = message as { nonce?: unknown };
      if (typeof nonce !== "string") return undefined;

      const userActivation = navigator.userActivation?.isActive === true;
      reportToPage({ stage: "content_script", userActivation });

      if (userActivation) {
        // Send this before replying, while the page still has the gesture.
        browser.runtime
          .sendMessage({
            type: SIDEBAR_HANDOFF_TYPES.CONTENT_OPEN_SIDEBAR,
            nonce,
          })
          .then((result: unknown) =>
            reportToPage({ stage: "background_open", result }),
          )
          .catch((e: unknown) =>
            reportToPage({
              stage: "background_open",
              result: {
                opened: false,
                error: e instanceof Error ? e.message : String(e),
              },
            }),
          );
      }

      return Promise.resolve({ userActivation });
    },
  );
};
