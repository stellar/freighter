import React, { useContext, useLayoutEffect } from "react";
import { Loader } from "@stellar/design-system";
import { View } from "popup/basics/layout/View";
import {
  SheetVisibilityContext,
  SidebarBaseLoadingContext,
  SidebarHomeState,
} from "popup/helpers/sidebarOverlay";

import "./styles.scss";

interface LoadingProps {
  /**
   * Keeps the spinner invisible for its first second, fading it in only if
   * the load is still running then, so a quick load doesn't flash it. The
   * spinner is rendered all along.
   */
  isDelayed?: boolean;
}

const Spinner = ({ isDelayed }: LoadingProps) => (
  <View.Content>
    <div
      className={isDelayed ? "Loading Loading--delayed" : "Loading"}
      data-testid="Loading"
    >
      <Loader size="5rem" />
    </div>
  </View.Content>
);

/*
  In the sidebar, Home and a dApp request drawn over it show one loading
  state between them (helpers/sidebarOverlay.ts):
  - A request loading over Home draws nothing and leaves Home showing:
    Home itself, or Home's own loading screen.
  - Only with no Home rendered (the wallet isn't known to be unlocked yet)
    does the request show the spinner, in the same place as Home's.
*/
const SidebarRequestLoading = ({
  register,
  homeState,
  isDelayed,
}: {
  register: () => () => void;
  homeState: SidebarHomeState;
} & LoadingProps) => {
  const hasHome = homeState !== "none";
  // Before paint, so Home isn't hidden for a frame.
  useLayoutEffect(
    () => (hasHome ? register() : undefined),
    [hasHome, register],
  );
  return hasHome ? null : <Spinner isDelayed={isDelayed} />;
};

// Home's loading screen, under a request.
const SidebarBaseLoading = ({
  register,
  isDelayed,
}: { register: () => () => void } & LoadingProps) => {
  useLayoutEffect(() => register(), [register]);
  return <Spinner isDelayed={isDelayed} />;
};

export const Loading = ({ isDelayed = false }: LoadingProps) => {
  const { registerRequestLoading, homeState = "none" } = useContext(
    SheetVisibilityContext,
  );
  const registerBaseLoading = useContext(SidebarBaseLoadingContext);
  if (registerRequestLoading) {
    return (
      <SidebarRequestLoading
        register={registerRequestLoading}
        homeState={homeState}
        isDelayed={isDelayed}
      />
    );
  }
  if (registerBaseLoading) {
    return (
      <SidebarBaseLoading
        register={registerBaseLoading}
        isDelayed={isDelayed}
      />
    );
  }
  return <Spinner isDelayed={isDelayed} />;
};
