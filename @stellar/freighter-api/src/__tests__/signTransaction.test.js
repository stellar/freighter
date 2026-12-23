import * as extensionMessaging from "@shared/api/helpers/extensionMessaging";
import * as ApiExternal from "@shared/api/external";

import { signTransaction } from "../signTransaction";

describe("signTransaction", () => {
  it("returns a transaction", async () => {
    const TEST_TRANSACTION = "AAA";
    vi.spyOn(extensionMessaging, "sendMessageToContentScript").mockReturnValue({
      signedTransaction: TEST_TRANSACTION,
      signerAddress: "baz",
    });
    vi.spyOn(ApiExternal, "requestAllowedStatus").mockImplementationOnce(
      () => ({
        isAllowed: true,
      }),
    );
    const transaction = await signTransaction();
    expect(transaction).toEqual({
      signedTxXdr: TEST_TRANSACTION,
      signerAddress: "baz",
    });
  });
  it("returns a generic error", async () => {
    vi.spyOn(extensionMessaging, "sendMessageToContentScript").mockReturnValue({
      apiError: "baz",
    });
    vi.spyOn(ApiExternal, "requestAllowedStatus").mockImplementationOnce(
      () => ({
        isAllowed: true,
      }),
    );
    const transaction = await signTransaction();

    expect(transaction).toEqual({
      signedTxXdr: "",
      signerAddress: "",
      error: "baz",
    });
  });
});
