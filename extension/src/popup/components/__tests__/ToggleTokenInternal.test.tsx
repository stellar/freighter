import type { Mock, MockInstance } from "vitest";
import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";

import * as ApiInternal from "@shared/api/internal";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { ToggleTokenInternal } from "popup/components/manageAssets/ManageAssetRows/ToggleTokenInternal";
import { emitMetric } from "helpers/metrics";
import { Wrapper } from "popup/__testHelpers__";

const mockFetchBalances = vi.hoisted(() => vi.fn());

vi.mock("helpers/hooks/useGetBalances", () => ({
  useGetBalances: () => ({ fetchData: mockFetchBalances }),
}));

vi.mock("helpers/metrics", () => ({
  emitMetric: vi.fn(),
}));

// The global setup mocks `t` as the identity function, which would make the
// toast assertions below pass against a hard-coded "{{label}}". Interpolate
// here so they actually prove the token's name reaches the toast.
vi.mock("react-i18next", () => ({
  initReactI18next: { type: "3rdParty", init: vi.fn() },
  useTranslation: () => ({
    t: (str: string, opts?: Record<string, string>) =>
      Object.entries(opts || {}).reduce(
        (acc, [key, value]) => acc.replace(`{{${key}}}`, value),
        str,
      ),
  }),
}));

const CONTRACT = "CCXVDIGMR6WTXZQX2OEVD6YM6AYCYPXPQ7YYH6OZMRS7U6VD3AVHNGBJ";
const CANONICAL = `TOK:${CONTRACT}`;
const PUBLIC_KEY = "G123";

const renderSheet = ({
  isTrustlineActive,
  onCancel,
  onSuccess,
  name = "Test Token",
  code = "TOK",
}: {
  isTrustlineActive: boolean;
  onCancel: () => void;
  onSuccess: () => void;
  name?: string;
  code?: string;
}) =>
  render(
    <Wrapper state={{}} routes={["/"]}>
      <ToggleTokenInternal
        asset={{
          code,
          issuer: CONTRACT,
          image: null,
          isTrustlineActive,
          domain: null,
          contract: CONTRACT,
          name,
        }}
        networkDetails={TESTNET_NETWORK_DETAILS}
        publicKey={PUBLIC_KEY}
        onCancel={onCancel}
        onSuccess={onSuccess}
      />
    </Wrapper>,
  );

const emitMetricMock = emitMetric as Mock;
const metricCalls = (name: string) =>
  emitMetricMock.mock.calls.filter(([n]) => n === name).map(([, p]) => p);

const toastTitle = (spy: MockInstance) =>
  (spy.mock.calls[0][0] as () => React.ReactElement<{ title: string }>)().props
    .title;

