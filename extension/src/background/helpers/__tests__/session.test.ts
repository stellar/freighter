import type { MockedFunction } from "vitest";
import {
  deriveKeyFromString,
  encryptHashString,
  decryptHashString,
  SessionTimer,
  SESSION_ALARM_NAME,
} from "../session";
import browser from "webextension-polyfill";
import {
  AUTO_LOCK_TIMEOUT_MINUTES_ID,
  TEMPORARY_STORE_ID,
} from "constants/localStorageTypes";
import { DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES } from "@shared/constants/autoLock";
import { buildHasPrivateKeySelector } from "background/ducks/session";
import { getIsHardwareWalletActive } from "background/helpers/account";

vi.mock("background/helpers/account", () => ({
  getIsHardwareWalletActive: vi.fn(),
}));

describe("session", () => {
  it("should be able to encrypt and decrypt a string", async () => {
    const password = "password";
    const privateKey = "privateKey";

    const { key } = await deriveKeyFromString(password);

    const encryptedPrivateKey = await encryptHashString({
      str: privateKey,
      keyObject: { key },
    });

    const decryptedPrivateKey = await decryptHashString({
      hash: encryptedPrivateKey,
      keyObject: { key },
    });

    expect(decryptedPrivateKey).toEqual(privateKey);
  });
  it("should be able to encrypt and decrypt a very long string with different characters", async () => {
    const password =
      "passwordpasswordpasswordpasswordpasswordpassworw21w1w1@@@@dpasswordpasswordpasswordpcxassad@@@@asswordpasswordpasswordpasswordpassword";
    const privateKey = "privateKeyprivateKeyprivateKeyprivateKey";

    const { key } = await deriveKeyFromString(password);

    const encryptedPrivateKey = await encryptHashString({
      str: privateKey,
      keyObject: { key },
    });

    const decryptedPrivateKey = await decryptHashString({
      hash: encryptedPrivateKey,
      keyObject: { key },
    });

    expect(decryptedPrivateKey).toEqual(privateKey);
  });
  it("should be able to encrypt and decrypt an empty string", async () => {
    const password = "";
    const privateKey = "";

    const { key } = await deriveKeyFromString(password);

    const encryptedPrivateKey = await encryptHashString({
      str: privateKey,
      keyObject: { key },
    });

    const decryptedPrivateKey = await decryptHashString({
      hash: encryptedPrivateKey,
      keyObject: { key },
    });

    expect(decryptedPrivateKey).toEqual(privateKey);
  });
  it("should produce different ciphertexts for the same plaintext", async () => {
    const password = "password";
    const privateKey = "privateKey";

    const { key } = await deriveKeyFromString(password);

    const encrypted1 = await encryptHashString({
      str: privateKey,
      keyObject: { key },
    });

    const encrypted2 = await encryptHashString({
      str: privateKey,
      keyObject: { key },
    });

    const bytes1 = new Uint8Array(encrypted1);
    const bytes2 = new Uint8Array(encrypted2);
    const areEqual =
      bytes1.length === bytes2.length &&
      bytes1.every((val, i) => val === bytes2[i]);

    expect(areEqual).toBe(false);
  });
});

