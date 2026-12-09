import { useContext, useEffect, useRef } from "react";

import { SheetVisibilityContext } from "popup/helpers/sidebarOverlay";

/**
 * Esc closes the calling screen (runs `onClose`) instead of the whole popup.
 * Chrome closes an extension popup on an Esc the page leaves unhandled, so
 * this marks the key handled. An Esc something else already handled, like an
 * open sheet, is left to it. A screen covered by a dApp request in the sidebar
 * leaves Esc to the request (helpers/sidebarOverlay.ts).
 */
export const useEscapeToClose = (onClose: () => void) => {
  // The latest callback, without re-subscribing on every render.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const { isHidden, isCoveringBase } = useContext(SheetVisibilityContext);
  const isCoveredRef = useRef(false);
  isCoveredRef.current = isCoveringBase && isHidden;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        isCoveredRef.current
      ) {
        return;
      }
      event.preventDefault();
      // A held Esc closes one screen, not the ones under it too. Its repeats
      // still need marking handled above, or Chrome closes the popup on them.
      if (event.repeat) {
        return;
      }
      onCloseRef.current();
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);
};
