import type { Mock } from "vitest";
import { SERVICE_TYPES } from "@shared/constants/services";
import {
  EntryQueue,
  ResponseQueue,
  SignAuthEntryResponse,
  SignAuthEntryMessage,
} from "@shared/api/types/message-request";
import { signAuthEntry } from "../handlers/signAuthEntry";

const MOCK_PUBLIC_KEY =
  "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF";
const MOCK_SECRET = "SCZANGBA5YHTNYVVV3C7CAZMCLXPILHSE6PGYIGE2QHKDXUSUONTLHSK";

vi.mock("background/helpers/session", () => ({
  getEncryptedTemporaryData: vi.fn(),
}));

vi.mock("background/helpers/account", () => ({
  getNetworkDetails: vi.fn().mockResolvedValue({
    networkPassphrase: "Test SDF Network ; September 2015",
  }),
}));

vi.mock("@shared/helpers/stellar", () => {
  const signResult = Buffer.from("signed-entry");
  return {
    getSdk: vi.fn().mockReturnValue({
      Keypair: {
        fromSecret: () => ({
          publicKey: () =>
            "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF",
          sign: vi.fn().mockReturnValue(signResult),
        }),
      },
      hash: vi.fn().mockReturnValue(Buffer.from("hashed")),
    }),
  };
});

vi.mock("@sentry/browser", () => ({
  captureException: vi.fn(),
}));

const mockLocalStore = {
  getItem: vi.fn().mockResolvedValue("mock-key-id"),
  setItem: vi.fn(),
  remove: vi.fn(),
  clear: vi.fn(),
} as any;

const mockSessionStore = {} as any;

const makeAuthEntryData = (uuid: string) => ({
  authEntry: {
    entry: btoa("test-entry"),
    domain: "example.com",
    url: "https://example.com",
    uuid,
  } as any,
  uuid,
  createdAt: Date.now(),
});

describe("signAuthEntry handler", () => {
  let authEntryQueue: EntryQueue;
  let responseQueue: ResponseQueue<SignAuthEntryResponse>;
  let mockResponseFn: Mock;

  beforeEach(async () => {
    vi.clearAllMocks();
    authEntryQueue = [];
    responseQueue = [];
    mockResponseFn = vi.fn();

    const sessionModule = await import("background/helpers/session");
    vi.mocked(sessionModule.getEncryptedTemporaryData).mockResolvedValue(
      MOCK_SECRET,
    );
  });

  it("finds the correct auth entry by uuid and signs it", async () => {
    authEntryQueue.push(
      makeAuthEntryData("uuid-1"),
      makeAuthEntryData("uuid-2"),
      makeAuthEntryData("uuid-3"),
    );
    responseQueue.push({
      response: mockResponseFn,
      uuid: "uuid-2",
      createdAt: Date.now(),
    });

    const request: SignAuthEntryMessage = {
      type: SERVICE_TYPES.SIGN_AUTH_ENTRY,
      activePublicKey: MOCK_PUBLIC_KEY,
      uuid: "uuid-2",
    };

    await signAuthEntry({
      request,
      localStore: mockLocalStore,
      sessionStore: mockSessionStore,
      authEntryQueue,
      responseQueue,
    });

    expect(authEntryQueue).toHaveLength(2);
    expect(authEntryQueue.map((e) => e.uuid)).toEqual(["uuid-1", "uuid-3"]);
    expect(mockResponseFn).toHaveBeenCalled();
  });

  it("does not sign when uuid is not found in queue", async () => {
    authEntryQueue.push(makeAuthEntryData("uuid-1"));
    responseQueue.push({
      response: mockResponseFn,
      uuid: "uuid-1",
      createdAt: Date.now(),
    });

    const request: SignAuthEntryMessage = {
      type: SERVICE_TYPES.SIGN_AUTH_ENTRY,
      activePublicKey: MOCK_PUBLIC_KEY,
      uuid: "non-existent-uuid",
    };

    await signAuthEntry({
      request,
      localStore: mockLocalStore,
      sessionStore: mockSessionStore,
      authEntryQueue,
      responseQueue,
    });

    expect(authEntryQueue).toHaveLength(1);
    expect(mockResponseFn).not.toHaveBeenCalled();
    expect(responseQueue).toHaveLength(1);
  });

  it("returns error when uuid is undefined", async () => {
    authEntryQueue.push(makeAuthEntryData("uuid-1"));
    responseQueue.push({
      response: mockResponseFn,
      uuid: "uuid-1",
      createdAt: Date.now(),
    });

    const request = {
      type: SERVICE_TYPES.SIGN_AUTH_ENTRY,
      activePublicKey: MOCK_PUBLIC_KEY,
    } as SignAuthEntryMessage;

    const result = await signAuthEntry({
      request,
      localStore: mockLocalStore,
      sessionStore: mockSessionStore,
      authEntryQueue,
      responseQueue,
    });

    expect(result).toEqual({ error: "Transaction not found" });
    expect(authEntryQueue).toHaveLength(1);
  });

  it("removes only the matched item from a multi-item queue", async () => {
    authEntryQueue.push(
      makeAuthEntryData("aaa"),
      makeAuthEntryData("bbb"),
      makeAuthEntryData("ccc"),
    );
    responseQueue.push({
      response: mockResponseFn,
      uuid: "ccc",
      createdAt: Date.now(),
    });

    const request: SignAuthEntryMessage = {
      type: SERVICE_TYPES.SIGN_AUTH_ENTRY,
      activePublicKey: MOCK_PUBLIC_KEY,
      uuid: "ccc",
    };

    await signAuthEntry({
      request,
      localStore: mockLocalStore,
      sessionStore: mockSessionStore,
      authEntryQueue,
      responseQueue,
    });

    expect(authEntryQueue).toHaveLength(2);
    expect(authEntryQueue[0].uuid).toBe("aaa");
    expect(authEntryQueue[1].uuid).toBe("bbb");
  });

  it("returns session timeout error when no private key", async () => {
    const sessionModule = await import("background/helpers/session");
    vi.mocked(sessionModule.getEncryptedTemporaryData).mockResolvedValueOnce(
      "",
    );

    const request: SignAuthEntryMessage = {
      type: SERVICE_TYPES.SIGN_AUTH_ENTRY,
      activePublicKey: MOCK_PUBLIC_KEY,
      uuid: "uuid-1",
    };

    const result = await signAuthEntry({
      request,
      localStore: mockLocalStore,
      sessionStore: mockSessionStore,
      authEntryQueue,
      responseQueue,
    });

    expect(result).toEqual({ error: "Session timed out" });
  });
});
