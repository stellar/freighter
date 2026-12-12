import { useCallback, useEffect, useRef } from "react";

import { isSidebarMode } from "popup/helpers/isSidebarMode";

/**
 * Returns a window.close() for a request screen to call when it finishes,
 * after an await.
 *
 * In the sidebar, a newer request can replace the screen while it awaits
 * (signing, granting, adding a token). A late window.close() would then act
 * on the newer request: close the sidebar, which rejects it, or leave its
 * screen. So once the screen is gone, the returned function does nothing in
 * the sidebar. A popup window shows one request, so it always closes.
 */
export const useCloseWhileShown = () => {
  const isShownRef = useRef(true);

  useEffect(() => {
    isShownRef.current = true;
    return () => {
      isShownRef.current = false;
    };
  }, []);

  return useCallback(() => {
    if (isSidebarMode() && !isShownRef.current) {
      return;
    }
    window.close();
  }, []);
};
