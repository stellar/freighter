describe("deprecation warning", () => {
  it("warns once on module load, pointing to @stellar/varial-sdk", () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      jest.isolateModules(() => {
        require("../index");
        require("../index");
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("@stellar/varial-sdk");
    } finally {
      warn.mockRestore();
    }
  });
});
