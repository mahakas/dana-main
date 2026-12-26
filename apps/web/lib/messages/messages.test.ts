import { describe, expect, it } from "vitest";
import { messages as fa } from "./fa";
import { messages as en } from "./en";

function flattenKeys(value: unknown, prefix = ""): string[] {
  if (value === null || typeof value !== "object") return [prefix];
  return Object.entries(value as Record<string, unknown>)
    .flatMap(([key, child]) => flattenKeys(child, prefix ? `${prefix}.${key}` : key))
    .sort();
}

describe("i18n dictionaries", () => {
  it("fa and en have identical keys", () => {
    expect(flattenKeys(en)).toEqual(flattenKeys(fa));
  });

  it("no message is empty in either locale", () => {
    const check = (value: unknown, path: string): void => {
      if (typeof value === "string") {
        expect(value.trim(), `${path} should not be empty`).not.toBe("");
        return;
      }
      if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
          check(child, `${path}.${key}`);
        }
      }
    };
    check(fa, "fa");
    check(en, "en");
  });

  it("placeholder tokens match between locales", () => {
    const tokens = (value: string) => Array.from(value.matchAll(/\{(\w+)\}/g), (m) => m[1]).sort();
    const walk = (a: unknown, b: unknown, path: string): void => {
      if (typeof a === "string" && typeof b === "string") {
        expect(tokens(b), `${path} placeholders`).toEqual(tokens(a));
        return;
      }
      if (a && b && typeof a === "object" && typeof b === "object") {
        for (const key of Object.keys(a as Record<string, unknown>)) {
          walk(
            (a as Record<string, unknown>)[key],
            (b as Record<string, unknown>)[key],
            `${path}.${key}`,
          );
        }
      }
    };
    walk(fa, en, "messages");
  });
});
