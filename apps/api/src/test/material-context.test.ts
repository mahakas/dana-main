import { describe, expect, it } from "vitest";
import { loadTopicMaterialContext } from "../lib/materialContext.js";
import { MATERIAL_ID, fakeDb, fakeProviders } from "./helpers.js";

/**
 * زمینه موضوعی تولیدها (کوییز/فلش‌کارت/شفاهی موضوع): تکه معنایی نزدیک موضوع
 * اول می‌آید و بقیه با نمونه پراکنده پر می‌شود؛ نبود بردار یعنی رفتار قبلی.
 */

const allChunks = () => [
  { material_id: MATERIAL_ID, idx: 0, content: "تکه آغازین نامرتبط" },
  { material_id: MATERIAL_ID, idx: 1, content: "تکه مرتبط با کسرها و ساده‌سازی" },
  { material_id: MATERIAL_ID, idx: 2, content: "تکه پایانی نامرتبط دیگر" },
];

describe("loadTopicMaterialContext", () => {
  it("تکه معنایی مرتبط را اول می‌آورد و بقیه را با نمونه پراکنده ادامه می‌دهد", async () => {
    const db = fakeDb(
      (sql) =>
        sql.includes("<=>")
          ? {
              rows: [
                { material_id: MATERIAL_ID, idx: 1, content: "تکه مرتبط با کسرها و ساده‌سازی", similarity: 0.91 },
                { material_id: MATERIAL_ID, idx: 0, content: "تکه آغازین نامرتبط", similarity: 0.12 },
              ],
            }
          : undefined,
      (sql) => (sql.includes("FROM material_chunks") ? { rows: allChunks() } : undefined),
    );
    const providers = fakeProviders({
      embeddings: {
        embed: async (texts: string[]) => texts.map(() => Array.from({ length: 1024 }, () => 0.01)),
      },
    });
    const context = await loadTopicMaterialContext(db, providers, [MATERIAL_ID], "کسرها و ساده کردن");
    expect(context.startsWith("تکه مرتبط با کسرها")).toBe(true);
    expect(context).toContain("تکه آغازین نامرتبط");
    expect(context).toContain("تکه پایانی نامرتبط دیگر");
    // تکه معنایی دوبار نیامده است.
    expect(context.split("تکه مرتبط با کسرها و ساده‌سازی")).toHaveLength(2);
  });

  it("با نبود بردار معتبر، اصلاً کوئری معنایی نمی‌زند و نمونه پراکنده برمی‌گرداند", async () => {
    const db = fakeDb(
      (sql) => (sql.includes("FROM material_chunks") ? { rows: allChunks() } : undefined),
    );
    // fakeProviders پیش‌فرض بردار سه‌بعدی می‌دهد که embedTexts آن را نامعتبر می‌کند.
    const context = await loadTopicMaterialContext(db, fakeProviders(), [MATERIAL_ID], "کسرها و ساده کردن");
    expect(db.queries.some((query) => query.sql.includes("<=>"))).toBe(false);
    expect(context).toContain("تکه آغازین نامرتبط");
    expect(context).toContain("تکه مرتبط با کسرها و ساده‌سازی");
  });
});
