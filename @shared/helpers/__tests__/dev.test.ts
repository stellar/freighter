// isDev must follow the build-time DEV_EXTENSION flag, a boolean set in
// extension/build-config/shared.mts: false in production builds, true in other
// builds and under the dev server. The flag is read when
// @shared/constants/services loads, so each case loads a fresh copy with the
// flag mocked.
const loadIsDev = async (devExtension: boolean) => {
  vi.resetModules();
  vi.doMock("@shared/constants/services", async () => ({
    ...(await vi.importActual<typeof import("@shared/constants/services")>(
      "@shared/constants/services",
    )),
    DEV_EXTENSION: devExtension,
  }));
  const { isDev } = await import("@shared/helpers/dev");
  return isDev;
};

describe("isDev", () => {
  it("is false in production builds, where DEV_EXTENSION is false", async () => {
    expect(await loadIsDev(false)).toBe(false);
  });

  it("is true in development builds, where DEV_EXTENSION is true", async () => {
    expect(await loadIsDev(true)).toBe(true);
  });
});
