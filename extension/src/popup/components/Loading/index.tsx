import React, { useContext, useEffect, useLayoutEffect, useState } from "react";
import { Loader } from "@stellar/design-system";
import { View } from "popup/basics/layout/View";
import { SheetVisibilityContext } from "popup/helpers/sidebarOverlay";

import "./styles.scss";

// How long a dApp request in the sidebar loads over Home before the spinner
// shows. Most requests load sooner, so their sheet slides up over Home.
export const SIDEBAR_REQUEST_QUIET_LOADING_MS = 500;

const Spinner = () => (
  <View.Content>
    <div className="Loading" data-testid="Loading">
      <Loader size="5rem" />
    </div>
  </View.Content>
);

/*
  A dApp request loading in the sidebar (helpers/sidebarOverlay.ts) keeps
  Home showing, instead of swapping Home for a spinner. It draws nothing at
  first; if it takes longer, a spinner shows over Home, dimmed as under the
  request sheet. Swapping Home out read as Home loading again, notably when a
  request opens the sidebar and Home has only just loaded.
*/
const SidebarRequestLoading = ({
  register,
}: {
  register: () => () => void;
}) => {
  const [isQuiet, setIsQuiet] = useState(true);
  // Before paint, so Home isn't hidden for a frame.
  useLayoutEffect(() => register(), [register]);
  useEffect(() => {
    const timer = setTimeout(
      () => setIsQuiet(false),
      SIDEBAR_REQUEST_QUIET_LOADING_MS,
    );
    return () => clearTimeout(timer);
  }, []);
  return isQuiet ? null : (
    <div className="Loading Loading--overHome" data-testid="Loading">
      <Loader size="5rem" />
    </div>
  );
};

export const Loading = () => {
  const { registerRequestLoading } = useContext(SheetVisibilityContext);
  return registerRequestLoading ? (
    <SidebarRequestLoading register={registerRequestLoading} />
  ) : (
    <Spinner />
  );
};
