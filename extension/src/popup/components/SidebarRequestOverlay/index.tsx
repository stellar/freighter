import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { SLIDEUP_MODAL_TRANSITION_MS } from "popup/components/SlideupModal";
import {
  setSidebarRequestLeaveHandler,
  SheetVisibilityContext,
  SidebarHomeState,
} from "popup/helpers/sidebarOverlay";

import "./styles.scss";

/*
  Holds a dApp request drawn over Home, in the sidebar
  (helpers/sidebarOverlay.ts).

  - Entering: the request sheet mounts closed, then slides up (SlideupModal).
  - Leaving: the request sheet slides down before Home comes back.

  Home shows under a request sheet, and while the request loads (its
  loading screen draws nothing). A full-page request screen (password, Add
  Token) hides it. While Home itself is loading, the sheet waits, so there
  is one loading state: Home's, then Home with the sheet sliding up.
*/
export const SidebarRequestOverlay = ({
  children,
  onShowsHomeChange,
  homeState = "ready",
}: {
  children: React.ReactNode;
  // Whether Home shows under the request.
  onShowsHomeChange: (showsHome: boolean) => void;
  homeState?: SidebarHomeState;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const [sheetCount, setSheetCount] = useState(0);
  const [loadingCount, setLoadingCount] = useState(0);
  const hasSheet = sheetCount > 0;
  const showsHome = hasSheet || loadingCount > 0;

  const registerRequestSheet = useCallback(() => {
    setSheetCount((count) => count + 1);
    return () => setSheetCount((count) => count - 1);
  }, []);
  const registerRequestLoading = useCallback(() => {
    setLoadingCount((count) => count + 1);
    return () => setLoadingCount((count) => count - 1);
  }, []);

  useLayoutEffect(() => {
    onShowsHomeChange(showsHome);
  }, [showsHome, onShowsHomeChange]);
  useLayoutEffect(() => () => onShowsHomeChange(false), [onShowsHomeChange]);

  useEffect(() => {
    setSidebarRequestLeaveHandler((onLeft) => {
      const hasOpenSheet = ref.current?.querySelector(".SlideupModal.open");
      if (!hasOpenSheet) {
        onLeft();
        return;
      }
      setIsLeaving(true);
      setTimeout(onLeft, SLIDEUP_MODAL_TRANSITION_MS);
    });
    // A pending onLeft still runs if this unmounts first: a request that
    // arrived during the slide-down waits for it.
    return () => setSidebarRequestLeaveHandler(null);
  }, []);

  const visibility = useMemo(
    () => ({
      isHidden: isLeaving || homeState === "loading",
      registerRequestSheet,
      registerRequestLoading,
      homeState,
    }),
    [isLeaving, homeState, registerRequestSheet, registerRequestLoading],
  );

  return (
    <SheetVisibilityContext.Provider value={visibility}>
      <div
        ref={ref}
        className={`SidebarRequestOverlay${
          hasSheet ? " SidebarRequestOverlay--sheet" : ""
        }`}
        data-testid="SidebarRequestOverlay"
      >
        {children}
      </div>
    </SheetVisibilityContext.Provider>
  );
};
