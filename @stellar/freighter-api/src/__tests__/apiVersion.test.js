import semver from "semver";
import getConfig from "../../vite.config.mts";

// Tests stub __PACKAGE_VERSION__, so read what the real build injects.
const injectedApiVersion = () =>
  JSON.parse(getConfig({ mode: "production" }).define.__PACKAGE_VERSION__);

describe("injected apiVersion", () => {
  it("keeps the extension on the current signMessage/signAuthEntry response format", () => {
    expect(semver.gte(injectedApiVersion(), "4.2.0")).toBe(true);
  });
});
