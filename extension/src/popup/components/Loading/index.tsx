import React, { useContext, useLayoutEffect } from "react";
import { Loader } from "@stellar/design-system";
import { View } from "popup/basics/layout/View";
import {
  SheetVisibilityContext,
  SidebarBaseLoadingContext,
  SidebarHomeState,
} from "popup/helpers/sidebarOverlay";

import "./styles.scss";

const Spinner = () => (
  <View.Content>
    <div className="Loading" data-testid="Loading">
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
}: {
  register: () => () => void;
  homeState: SidebarHomeState;
}) => {
  const hasHome = homeState !== "none";
  // Before paint, so Home isn't hidden for a frame.
  useLayoutEffect(
    () => (hasHome ? register() : undefined),
    [hasHome, register],
  );
  return hasHome ? null : <Spinner />;
};

// Home's loading screen, under a request.
const SidebarBaseLoading = ({ register }: { register: () => () => void }) => {
  useLayoutEffect(() => register(), [register]);
  return <Spinner />;
};

export const Loading = () => {
  const { registerRequestLoading, homeState = "none" } = useContext(
    SheetVisibilityContext,
  );
  const registerBaseLoading = useContext(SidebarBaseLoadingContext);
  if (registerRequestLoading) {
    return (
      <SidebarRequestLoading
        register={registerRequestLoading}
        homeState={homeState}
      />
    );
  }
  if (registerBaseLoading) {
    return <SidebarBaseLoading register={registerBaseLoading} />;
  }
  return <Spinner />;
};
