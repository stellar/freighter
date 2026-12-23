import * as ApiInternal from "@shared/api/internal";
import { clearHiddenAssetFlag } from "popup/helpers/useHiddenAssets";

const CANONICAL =
  "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
const PUBLIC_KEY = "G1";
const NETWORK = "PUBLIC";

describe("clearHiddenAssetFlag", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("unhides an asset that is hidden", async () => {
    vi.spyOn(ApiInternal, "getHiddenAssets").mockResolvedValue({
      hiddenAssets: { [CANONICAL]: "hidden" },
      error: "",
    });
    const change = vi
      .spyOn(ApiInternal, "changeAssetVisibility")
      .mockResolvedValue({ hiddenAssets: {}, error: "" });

    await clearHiddenAssetFlag({
      canonicalAsset: CANONICAL,
      activePublicKey: PUBLIC_KEY,
      network: NETWORK,
    });

    expect(change).toHaveBeenCalledWith({
      assetIssuer: CANONICAL,
      assetVisibility: "visible",
      activePublicKey: PUBLIC_KEY,
      network: NETWORK,
    });
  });

  it("writes nothing when the asset is not hidden", async () => {
    vi.spyOn(ApiInternal, "getHiddenAssets").mockResolvedValue({
      hiddenAssets: { [CANONICAL]: "visible" },
      error: "",
    });
    const change = vi
      .spyOn(ApiInternal, "changeAssetVisibility")
      .mockResolvedValue({ hiddenAssets: {}, error: "" });

    await clearHiddenAssetFlag({
      canonicalAsset: CANONICAL,
      activePublicKey: PUBLIC_KEY,
      network: NETWORK,
    });

    expect(change).not.toHaveBeenCalled();
  });

  it("never throws when the background reports an error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(ApiInternal, "getHiddenAssets").mockResolvedValue({
      hiddenAssets: {},
      error: "boom",
    });

    await expect(
      clearHiddenAssetFlag({
        canonicalAsset: CANONICAL,
        activePublicKey: PUBLIC_KEY,
        network: NETWORK,
      }),
    ).resolves.toBeUndefined();
  });
});
