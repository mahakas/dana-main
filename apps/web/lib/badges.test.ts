import { describe, expect, it } from "vitest";
import { badgeLabel } from "./badges";

describe("badgeLabel", () => {
  it("uses the active locale label for a known badge code", () => {
    expect(badgeLabel({ badge_streak_7: "7 days in a row" }, "streak_7", "۷ روز پیاپی")).toBe(
      "7 days in a row",
    );
  });

  it("falls back to the server title for a badge without a translation", () => {
    expect(badgeLabel({}, "new_badge", "نشان تازه")).toBe("نشان تازه");
    expect(badgeLabel({ badge_new_badge: "" }, "new_badge", "نشان تازه")).toBe("نشان تازه");
  });
});
