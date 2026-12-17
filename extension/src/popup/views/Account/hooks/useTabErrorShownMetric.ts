import { useEffect } from "react";

import { trackHomeTabErrorShown } from "popup/metrics/home";
import { TabsList } from "popup/views/Account/contexts/activeTabContext";

// Tabs whose error panel was already reported, for one account and network.
// Module-level, so a Home remount (leaving the popup view and coming back)
// doesn't report an error that is still on screen again.
let reportedTabs = new Set<TabsList>();
let reportedAccountKey: string | null = null;

export const resetReportedHomeTabErrors = () => {
  reportedTabs = new Set();
  reportedAccountKey = null;
};

/**
 * Reports a tab's error panel once each time it comes on screen: not per
 * render, poll or retry, and not again until a good read has cleared it.
 * `errorTabs` is true for a tab whose section is in error (Positions only
 * where it is offered), `loadedTabs` for one whose section has loaded: only
 * that clears the tab, so a restart into loading (a Home remount) doesn't.
 */
export const useTabErrorShownMetric = ({
  accountKey,
  activeTab,
  errorTabs,
  loadedTabs,
}: {
  accountKey: string | null;
  activeTab: TabsList;
  errorTabs: Record<TabsList, boolean>;
  loadedTabs: Record<TabsList, boolean>;
}) => {
  const { tokens, positions, collectibles } = {
    tokens: errorTabs[TabsList.TOKENS],
    positions: errorTabs[TabsList.POSITIONS],
    collectibles: errorTabs[TabsList.COLLECTIBLES],
  };
  const {
    tokens: isTokensLoaded,
    positions: isPositionsLoaded,
    collectibles: isCollectiblesLoaded,
  } = {
    tokens: loadedTabs[TabsList.TOKENS],
    positions: loadedTabs[TabsList.POSITIONS],
    collectibles: loadedTabs[TabsList.COLLECTIBLES],
  };

  useEffect(() => {
    if (!accountKey) {
      return;
    }
    if (reportedAccountKey !== accountKey) {
      reportedTabs.clear();
      reportedAccountKey = accountKey;
    }
    const inError: Record<TabsList, boolean> = {
      [TabsList.TOKENS]: tokens,
      [TabsList.POSITIONS]: positions,
      [TabsList.COLLECTIBLES]: collectibles,
    };
    const isLoaded: Record<TabsList, boolean> = {
      [TabsList.TOKENS]: isTokensLoaded,
      [TabsList.POSITIONS]: isPositionsLoaded,
      [TabsList.COLLECTIBLES]: isCollectiblesLoaded,
    };
    Object.values(TabsList).forEach((tab) => {
      if (inError[tab]) {
        if (tab === activeTab && !reportedTabs.has(tab)) {
          reportedTabs.add(tab);
          trackHomeTabErrorShown(tab);
        }
      } else if (isLoaded[tab]) {
        reportedTabs.delete(tab);
      }
    });
  }, [
    accountKey,
    activeTab,
    tokens,
    positions,
    collectibles,
    isTokensLoaded,
    isPositionsLoaded,
    isCollectiblesLoaded,
  ]);
};
