import { describe, expect, it } from "vitest";
import {
  buildOptions,
  type ProgramRow,
  type ProfileRow,
} from "../modules/counsel.js";
import {
  escapeHtml,
  estimateVideoAiCost,
  generateLocalVideoPlan,
  type PipelineInput,
} from "../lib/videoAiPipeline.js";

function program(overrides: Partial<ProgramRow> = {}): ProgramRow {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    source_id: "22222222-2222-4222-8222-222222222222",
    slug: "cs-sharif",
    title_fa: "مهندسی کامپیوتر",
    title_en: "Computer Engineering",
    degree_level: "bachelor",
    exam_group: "ریاضی",
    study_field: "کامپیوتر",
    university: "دانشگاه شریف",
    city: "تهران",
    province: "تهران",
    capacity: 40,
    cutoff_rank_min: 100,
    cutoff_rank_max: 800,
    prerequisites: [],
    notes: "",
    status: "published",
    version: 1,
    published_at: new Date(),
    retired_at: null,
    created_at: new Date(),
    updated_at: new Date(),
    source_code: "demo-1404",
    source_title: "دفترچهٔ نمونه",
    source_publisher: "ناشر نمونه",
    source_url: "https://example.invalid/source",
    source_kind: "demo",
    source_version: "1",
    source_effective_from: "2026-01-01",
    source_effective_to: "2030-12-31",
    source_verified_at: null,
    source_status: "approved",
    ...overrides,
  };
}

function profile(overrides: Partial<ProfileRow> = {}): ProfileRow {
  return {
    user_id: "33333333-3333-4333-8333-333333333333",
    interests: ["کامپیوتر"],
    preferred_fields: ["کامپیوتر"],
    preferred_cities: ["تهران"],
    self_reported: { rankEstimate: 500 },
    priorities: { field: 5, city: 5 },
    constraints: {},
    consent: true,
    consent_at: new Date(),
    consent_version: "counsel-consent-v1",
    updated_at: new Date(),
    ...overrides,
  };
}

describe("DANA-COUNSEL-20 — امتیازدهی و توضیح‌پذیری", () => {
  it("گزینهٔ هم‌خوان با علاقه و شهر امتیاز بالاتر و دلیل/قوت/عدم‌قطعیت دارد", () => {
    const options = buildOptions([program()], profile(), { field: 5, city: 5 }, 5);
    expect(options).toHaveLength(1);
    const first = options[0]!;
    expect(first.programId).toBe("11111111-1111-4111-8111-111111111111");
    expect(first.score).toBeGreaterThan(0.5);
    expect(first.reasons.join(" ")).toContain("کامپیوتر");
    expect(first.strengths.length).toBeGreaterThan(0);
    expect(first.weaknesses.some((item) => item.includes("نمونه"))).toBe(true);
    expect(first.uncertainty).toContain("تضمین");
    expect(first.provisional).toBe(true);
    expect(first.source.label).toBe("DEMO");
    expect(first.capacity).toBe(40);
    expect(first.cutoffRankMin).toBe(100);
    expect(first.cutoffRankMax).toBe(800);
  });

  it("محدودیت استان/مقطع و رتبهٔ بیرون بازه در ضعف‌ها و کاهش امتیاز منعکس می‌شود", () => {
    const constrained = buildOptions(
      [program({ province: "فارس", city: "شیراز", degree_level: "master" })],
      profile({
        preferred_cities: [],
        self_reported: { rankEstimate: 5000 },
        constraints: { province: "تهران", allowedDegreeLevels: ["bachelor"] },
      }),
      {},
      5,
    )[0]!;
    expect(constrained.score).toBeLessThan(0.5);
    expect(constrained.weaknesses.join(" ")).toContain("استان");
    expect(constrained.weaknesses.join(" ")).toContain("مقطع");
    expect(constrained.weaknesses.join(" ")).toContain("بیرون از بازه");
  });

  it("سقف تعداد پیشنهادها اعمال می‌شود و منبع رسمی provisional نیست", () => {
    const official = program({
      id: "44444444-4444-4444-8444-444444444444",
      slug: "official-cs",
      source_kind: "official",
      source_effective_to: null,
    });
    const options = buildOptions(
      [program(), official, program({ id: "55555555-5555-4555-8555-555555555555", slug: "other" })],
      profile(),
      {},
      2,
    );
    expect(options).toHaveLength(2);
    const officialOption = options.find((item) => item.programId === official.id);
    expect(officialOption?.provisional).toBe(false);
    expect(officialOption?.source.label).toBe("OFFICIAL");
    expect(officialOption?.validUntil).toBeNull();
  });
});

