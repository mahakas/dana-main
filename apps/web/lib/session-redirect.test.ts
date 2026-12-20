import { describe, expect, it } from "vitest";
import { safeNextPath } from "./session-redirect";

describe("safeNextPath", () => {
  it("returns the requested internal path", () => {
    expect(safeNextPath("?next=/a/chat")).toBe("/a/chat");
    expect(safeNextPath("?next=%2Fa%2Fbilling%3Fplan%3Dpro")).toBe("/a/billing?plan=pro");
  });

  it("falls back to the dashboard for missing or unsafe targets", () => {
    expect(safeNextPath("")).toBe("/a");
    expect(safeNextPath("?next=https://evil.example")).toBe("/a");
    expect(safeNextPath("?next=//evil.example")).toBe("/a");
    expect(safeNextPath("?next=javascript:alert(1)")).toBe("/a");
  });

  it("never loops back to the login page", () => {
    expect(safeNextPath("?next=/login")).toBe("/a");
    expect(safeNextPath("?next=/login?next=/a")).toBe("/a");
  });
});
