import { SwapRoute } from "@shared/api/types/backend-api";
import { SwapSource } from "popup/constants/swap";
import { swapQuoteProps, swapSourceProps } from "popup/metrics/swap";

describe("swapSourceProps", () => {
  it("tags where the swap was opened from", () => {
    expect(swapSourceProps(SwapSource.Home)).toEqual({ source: "home" });
    expect(swapSourceProps(SwapSource.Earn)).toEqual({ source: "earn" });
    expect(swapSourceProps(SwapSource.TokenDetails)).toEqual({
      source: "token_details",
    });
  });

  it("leaves the tag off when no host set one", () => {
    expect(swapSourceProps(null)).toEqual({});
    expect(swapSourceProps(undefined)).toEqual({});
  });
});

describe("swapQuoteProps", () => {
  const hop = (venue: string) => ({ venue, from: "XLM", to: "USDC:G" });
  const route = (source: string, paths: SwapRoute["paths"]): SwapRoute => ({
    source,
    fromAmount: "100",
    toAmount: "90",
    paths,
    fees: [],
  });

  it("leaves both properties off when no route is in hand", () => {
    expect(swapQuoteProps(null)).toEqual({});
    expect(swapQuoteProps(undefined)).toEqual({});
  });

  it("reports a classic route as quoted by classic on stellar-dex", () => {
    expect(
      swapQuoteProps(
        route("classic", [{ share: "1", hops: [hop("stellar-dex")] }]),
      ),
    ).toEqual({ quote_source: "classic", venues: ["stellar-dex"] });
  });

  it("lists each venue once, in first-seen order, across a split LI.FI route", () => {
    expect(
      swapQuoteProps(
        route("lifi", [
          { share: "0.6", hops: [hop("Aquarius"), hop("Soroswap")] },
          { share: "0.4", hops: [hop("XOXNO"), hop("Aquarius")] },
        ]),
      ),
    ).toEqual({
      quote_source: "lifi",
      venues: ["Aquarius", "Soroswap", "XOXNO"],
    });
  });

  it("tolerates null paths and hops, which the backend sends for a nil slice", () => {
    const nullHops = {
      share: "1",
      hops: null,
    } as unknown as SwapRoute["paths"][0];
    expect(
      swapQuoteProps(
        route("lifi", [{ share: "0.5", hops: [hop("Aquarius")] }, nullHops]),
      ),
    ).toEqual({ quote_source: "lifi", venues: ["Aquarius"] });
    expect(
      swapQuoteProps(route("lifi", null as unknown as SwapRoute["paths"])),
    ).toEqual({ quote_source: "lifi", venues: [] });
  });

  it("reports an empty venue list for a route with no hops", () => {
    expect(swapQuoteProps(route("lifi", []))).toEqual({
      quote_source: "lifi",
      venues: [],
    });
    expect(swapQuoteProps(route("lifi", [{ share: "1", hops: [] }]))).toEqual({
      quote_source: "lifi",
      venues: [],
    });
  });
});
