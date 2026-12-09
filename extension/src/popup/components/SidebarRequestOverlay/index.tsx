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
} from "popup/helpers/sidebarOverlay";

import "./styles.scss";

/*
  Holds a dApp request drawn over Home, in the sidebar
  (helpers/sidebarOverlay.ts).

  - Entering: the request sheet mounts closed, then slides up.
  - Leaving: the request sheet slides down before Home comes back.

  A request screen that isn't a sheet (loading, password, Add Token) hides
  Home; a sheet shows it under the backdrop.
*/
export const SidebarRequestOverlay = ({
  children,
  onHasSheetChange,
}: {
  children: React.ReactNode;
  // Whether the request is a sheet, so Home shows under it.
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
    // Lets the sheet mount closed, so it slides up.
    const timer = setTimeout(() => setIsEntering(false), 0);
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
