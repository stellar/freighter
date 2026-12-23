import { importHardwareWallet } from "../handlers/importHardwareWallet";

const mockStoreHardwareWalletAccount = vi.fn().mockResolvedValue(undefined);
const mockGetBipPath = vi.hoisted(() =>
  vi.fn().mockResolvedValue("m/44'/148'/0'"),
);

vi.mock("../helpers/store-hardware-wallet", () => ({
  storeHardwareWalletAccount: (...args: unknown[]) =>
    mockStoreHardwareWalletAccount(...args),
}));

vi.mock("background/helpers/account", () => ({
  getBipPath: (...args: unknown[]) => mockGetBipPath(...args),
  getIsHardwareWalletActive: vi.fn().mockResolvedValue(true),
}));

describe("importHardwareWallet handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Regression: HW-only imports flip the session into the "HW-active"
  // state where `buildHasPrivateKeySelector` reports the wallet as
  // unlocked, but the handler previously did not arm the idle
  // auto-lock alarm. HW-only sessions imported via this path had no
  // auto-lock at all, contradicting the PR's stated security goal.
  it("arms the idle auto-lock alarm after storing the HW account", async () => {
    const sessionStore = {
      dispatch: vi.fn(),
      getState: vi.fn().mockReturnValue({
        session: {
          publicKey: "GBHW",
          allAccounts: [],
          isHardwareWalletLocked: false,
        },
      }),
    } as any;
    const localStore = {
      getItem: vi.fn().mockResolvedValue("hw:GBHW"),
    } as any;
    const sessionTimer = {
      startSession: vi.fn().mockResolvedValue(undefined),
    } as any;

    await importHardwareWallet({
      request: {
        publicKey: "GBHW",
        hardwareWalletType: "Ledger",
        bipPath: "m/44'/148'/0'",
      } as any,
      sessionStore,
      localStore,
      sessionTimer,
    });

    expect(mockStoreHardwareWalletAccount).toHaveBeenCalledTimes(1);
    expect(sessionTimer.startSession).toHaveBeenCalledTimes(1);
    // Account is stored before the timer arms so the alarm fires
    // relative to an already-active HW session, not a future one.
    expect(
      mockStoreHardwareWalletAccount.mock.invocationCallOrder[0],
    ).toBeLessThan(sessionTimer.startSession.mock.invocationCallOrder[0]);
  });
});
