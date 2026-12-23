import * as extensionMessaging from "@shared/api/helpers/extensionMessaging";
import * as ApiExternal from "@shared/api/external";
import { signMessage } from "../signMessage";

describe("signMessage", () => {
  it("returns a signed message", async () => {
    const TEST_BLOB = { signedBlob: "foo", signerAddress: "bar" };
    vi.spyOn(
      extensionMessaging,
      "sendMessageToContentScript",
    ).mockImplementationOnce(() => TEST_BLOB);
    vi.spyOn(ApiExternal, "requestAllowedStatus").mockImplementationOnce(
      () => ({
        isAllowed: true,
      }),
    );
    const blob = await signMessage();
    expect(blob).toEqual({ signedMessage: "foo", signerAddress: "bar" });
  });

  it("returns a generic error", async () => {
    vi.spyOn(
      extensionMessaging,
      "sendMessageToContentScript",
    ).mockImplementationOnce(() => ({
      apiError: "error",
    }));
    vi.spyOn(ApiExternal, "requestAllowedStatus").mockImplementationOnce(
      () => ({
        isAllowed: true,
      }),
    );
    const msg = await signMessage();
    expect(msg).toEqual({
      signedMessage: null,
      signerAddress: "",
      error: "error",
    });
  });
});