const SOURCE = {
  kind: "book_lesson" as const,
  title: "احتمال مستقل",
  content: "دو رویداد مستقل‌اند اگر وقوع یکی احتمال دیگری را تغییر ندهد. احتمال هم‌زمانی برابر حاصل‌ضرب احتمال‌هاست.",
  attribution: "کتاب «ریاضی دهم» — فصل احتمال",
};

function planInput(overrides: Partial<PipelineInput> = {}): PipelineInput {
  return {
    jobId: "66666666-6666-4666-8666-666666666666",
    title: "احتمال رویدادهای مستقل",
    brief: "آموزش کوتاه پایهٔ دهم",
    language: "fa",
    targetDurationSec: 60,
    provider: "local",
    model: "template-v1",
    estimatedCostRial: 1_200_000,
    budgetCapRial: 1_200_000,
    source: SOURCE,
    ...overrides,
  };
}

describe("DANA-VIDEO-AI-22 — آداپتر قطعی خط تولید", () => {
  it("برآورد هزینه بر حسب ریال و کف ۱۰۰ هزار ریال است", () => {
    expect(estimateVideoAiCost("local", 60)).toBe(1_200_000);
    expect(estimateVideoAiCost("local", 3)).toBe(100_000);
    expect(estimateVideoAiCost("external", 60)).toBe(7_200_000);
  });

  it("خروجی فارسی اسکریپت/استوری‌بورد/پیش‌نمایش/برچسب AI و همهٔ بررسی‌های خودکار را دارد", () => {
    const output = generateLocalVideoPlan(planInput());
    expect(output.checksPassed).toBe(true);
    expect(output.checks).toMatchObject({
      passed: true,
      sourceAttached: true,
      scriptNonEmpty: true,
      storyboardHasScenes: true,
      durationAligned: true,
      attributionIncluded: true,
      aiDisclosureIncluded: true,
      costWithinBudget: true,
    });
    expect(output.storyboard.length).toBeGreaterThanOrEqual(2);
    expect(output.storyboard[output.storyboard.length - 1]?.endSec).toBe(60);
    expect(output.storyboard[0]?.startSec).toBe(0);
    expect(output.storyboard.every((scene, index) => index === 0 || scene.startSec >= output.storyboard[index - 1]!.startSec)).toBe(true);
    expect(output.script).toContain("هوش مصنوعی");
    expect(output.script).toContain("ریاضی دهم");
    expect(output.previewMarkup).toContain("dana-ai-watermark");
    expect(output.assets.some((asset) => asset.kind === "watermark")).toBe(true);
    expect(output.actualCostRial).toBe(1_200_000);
    expect(output.promptVersion).toBe("video-ai-script-v1");
  });

  it("خروجی انگلیسی، افشای AI و انتساب منبع را دارد و HTML را فرار می‌دهد", () => {
    const output = generateLocalVideoPlan(
      planInput({
        language: "en",
        targetDurationSec: 100,
        source: { ...SOURCE, title: "Independent <events>", content: "Two events are independent when one does not change the other." },
      }),
    );
    expect(output.checksPassed).toBe(true);
    expect(output.script).toContain("AI disclosure");
    expect(output.storyboard[output.storyboard.length - 1]?.endSec).toBe(100);
    expect(output.previewMarkup).not.toContain("<events>");
    expect(output.previewMarkup).toContain("&lt;events&gt;");
    expect(escapeHtml(`<a href="x">'&`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
  });

  it("ناسازگاری بودجه بررسی خودکار را ناموفق می‌کند", () => {
    const output = generateLocalVideoPlan(planInput({ budgetCapRial: 500_000 }));
    expect(output.checks.costWithinBudget).toBe(false);
    expect(output.checksPassed).toBe(false);
  });
});
