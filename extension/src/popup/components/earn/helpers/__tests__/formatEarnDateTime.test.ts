import { formatEarnDateTime } from "popup/components/earn/helpers/formatEarnDateTime";

// Built from local time, so the expected clock reading holds in any timezone.
const CREATED_AT = new Date(2026, 7, 28, 14, 33).toISOString();

describe("formatEarnDateTime", () => {
  it("formats in English as the design writes it", () => {
    expect(formatEarnDateTime(CREATED_AT, "en")).toBe("Aug 28 2026 · 2:33pm");
  });

  it("formats in the app's language", () => {
    expect(formatEarnDateTime(CREATED_AT, "pt")).toBe(
      "28 de ago. de 2026 · 14:33",
    );
  });
});