describe("ToggleTokenInternal", () => {
  beforeEach(() => {
    mockFetchBalances.mockResolvedValue({ balances: {} });
    // Nothing hidden unless a test says otherwise, so the post-add cleanup
    // (clearHiddenAssetFlag) has nothing to write.
    vi.spyOn(ApiInternal, "getHiddenAssets").mockResolvedValue({
      hiddenAssets: {},
      error: "",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("leaves the flow open and toasts when the removal fails", async () => {
    // Regression: dispatch resolves for rejected thunks, so a failed removal
    // used to fall through to onSuccess and close Asset Details as if the
    // token were gone.
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(ApiInternal, "removeTokenId").mockRejectedValue(new Error("boom"));
    const toastSpy = vi
      .spyOn(toast, "custom")
      .mockImplementation(() => "toast-id");

    const onCancel = vi.fn();
    const onSuccess = vi.fn();
    renderSheet({ isTrustlineActive: true, onCancel, onSuccess });

    await userEvent.click(screen.getByText("Confirm"));

    await waitFor(() => {
      expect(toastSpy).toHaveBeenCalledTimes(1);
    });
    expect(toastTitle(toastSpy)).toBe("Unable to remove Test Token");
    expect(metricCalls("asset.operation_failed")).toEqual([
      {
        operation: "remove",
        reason_code: "unknown",
        asset_code: "TOK",
        asset_issuer: CONTRACT,
      },
    ]);
    expect(metricCalls("asset.removed")).toEqual([]);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    // The sheet is still mounted, so Confirm can be retried.
    expect(screen.getByText("Confirm")).toBeInTheDocument();
    expect(mockFetchBalances).not.toHaveBeenCalled();
  });

  it("closes the flow when the removal succeeds", async () => {
    vi.spyOn(ApiInternal, "removeTokenId").mockResolvedValue([]);
    const toastSpy = vi
      .spyOn(toast, "custom")
      .mockImplementation(() => "toast-id");

    const onCancel = vi.fn();
    const onSuccess = vi.fn();
    renderSheet({ isTrustlineActive: true, onCancel, onSuccess });

    await userEvent.click(screen.getByText("Confirm"));

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });
    expect(toastSpy).not.toHaveBeenCalled();
    expect(mockFetchBalances).toHaveBeenCalledTimes(1);
    expect(metricCalls("asset.removed")).toEqual([
      { asset_code: "TOK", asset_issuer: CONTRACT },
    ]);
    expect(metricCalls("asset.operation_failed")).toEqual([]);
  });

  it("names an unnamed contract token by its code, not its contract id", async () => {
    // Popular's records carry a code but no name.
    renderSheet({
      isTrustlineActive: false,
      onCancel: vi.fn(),
      onSuccess: vi.fn(),
      name: "",
    });

    expect(screen.getByTestId("ToggleToken__asset-code")).toHaveTextContent(
      /^TOK$/,
    );
  });

  it("reports a code-less token's add by its full contract id", async () => {
    vi.spyOn(ApiInternal, "addTokenId").mockResolvedValue({
      tokenIdList: [CONTRACT],
    } as any);
    const onSuccess = vi.fn();
    renderSheet({
      isTrustlineActive: false,
      onCancel: vi.fn(),
      onSuccess,
      name: "",
      code: "CCXV…NGBJ",
    });
    await userEvent.click(screen.getByText("Confirm"));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(metricCalls("asset.added")).toEqual([
      { asset_code: CONTRACT, asset_issuer: CONTRACT },
    ]);
  });

  it("leaves the flow open and toasts when the add fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(ApiInternal, "addTokenId").mockRejectedValue(new Error("boom"));
    const toastSpy = vi
      .spyOn(toast, "custom")
      .mockImplementation(() => "toast-id");

    const onCancel = vi.fn();
    const onSuccess = vi.fn();
    renderSheet({ isTrustlineActive: false, onCancel, onSuccess });

    await userEvent.click(screen.getByText("Confirm"));

    await waitFor(() => {
      expect(toastSpy).toHaveBeenCalledTimes(1);
    });
    expect(toastTitle(toastSpy)).toBe("Unable to add Test Token");
    expect(metricCalls("asset.operation_failed")).toEqual([
      {
        operation: "add",
        reason_code: "unknown",
        asset_code: "TOK",
        asset_issuer: CONTRACT,
      },
    ]);
    expect(metricCalls("asset.added")).toEqual([]);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(mockFetchBalances).not.toHaveBeenCalled();
  });

  it("clears a stored hidden flag once the token is added", async () => {
    vi.spyOn(ApiInternal, "addTokenId").mockResolvedValue({
      tokenIdList: [CONTRACT],
    } as any);
    vi.spyOn(ApiInternal, "getHiddenAssets").mockResolvedValue({
      hiddenAssets: { [CANONICAL]: "hidden" },
      error: "",
    });
    const changeVisibility = vi
      .spyOn(ApiInternal, "changeAssetVisibility")
      .mockResolvedValue({ hiddenAssets: {}, error: "" });

    const onSuccess = vi.fn();
    renderSheet({ isTrustlineActive: false, onCancel: vi.fn(), onSuccess });
    await userEvent.click(screen.getByText("Confirm"));

    await waitFor(() => expect(changeVisibility).toHaveBeenCalledTimes(1));
    expect(metricCalls("asset.added")).toEqual([
      { asset_code: "TOK", asset_issuer: CONTRACT },
    ]);
    expect(changeVisibility).toHaveBeenCalledWith({
      assetIssuer: CANONICAL,
      assetVisibility: "visible",
      activePublicKey: PUBLIC_KEY,
      network: TESTNET_NETWORK_DETAILS.network,
    });
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });

  it("clears a stored hidden flag once the token is removed", async () => {
    vi.spyOn(ApiInternal, "removeTokenId").mockResolvedValue([]);
    vi.spyOn(ApiInternal, "getHiddenAssets").mockResolvedValue({
      hiddenAssets: { [CANONICAL]: "hidden" },
      error: "",
    });
    const changeVisibility = vi
      .spyOn(ApiInternal, "changeAssetVisibility")
      .mockResolvedValue({ hiddenAssets: {}, error: "" });

    const onSuccess = vi.fn();
    renderSheet({ isTrustlineActive: true, onCancel: vi.fn(), onSuccess });
    await userEvent.click(screen.getByText("Confirm"));

    await waitFor(() => expect(changeVisibility).toHaveBeenCalledTimes(1));
    expect(changeVisibility).toHaveBeenCalledWith({
      assetIssuer: CANONICAL,
      assetVisibility: "visible",
      activePublicKey: PUBLIC_KEY,
      network: TESTNET_NETWORK_DETAILS.network,
    });
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });

  it("leaves the hidden flag alone when the add fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(ApiInternal, "addTokenId").mockRejectedValue(new Error("boom"));
    vi.spyOn(toast, "custom").mockImplementation(() => "toast-id");
    vi.spyOn(ApiInternal, "getHiddenAssets").mockResolvedValue({
      hiddenAssets: { [CANONICAL]: "hidden" },
      error: "",
    });
    const changeVisibility = vi
      .spyOn(ApiInternal, "changeAssetVisibility")
      .mockResolvedValue({ hiddenAssets: {}, error: "" });

    renderSheet({
      isTrustlineActive: false,
      onCancel: vi.fn(),
      onSuccess: vi.fn(),
    });
    await userEvent.click(screen.getByText("Confirm"));

    await waitFor(() => expect(ApiInternal.addTokenId).toHaveBeenCalled());
    // The failure toast marks the end of the confirm flow.
    await waitFor(() => expect(toast.custom).toHaveBeenCalled());
    expect(changeVisibility).not.toHaveBeenCalled();
  });
});
