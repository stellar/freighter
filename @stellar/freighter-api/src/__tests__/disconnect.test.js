import * as extensionMessaging from "@shared/api/helpers/extensionMessaging";
import { disconnect } from "../disconnect";

describe("disconnect", () => {
  it("returns an empty object on success", async () => {
    vi.spyOn(extensionMessaging, "sendMessageToContentScript").mockReturnValue(
      {},
    );
    const res = await disconnect();
    expect(res).toEqual({});
  });
  it("returns an error", async () => {
    vi.spyOn(extensionMessaging, "sendMessageToContentScript").mockReturnValue({
      apiError: "error",
    });
    const res = await disconnect();
    expect(res).toEqual({ error: "error" });
  });
  it("returns an internal error when the extension can't be reached", async () => {
    vi.spyOn(extensionMessaging, "sendMessageToContentScript").mockReturnValue({
      error: "Unable to send message to extension",
    });
    const res = await disconnect();
    expect(res).toEqual({
      error: extensionMessaging.FreighterApiInternalError,
    });
  });
});
