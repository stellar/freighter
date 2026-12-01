import { sessionSlice } from "background/ducks/session";
import { popupMessageListener } from "background/messageListener/popupMessageListener";
import { SERVICE_TYPES } from "@shared/constants/services";
import { RecoverAccountMessage } from "@shared/api/types/message-request";
import {
  mockDataStorage,
  mockSessionStore,
  mockKeyManager,
  mockStorageApi,
  MockBrowserAlarm,
} from "background/messageListener/helpers/test-helpers";
import { AUTH_KEYPAIR_VECTORS } from "@shared/api/helpers/authKeypairVectors";
import { SecretSourceType } from "@shared/api/types";
import { getMnemonics } from "background/helpers/session";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import {
  APPLICATION_ID,
  ETHENA_LAUNCH_PROMO_STATUS_ID,
  KEY_DERIVATION_NUMBER_ID,
} from "constants/localStorageTypes";
import { ETHENA_LAUNCH_PROMO_STATUS } from "constants/ethenaLaunchPromo";
import {
  getPinnedSourceId,
  getSecretSources,
  setPinnedSourceId,
} from "background/helpers/secret-sources";

// A real BIP39 phrase: the handler derives the phrase's source id from it.
const VECTOR = AUTH_KEYPAIR_VECTORS[0];

// The linker is fire-and-forget: a real pass outlives the test that started it
// and writes the pin into the next test's storage. link-sources.test.ts covers
// it; here only the trigger matters.
jest.mock("background/helpers/link-sources", () => ({
  linkWalletSources: jest.fn().mockResolvedValue(undefined),
}));

// Distinct keys per derivation index, so the recovery preload loop stores a
// separate account for each one rather than collapsing into a single entry.
jest.mock("stellar-hd-wallet", () => ({
  generateMnemonic: () => "unused",
  fromMnemonic: () => ({
    getPublicKey: (index: number) => `pubKey${index}`,
    getSecret: (index: number) => `secret${index}`,
  }),
}));

const testAlarm = new MockBrowserAlarm(() => {});

// A web page relayed by the content script, as dev builds allow.
const WEB_PAGE_SENDER = { tab: { id: 1 }, url: "https://example.com" };

const recover = (isOverwritingAccount = false, sender: object = {}) =>
  popupMessageListener(
    {
      type: SERVICE_TYPES.RECOVER_ACCOUNT,
      password: "test",
      recoverMnemonic: VECTOR.mnemonic,
      isOverwritingAccount,
    } as RecoverAccountMessage,
    mockSessionStore,
    mockDataStorage,
    mockKeyManager,
    testAlarm as any,
    sender as any,
  );

