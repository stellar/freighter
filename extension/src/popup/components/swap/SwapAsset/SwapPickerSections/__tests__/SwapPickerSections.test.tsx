import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

import { SwapPickerSections } from "../index";

vi.mock("react-i18next", () => ({
  initReactI18next: { type: "3rdParty", init: vi.fn() },
  useTranslation: () => ({
    t: (key: string, opts?: { term?: string }) =>
      opts?.term ? key.replace("{{term}}", opts.term) : key,
  }),
}));

// Stub BalanceRow and AssetListRow to simple markers so tests assert section
// structure without depending on row internals.
vi.mock("popup/components/BalanceRow", () => ({
  BalanceRow: ({
    code,
    hasDivider,
  }: {
    code: string;
    hasDivider?: boolean;
  }) => <div data-testid={`row-${code}`} data-divider={String(!!hasDivider)} />,
}));

vi.mock("popup/components/AssetListRow", () => ({
  AssetListRow: ({
    code,
    domain,
    rightElement,
  }: {
    code: string;
    domain?: string | null;
    rightElement?: React.ReactNode;
  }) => (
    <div data-testid={`row-${code}`} data-domain={domain ?? ""}>
      {rightElement}
    </div>
  ),
}));

const rec = (code: string, isHeld = false) => ({
  canonical: `${code}:G123`,
  code,
  issuer: "G123",
  domain: "example.org",
  image: "",
  isHeld,
  isContract: false,
  requiresTrustline: false,
});

const emptyResult = {
  yourTokens: [],
  popular: [],
  verified: [],
  unverified: [],
  isFallback: false,
  isNewAccount: false,
};

const baseProps = {
  onClickAsset: vi.fn(),
  stellarExpertUrl: "https://stellar.expert/explorer/public",
};