describe("SessionTimer", () => {
  const createMock = vi.fn().mockResolvedValue(undefined);
  const clearMock = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    createMock.mockClear();
    clearMock.mockClear();
    (browser as any).alarms = { create: createMock, clear: clearMock };
  });

  const makeLocalStore = (stored: unknown) =>
    ({
      getItem: vi.fn().mockImplementation((key: string) => {
        if (key === AUTO_LOCK_TIMEOUT_MINUTES_ID)
          return Promise.resolve(stored);
        return Promise.resolve(null);
      }),
      setItem: vi.fn(),
      remove: vi.fn(),
    }) as any;

  it("resetSession arms the alarm using the stored timeout", async () => {
    const timer = new SessionTimer(makeLocalStore(30));
    await timer.resetSession();
    expect(createMock).toHaveBeenCalledWith(SESSION_ALARM_NAME, {
      delayInMinutes: 30,
    });
  });

  it("startSession is an alias for resetSession", async () => {
    const timer = new SessionTimer(makeLocalStore(5));
    await timer.startSession();
    expect(createMock).toHaveBeenCalledWith(SESSION_ALARM_NAME, {
      delayInMinutes: 5,
    });
  });

  it("falls back to the default when no timeout is persisted", async () => {
    const timer = new SessionTimer(makeLocalStore(null));
    await timer.resetSession();
    expect(createMock).toHaveBeenCalledWith(SESSION_ALARM_NAME, {
      delayInMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
    });
  });

  it("falls back to the default when the persisted value is invalid", async () => {
    const timer = new SessionTimer(makeLocalStore(7));
    await timer.resetSession();
    expect(createMock).toHaveBeenCalledWith(SESSION_ALARM_NAME, {
      delayInMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
    });
  });

  it("re-reads the persisted timeout on every reset", async () => {
    const localStore = {
      getItem: vi.fn().mockResolvedValueOnce(15).mockResolvedValueOnce(60),
      setItem: vi.fn(),
      remove: vi.fn(),
    } as any;
    const timer = new SessionTimer(localStore);
    await timer.resetSession();
    await timer.resetSession();
    expect(createMock).toHaveBeenNthCalledWith(1, SESSION_ALARM_NAME, {
      delayInMinutes: 15,
    });
    expect(createMock).toHaveBeenNthCalledWith(2, SESSION_ALARM_NAME, {
      delayInMinutes: 60,
    });
  });

  it("stopSession clears the alarm", async () => {
    const timer = new SessionTimer(makeLocalStore(15));
    await timer.stopSession();
    expect(clearMock).toHaveBeenCalledWith(SESSION_ALARM_NAME);
  });
});

describe("buildHasPrivateKeySelector", () => {
  const mockGetIsHardwareWalletActive =
    getIsHardwareWalletActive as MockedFunction<
      typeof getIsHardwareWalletActive
    >;

  beforeEach(() => {
    mockGetIsHardwareWalletActive.mockResolvedValue(false);
  });

  it("returns true when the hash key exists and the temporary store is populated", async () => {
    const selector = buildHasPrivateKeySelector({
      getItem: vi.fn().mockImplementation((key: string) => {
        if (key === TEMPORARY_STORE_ID) {
          return Promise.resolve({ "key-id-0": "encrypted-blob" });
        }
        return Promise.resolve(null);
      }),
    } as any);

    await expect(
      selector({ session: { hashKey: { key: "hash-key" } } } as any),
    ).resolves.toBe(true);
  });

  it("returns false when the hash key exists but the temporary store is empty", async () => {
    const selector = buildHasPrivateKeySelector({
      getItem: vi.fn().mockResolvedValue({}),
    } as any);

    await expect(
      selector({ session: { hashKey: { key: "hash-key" } } } as any),
    ).resolves.toBe(false);
  });

  it("returns true for unlocked hardware-wallet sessions", async () => {
    mockGetIsHardwareWalletActive.mockResolvedValue(true);
    const selector = buildHasPrivateKeySelector({
      getItem: vi.fn().mockResolvedValue(null),
    } as any);

    await expect(
      selector({
        session: { isHardwareWalletLocked: false, publicKey: "G-HW-KEY" },
      } as any),
    ).resolves.toBe(true);
  });

  it("returns false for idle-locked hardware-wallet sessions", async () => {
    mockGetIsHardwareWalletActive.mockResolvedValue(true);
    const selector = buildHasPrivateKeySelector({
      getItem: vi.fn().mockResolvedValue(null),
    } as any);

    await expect(
      selector({
        session: { isHardwareWalletLocked: true, publicKey: "G-HW-KEY" },
      } as any),
    ).resolves.toBe(false);
  });

  // The browser wipes `storage.session` on restart and on extension
  // reload/update. The rehydrated session has no public key and
  // `isHardwareWalletLocked` falls back to `false`. That empty session
  // must read as locked, or the unlock screen never navigates away.
  it("returns false for a wiped hardware-wallet session with no public key", async () => {
    mockGetIsHardwareWalletActive.mockResolvedValue(true);
    const selector = buildHasPrivateKeySelector({
      getItem: vi.fn().mockResolvedValue(null),
    } as any);

    await expect(
      selector({
        session: {
          publicKey: "",
          hashKey: { key: "" },
          allAccounts: [],
          isHardwareWalletLocked: false,
        },
      } as any),
    ).resolves.toBe(false);
  });
});