describe("Recover account message listener", () => {
  // Each recovery stores one keystore per funded index through Scrypt, and
  // one case recovers twice; under a full parallel run that outlasts the
  // 5 s default, as the sibling suites already allow for.
  jest.setTimeout(60_000);

  beforeEach(async () => {
    await mockStorageApi.clear();
    mockSessionStore.dispatch(sessionSlice.actions.reset());

    // Every derived key looks funded on Mainnet, so the preload loop stores
    // all of them — the case where the bug was visible.
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ account_id: "funded" }),
      }),
    ) as unknown as typeof fetch;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    APPLICATION_STATE.PASSWORD_CREATED,
    APPLICATION_STATE.MNEMONIC_PHRASE_FAILED,
  ])(
    "marks the wallet onboarded over an abandoned create (%s)",
    async (state) => {
      await mockDataStorage.setItem(APPLICATION_ID, state);

      const res = (await recover()) as { applicationState: string };

      expect(res.applicationState).toBe(
        APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
      );
      expect(await mockDataStorage.getItem(APPLICATION_ID)).toBe(
        APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
      );
    },
  );

  // Regression: the preload loop used to store derivation indices 1..n with
  // `imported: true`, so recovering a phrase with several funded accounts
  // tagged every account but the first as "Imported" in the wallets list.
  // They are derived from the recovery phrase, exactly like the ones
  // `addAccount` creates — "Imported" belongs only to secret-key imports.
  it("does not mark phrase-derived accounts as imported", async () => {
    await recover();

    const { session } = mockSessionStore.getState();
    const allAccounts = session.allAccounts ?? [];

    expect(allAccounts.length).toBeGreaterThan(1);
    expect(allAccounts.every((account) => account.imported === false)).toBe(
      true,
    );
  });

  it("registers the recovered phrase once despite the preloaded accounts", async () => {
    await recover();

    const { session } = mockSessionStore.getState();
    expect((session.allAccounts ?? []).length).toBeGreaterThan(1);
    expect(await getSecretSources({ localStore: mockDataStorage })).toEqual({
      [VECTOR.userId]: {
        id: VECTOR.userId,
        type: SecretSourceType.PHRASE,
        label: "Seed Phrase 1",
        createdAt: expect.any(Number),
      },
    });
    expect(
      await getMnemonics({
        sessionStore: mockSessionStore,
        localStore: mockDataStorage,
      }),
    ).toEqual({ [VECTOR.userId]: VECTOR.mnemonic });
  });

  it("recovering over an existing wallet leaves one record, pinned to the recovered phrase", async () => {
    await recover();
    // A pin the old wallet held that the new phrase does not derive.
    await setPinnedSourceId({
      localStore: mockDataStorage,
      sourceId: "f".repeat(64),
    });

    await recover(true);

    const sources = await getSecretSources({ localStore: mockDataStorage });
    expect(Object.values(sources).map((s) => s.label)).toEqual([
      "Seed Phrase 1",
    ]);
    expect(await getPinnedSourceId({ localStore: mockDataStorage })).toBe(
      VECTOR.userId,
    );
  });

  it("refuses a web page and leaves the wallet untouched", async () => {
    await recover();
    const before = await mockStorageApi.get(null);

    const res = await recover(true, WEB_PAGE_SENDER);

    expect(res).toEqual({ error: "Unauthorized" });
    expect(await mockStorageApi.get(null)).toEqual(before);
  });

  it("gives up on a stalled funded lookup and still recovers index 0", async () => {
    // Every lookup stalls until its signal aborts; abort them at once instead
    // of waiting out the real timeout.
    jest
      .spyOn(AbortSignal, "timeout")
      .mockImplementation(() => AbortSignal.abort());
    global.fetch = jest.fn(
      (_url: string, init?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          if (init?.signal?.aborted) reject(init.signal.reason);
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason),
          );
        }),
    ) as unknown as typeof fetch;

    const res = await recover();

    expect((res as { error?: string }).error).toBeFalsy();
    const { session } = mockSessionStore.getState();
    expect(session.allAccounts?.map(({ publicKey }) => publicKey)).toEqual([
      "pubKey0",
    ]);
    expect(
      (global.fetch as jest.Mock).mock.calls.every(
        ([, init]) => init?.signal instanceof AbortSignal,
      ),
    ).toBe(true);
  });
  // Recovery is onboarding (also the "forgot password" path), so it isn't
  // followed by the one-time launch promo either.
  it("doesn't owe a recovered wallet the Ethena launch promo", async () => {
    await mockDataStorage.setItem(
      ETHENA_LAUNCH_PROMO_STATUS_ID,
      ETHENA_LAUNCH_PROMO_STATUS.PENDING,
    );
    await mockDataStorage.setItem(KEY_DERIVATION_NUMBER_ID, "42");

    await recover();

    expect(await mockDataStorage.getItem(ETHENA_LAUNCH_PROMO_STATUS_ID)).toBe(
      ETHENA_LAUNCH_PROMO_STATUS.SEEN,
    );
    expect(await mockDataStorage.getItem(KEY_DERIVATION_NUMBER_ID)).toBe("0");
  });
});
