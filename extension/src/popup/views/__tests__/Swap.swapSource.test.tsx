import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { useSelector } from "react-redux";

import { APPLICATION_STATE as ApplicationState } from "@shared/constants/applicationState";
import {
  TESTNET_NETWORK_DETAILS,
  DEFAULT_NETWORKS,
} from "@shared/constants/stellar";
import { ROUTES } from "popup/constants/routes";
import { SwapSource } from "popup/constants/swap";
import {
  initialState as transactionSubmissionInitialState,
  transactionDataSelector,
} from "popup/ducks/transactionSubmission";
import { Swap } from "popup/views/Swap";

import { Wrapper, mockAccounts } from "../../__testHelpers__";

const publicKey = "GCXRLIZUQNZ3YYJDGX6Z445P7FG5WXT7UILBO5CFIYYM7Z7YTIOELC6O";

/** `swapSource` has no UI — it rides on `swap.completed` at submit time. */
const SwapSourceProbe = () => {
  const { swapSource } = useSelector(transactionDataSelector);
  return <div data-testid="swap-source-probe">{swapSource ?? "none"}</div>;
};

const SwapPromoBannerProbe = () => {
  const { swapPromoBanner } = useSelector(transactionDataSelector);
  return (
    <div data-testid="swap-promo-banner-probe">
      {swapPromoBanner
        ? `${swapPromoBanner.bannerId}/${swapPromoBanner.ctaId}`
        : "none"}
    </div>
  );
};

const renderSwap = (
  search: string,
  preloadedSource: SwapSource | null = null,
) =>
  render(
    <Wrapper
      routes={[`${ROUTES.swap}${search}`]}
      state={{
        auth: {
          error: null,
          applicationState: ApplicationState.PASSWORD_CREATED,
          publicKey,
          allAccounts: mockAccounts,
          hasPrivateKey: true,
        },
        settings: {
          networkDetails: TESTNET_NETWORK_DETAILS,
          networksList: DEFAULT_NETWORKS,
        },
        transactionSubmission: {
          ...transactionSubmissionInitialState,
          transactionData: {
            ...transactionSubmissionInitialState.transactionData,
            swapSource: preloadedSource,
          },
        },
      }}
    >
      <Swap />
      <SwapSourceProbe />
      <SwapPromoBannerProbe />
    </Wrapper>,
  );

describe("Swap — ?source= to swapSource", () => {
  it("records a whitelisted source", async () => {
    renderSwap(`?source=${SwapSource.TokenDetails}`);
    await waitFor(() =>
      expect(screen.getByTestId("swap-source-probe")).toHaveTextContent(
        SwapSource.TokenDetails,
      ),
    );
  });

  it("records Home when there is no source param", async () => {
    renderSwap("");
    await waitFor(() =>
      expect(screen.getByTestId("swap-source-probe")).toHaveTextContent(
        SwapSource.Home,
      ),
    );
  });

  it("treats a source outside the whitelist as Home, over a stale one", async () => {
    renderSwap("?source=token_details_evil", SwapSource.TokenDetails);
    await waitFor(() =>
      expect(screen.getByTestId("swap-source-probe")).toHaveTextContent(
        SwapSource.Home,
      ),
    );
  });

  it("records the banner and button a promo banner swap came from", async () => {
    renderSwap("?source=promo_banner&banner_id=ethena&cta_id=swap_usde");
    await waitFor(() =>
      expect(screen.getByTestId("swap-source-probe")).toHaveTextContent(
        SwapSource.PromoBanner,
      ),
    );
    expect(screen.getByTestId("swap-promo-banner-probe")).toHaveTextContent(
      "ethena/swap_usde",
    );
  });

  it("drops banner ids that are not ids, or that come with another source", async () => {
    const { unmount } = renderSwap(
      "?source=promo_banner&banner_id=Not%20An%20Id&cta_id=swap_usde",
    );
    await waitFor(() =>
      expect(screen.getByTestId("swap-source-probe")).toHaveTextContent(
        SwapSource.PromoBanner,
      ),
    );
    expect(screen.getByTestId("swap-promo-banner-probe")).toHaveTextContent(
      "none",
    );
    unmount();

    renderSwap("?banner_id=ethena&cta_id=swap_usde");
    await waitFor(() =>
      expect(screen.getByTestId("swap-source-probe")).toHaveTextContent(
        SwapSource.Home,
      ),
    );
    expect(screen.getByTestId("swap-promo-banner-probe")).toHaveTextContent(
      "none",
    );
  });
});
