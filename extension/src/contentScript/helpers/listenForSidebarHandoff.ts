import browser from "webextension-polyfill";
import { SIDEBAR_HANDOFF_TYPES } from "@shared/constants/services";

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

      if (!userActivation) {
        return Promise.resolve({ userActivation });
      }

      // Send this right away, while the page still has the gesture. Reply
      // only once the background has handled it, so the background learns
      // the outcome from this reply even if that message never got through.
      return browser.runtime
        .sendMessage({
          type: SIDEBAR_HANDOFF_TYPES.CONTENT_OPEN_SIDEBAR,
          nonce,
        })
        .then(
          () => ({ userActivation }),
          () => ({ userActivation }),
        );
    },
  );
};
