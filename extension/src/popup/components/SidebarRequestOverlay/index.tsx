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
  getCoveredSheetsExitMs,
  setSidebarRequestLeaveHandler,
  SheetVisibilityContext,
} from "popup/helpers/sidebarOverlay";

import "./styles.scss";

/*
  Holds a dApp request drawn over the screen the user was on, in the sidebar
  (helpers/sidebarOverlay.ts).

  - Entering: the request sheet waits for the base's open sheets to slide down
    first, then slides up.
  - Leaving: the request sheet slides down before the base comes back.

  A request screen that isn't a sheet (loading, password, Add Token) hides
  the base, which stays mounted; a sheet shows it under the backdrop.
*/
export const SidebarRequestOverlay = ({
  children,
  onHasSheetChange,
}: {
  children: React.ReactNode;
  // Whether the request is a sheet, so the base shows under it.
  onHasSheetChange: (hasSheet: boolean) => void;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [isEntering, setIsEntering] = useState(true);
  const [isLeaving, setIsLeaving] = useState(false);
  const [sheetCount, setSheetCount] = useState(0);
  const hasSheet = sheetCount > 0;

  const registerRequestSheet = useCallback(() => {
    setSheetCount((count) => count + 1);
    return () => setSheetCount((count) => count - 1);
  }, []);

  useLayoutEffect(() => {
    onHasSheetChange(hasSheet);
  }, [hasSheet, onHasSheetChange]);
  useLayoutEffect(() => () => onHasSheetChange(false), [onHasSheetChange]);

  useEffect(() => {
    // Runs after the base's effects in the same commit, so its covered
    // sheets have registered. A zero delay still lets the sheet mount closed
    // and slide up.
    const timer = setTimeout(
      () => setIsEntering(false),
      getCoveredSheetsExitMs(),
    );
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    setSidebarRequestLeaveHandler((onLeft) => {
      const hasOpenSheet = ref.current?.querySelector(".SlideupModal.open");
      if (!hasOpenSheet) {
        onLeft();
        return;
      }
      setIsLeaving(true);
      timer = setTimeout(onLeft, SLIDEUP_MODAL_TRANSITION_MS);
    });
    return () => {
      setSidebarRequestLeaveHandler(null);
      clearTimeout(timer);
    };
  }, []);

  const visibility = useMemo(
    () => ({
      isHidden: isEntering || isLeaving,
      isCoveringBase: false,
      registerRequestSheet,
    }),
    [isEntering, isLeaving, registerRequestSheet],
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