describe("SwapPickerSections", () => {
  it("subtitles a classic token with its home domain, a contract token with its shortened contract ID", () => {
    const contract = "CBI7UCH5KGSVQRO5H4SUCZUTZABCITZLRHQQZTWL2TK4RZ72TAR6IHRV";
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm="t"
        result={{
          ...emptyResult,
          unverified: [
            rec("USDC"),
            {
              ...rec("TKN"),
              canonical: `TKN:${contract}`,
              issuer: contract,
              domain: "lookalike.org",
              isContract: true,
            },
          ],
        }}
      />,
    );

    expect(screen.getByTestId("row-USDC")).toHaveAttribute(
      "data-domain",
      "example.org",
    );
    expect(screen.getByTestId("row-TKN")).toHaveAttribute(
      "data-domain",
      "CBI7…IHRV",
    );
  });

  it("idle: renders Your tokens then Popular sections in order", () => {
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm=""
        result={{
          ...emptyResult,
          yourTokens: [rec("USDC", true)],
          popular: [rec("AQUA")],
        }}
      />,
    );

    const headers = screen.getAllByTestId(/^swap-section-/);
    expect(headers[0]).toHaveAttribute(
      "data-testid",
      "swap-section-your-tokens",
    );
    expect(headers[1]).toHaveAttribute("data-testid", "swap-section-popular");
    expect(screen.getByTestId("row-USDC")).toBeInTheDocument();
    expect(screen.getByTestId("row-AQUA")).toBeInTheDocument();
  });

  it("new account: renders Popular only (no Your tokens header)", () => {
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm=""
        result={{ ...emptyResult, isNewAccount: true, popular: [rec("AQUA")] }}
      />,
    );

    expect(screen.queryByTestId("swap-section-your-tokens")).toBeNull();
    expect(screen.getByTestId("swap-section-popular")).toBeInTheDocument();
  });

  it("search active: renders Verified + Unverified with (i) info icons", () => {
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm="aq"
        result={{
          ...emptyResult,
          verified: [rec("AQUA")],
          unverified: [rec("SCAM")],
        }}
      />,
    );

    expect(
      screen.getByTestId("swap-section-verified-info"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("swap-section-unverified-info"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("swap-section-verified-info"));
    expect(screen.getByTestId("verified-token-info-sheet")).toBeInTheDocument();
  });

  it("generic empty state shows the search term", () => {
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm="zzz"
        result={emptyResult}
      />,
    );

    expect(screen.getByTestId("swap-picker-empty")).toHaveTextContent(
      "No tokens match zzz",
    );
  });

  it("shows the generic empty state for a pasted contract id with no matches", () => {
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm="CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA"
        result={emptyResult}
      />,
    );

    expect(screen.getByTestId("swap-picker-empty")).toBeInTheDocument();
  });

  it("renders the soft fallback notice on an outage when discovery is supported", () => {
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm=""
        isDiscoverySupported
        result={{
          ...emptyResult,
          isFallback: true,
          yourTokens: [rec("USDC", true)],
        }}
      />,
    );

    expect(
      screen.getByTestId("swap-picker-fallback-notice"),
    ).toBeInTheDocument();
  });

  it("hides the fallback notice on a network without discovery (no warning)", () => {
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm=""
        result={{
          ...emptyResult,
          isFallback: true,
          yourTokens: [rec("USDC", true)],
        }}
      />,
    );

    expect(screen.queryByTestId("swap-picker-fallback-notice")).toBeNull();
  });

  it("keeps held Your tokens visible but excludes hiddenAssets from discover sections", () => {
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm=""
        hiddenAssets={["XLM:G123", "AQUA:G123"]}
        result={{
          ...emptyResult,
          yourTokens: [rec("XLM", true), rec("USDC", true)],
          popular: [rec("AQUA"), rec("DOGET")],
        }}
      />,
    );

    // "Your tokens" is never filtered — the held XLM stays visible even though
    // it is the hidden (already-selected) source asset.
    expect(screen.getByTestId("row-XLM")).toBeInTheDocument();
    expect(screen.getByTestId("row-USDC")).toBeInTheDocument();
    // Discover sections still drop hidden assets (AQUA) but keep the rest.
    expect(screen.queryByTestId("row-AQUA")).toBeNull();
    expect(screen.getByTestId("row-DOGET")).toBeInTheDocument();
  });

  it("excludes a hidden contract token by its contract, whatever code the row carries", () => {
    const contract = "CAZXEHTSQATVQVWDPWWDTFSY6CM764JD4MZ6HUVPO3QKS64QEEP4KJH7";
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm=""
        hiddenAssets={[`SYM:${contract}`]}
        result={{
          ...emptyResult,
          popular: [
            {
              ...rec("ABC"),
              canonical: `ABC:${contract}`,
              issuer: contract,
              isContract: true,
            },
            rec("DOGET"),
          ],
        }}
      />,
    );

    expect(screen.queryByTestId("row-ABC")).toBeNull();
    expect(screen.getByTestId("row-DOGET")).toBeInTheDocument();
  });

  it("divides Your tokens rows like Home's list, with no line after the last", () => {
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm=""
        result={{
          ...emptyResult,
          yourTokens: [rec("XLM", true), rec("USDC", true), rec("EURC", true)],
        }}
      />,
    );

    expect(screen.getByTestId("row-XLM")).toHaveAttribute(
      "data-divider",
      "true",
    );
    expect(screen.getByTestId("row-USDC")).toHaveAttribute(
      "data-divider",
      "true",
    );
    expect(screen.getByTestId("row-EURC")).toHaveAttribute(
      "data-divider",
      "false",
    );
  });

  it("idle + new account + no popular: renders nothing (no generic empty state)", () => {
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm=""
        result={{
          ...emptyResult,
          isNewAccount: true,
          popular: [],
        }}
      />,
    );

    expect(screen.queryByTestId("swap-picker-empty")).toBeNull();
    expect(screen.queryByTestId(/^swap-section-/)).toBeNull();
  });

  it("View details on a Popular row calls onViewDetails with that record", () => {
    const onViewDetails = vi.fn();
    const aqua = rec("AQUA");
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm=""
        onViewDetails={onViewDetails}
        result={{ ...emptyResult, popular: [aqua] }}
      />,
    );

    // The info button replaces the row's menu.
    expect(screen.queryByTestId("SwapTokenRow-AQUA-menu")).toBeNull();
    fireEvent.click(screen.getByTestId("SwapTokenRow-AQUA-view-details"));

    expect(onViewDetails).toHaveBeenCalledWith(aqua, "popular");
  });

  it("View details on a Your tokens row calls onViewDetails with that record", () => {
    const onViewDetails = vi.fn();
    const usdc = rec("USDC", true);
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm=""
        onViewDetails={onViewDetails}
        result={{ ...emptyResult, yourTokens: [usdc] }}
      />,
    );

    fireEvent.click(screen.getByTestId("SwapTokenRow-USDC-view-details"));

    expect(onViewDetails).toHaveBeenCalledWith(usdc, "balances");
  });

  it("a Your tokens row matched by a search reports the search section", () => {
    const onViewDetails = vi.fn();
    const usdc = rec("USDC", true);
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm="US"
        onViewDetails={onViewDetails}
        result={{ ...emptyResult, yourTokens: [usdc] }}
      />,
    );

    fireEvent.click(screen.getByTestId("SwapTokenRow-USDC-view-details"));

    expect(onViewDetails).toHaveBeenCalledWith(usdc, "search");
  });

  it("without onViewDetails, held rows have no info button and discover rows keep the menu", () => {
    render(
      <SwapPickerSections
        {...baseProps}
        searchTerm=""
        result={{
          ...emptyResult,
          yourTokens: [rec("USDC", true)],
          popular: [rec("AQUA")],
        }}
      />,
    );

    expect(screen.queryByTestId("SwapTokenRow-USDC-view-details")).toBeNull();
    expect(screen.queryByTestId("SwapTokenRow-AQUA-view-details")).toBeNull();
    expect(screen.getByTestId("SwapTokenRow-AQUA-menu")).toBeInTheDocument();
  });
});
