import { parseImageHosts } from "popup/constants/promoBanner";

describe("parseImageHosts", () => {
  it("allows no host when the variable is not set", () => {
    expect(parseImageHosts(undefined)).toEqual([]);
    expect(parseImageHosts("")).toEqual([]);
  });

  it("reads one host", () => {
    expect(parseImageHosts("images.example.org")).toEqual([
      "images.example.org",
    ]);
  });

  it("reads a list, without spaces, empty entries or capitals", () => {
    expect(
      parseImageHosts(" Raw.GithubUserContent.com , ,images.example.org,"),
    ).toEqual(["raw.githubusercontent.com", "images.example.org"]);
  });
});
