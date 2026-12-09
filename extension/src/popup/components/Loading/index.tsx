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
  A dApp request loading in the sidebar (helpers/sidebarOverlay.ts) draws
  nothing at first and keeps Home showing, instead of swapping Home for a
  spinner for a moment. If it takes longer, the spinner shows as usual.
*/
const SidebarRequestLoading = ({
  register,
}: {
  register: () => () => void;
}) => {
  const [isQuiet, setIsQuiet] = useState(true);
  // Before paint, so Home isn't hidden for a frame.
  useLayoutEffect(
    () => (isQuiet ? register() : undefined),
    [isQuiet, register],
  );
  useEffect(() => {
    const timer = setTimeout(
      () => setIsQuiet(false),
      SIDEBAR_REQUEST_QUIET_LOADING_MS,
    );
    return () => clearTimeout(timer);
  }, []);
  return isQuiet ? null : <Spinner />;
};

export const Loading = () => {
  const { registerRequestLoading } = useContext(SheetVisibilityContext);
  return registerRequestLoading ? (
    <SidebarRequestLoading register={registerRequestLoading} />
  ) : (
    <Spinner />
  );
};
