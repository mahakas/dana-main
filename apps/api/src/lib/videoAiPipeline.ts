/**
 * آداپتر محلی تولید ویدئوی آموزشی (DANA-VIDEO-AI-22).
 *
 * این پیاده‌سازی قطعی و بدون فراخوانی سرویس بیرونی است تا خط تولید، بازبینی
 * انسانی، کنترل هزینه و برچسب‌گذاری AI بدون وابستگی به ارائه‌دهندهٔ تجاری قابل
 * آزمون باشد. آداپترهای دیگر باید از همان قرارداد `VideoAiAdapter` پیروی کنند
 * و پیش از استفاده در فهرست مجاز تنظیمات قرار گیرند.
 */

export interface PipelineSource {
  kind: "book_lesson" | "official_exam_question" | "video_item";
  title: string;
  content: string;
  attribution: string;
}

export interface StoryboardScene {
  index: number;
  startSec: number;
  endSec: number;
  scene: string;
  narration: string;
  visualPrompt: string;
  assetRefs: string[];
}

export interface PipelineAsset {
  id: string;
  kind: "voice" | "visual" | "music" | "watermark";
  label: string;
  provenance: string;
}

export interface AutomatedChecks {
  sourceAttached: boolean;
  scriptNonEmpty: boolean;
  storyboardHasScenes: boolean;
  durationAligned: boolean;
  attributionIncluded: boolean;
  aiDisclosureIncluded: boolean;
  costWithinBudget: boolean;
  passed: boolean;
  notes: string[];
}

export interface PipelineOutput {
  script: string;
  storyboard: StoryboardScene[];
  assets: PipelineAsset[];
  previewMarkup: string;
  checks: AutomatedChecks;
  checksPassed: boolean;
  model: string;
  promptVersion: string;
  actualCostRial: number;
}

export interface PipelineInput {
  jobId: string;
  title: string;
  brief: string;
  language: "fa" | "en";
  targetDurationSec: number;
  provider: string;
  model: string;
  estimatedCostRial: number;
  budgetCapRial: number;
  source: PipelineSource;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!؟?])\s+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max).trim()}…`;
}

/** برآورد قطعی هزینه بر حسب ریال؛ در BIGINT ذخیره می‌شود. */
export function estimateVideoAiCost(provider: string, targetDurationSec: number): number {
  const ratePerSecond = provider === "local" ? 20_000 : 120_000;
  return Math.max(100_000, Math.ceil(targetDurationSec) * ratePerSecond);
}

export function generateLocalVideoPlan(input: PipelineInput): PipelineOutput {
  const isFa = input.language === "fa";
  const sourceSentences = splitSentences(input.source.content);
  const bodySentences =
    sourceSentences.length > 0
      ? sourceSentences
      : [isFa ? `مرور نکات کلیدی ${input.source.title}` : `Key points of ${input.source.title}`];
  const sceneCount = Math.max(2, Math.min(6, Math.ceil(input.targetDurationSec / 20)));
  const sceneDuration = Math.max(1, Math.floor(input.targetDurationSec / sceneCount));
  const scenes: StoryboardScene[] = [];

  for (let index = 0; index < sceneCount; index += 1) {
    const startSec = index * sceneDuration;
    const endSec = index === sceneCount - 1 ? input.targetDurationSec : Math.min(input.targetDurationSec, (index + 1) * sceneDuration);
    const sentence = bodySentences[index % bodySentences.length] ?? input.source.title;
    let narration: string;
    if (index === 0) {
      narration = isFa
        ? `به درس «${clip(input.title, 80)}» خوش آمدی. در این ویدئو از منبع «${clip(input.source.title, 80)}» مرور می‌کنیم: ${clip(sentence, 180)}`
        : `Welcome to "${clip(input.title, 80)}". In this AI-labelled lesson based on "${clip(input.source.title, 80)}": ${clip(sentence, 180)}`;
    } else if (index === sceneCount - 1) {
      narration = isFa
        ? `جمع‌بندی: ${clip(sentence, 180)}. این ویدئو با هوش مصنوعی تولید و توسط انسان بازبینی شده است؛ برای تمرین بیشتر به منبع اصلی مراجعه کن.`
        : `Summary: ${clip(sentence, 180)}. This video was AI-generated and human-reviewed; check the original source for practice.`;
    } else {
      narration = clip(sentence, 220);
    }
    scenes.push({
      index,
      startSec,
      endSec,
      scene: isFa ? `صحنهٔ ${index + 1}` : `Scene ${index + 1}`,
      narration,
      visualPrompt: isFa
        ? `تختهٔ ساده با عنوان «${clip(input.title, 60)}» و نقشهٔ مفهومی صحنهٔ ${index + 1}`
        : `Clean board with title "${clip(input.title, 60)}" and concept map for scene ${index + 1}`,
      assetRefs: [`voice-${index + 1}`, `visual-${index + 1}`],
    });
  }

  const script = [
    isFa ? `عنوان: ${input.title}` : `Title: ${input.title}`,
    isFa ? `خلاصهٔ سفارش: ${clip(input.brief || input.title, 300)}` : `Brief: ${clip(input.brief || input.title, 300)}`,
    isFa ? `منبع آموزشی: ${input.source.title}` : `Educational source: ${input.source.title}`,
    isFa ? `انتساب منبع: ${input.source.attribution}` : `Source attribution: ${input.source.attribution}`,
    "",
    ...scenes.map((scene) => `[${scene.startSec}-${scene.endSec}s] ${scene.narration}`),
    "",
    isFa
      ? "افشای AI: این محتوا با هوش مصنوعی تولید شده و پیش از انتشار توسط انسان بازبینی می‌شود."
      : "AI disclosure: This content is AI-generated and is reviewed by a human before publication.",
  ].join("\n");

  const assets: PipelineAsset[] = [
    ...scenes.flatMap((scene) => [
      {
        id: `voice-${scene.index + 1}`,
        kind: "voice" as const,
        label: isFa ? `روایت صحنهٔ ${scene.index + 1}` : `Narration scene ${scene.index + 1}`,
        provenance: `${input.provider}/${input.model} local-template`,
      },
      {
        id: `visual-${scene.index + 1}`,
        kind: "visual" as const,
        label: scene.visualPrompt,
        provenance: "local-svg-template",
      },
    ]),
    { id: "music-1", kind: "music", label: isFa ? "موسیقی پس‌زمینهٔ آرام (بدون حق نشر)" : "Calm royalty-free bed", provenance: "local-synth" },
    { id: "watermark-1", kind: "watermark", label: isFa ? "برچسب تولید هوش مصنوعی" : "AI-generated label", provenance: "dana-policy" },
  ];

  const previewMarkup = [
    '<article class="dana-ai-video-preview" lang="' + input.language + '">',
    `<header><span class="dana-ai-watermark">${isFa ? "تولید هوش مصنوعی — نیازمند بازبینی انسانی" : "AI-generated — human review required"}</span>`,
    `<h1>${escapeHtml(input.title)}</h1></header>`,
    `<p class="dana-source">${isFa ? "منبع" : "Source"}: ${escapeHtml(input.source.attribution)}</p>`,
    `<ol class="dana-storyboard">`,
    ...scenes.map(
      (scene) =>
        `<li data-start="${scene.startSec}" data-end="${scene.endSec}"><strong>${escapeHtml(scene.scene)} (${scene.startSec}–${scene.endSec}s)</strong><p>${escapeHtml(scene.narration)}</p></li>`,
    ),
    "</ol>",
    `<footer>${escapeHtml(isFa ? "این پیش‌نمایش متنی/تصویری است؛ خروجی نهایی تنها پس از تأیید انسانی منتشر می‌شود." : "Text/visual preview only; the final output is published only after human approval.")}</footer>`,
    "</article>",
  ].join("\n");

  const normalizedScript = script.toLocaleLowerCase("fa");
  const normalizedSource = `${input.source.title} ${input.source.attribution}`.toLocaleLowerCase("fa");
  const attributionIncluded = normalizedScript.includes(clip(input.source.attribution, 30).toLocaleLowerCase("fa")) || normalizedScript.includes(input.source.title.toLocaleLowerCase("fa"));
  const aiDisclosureIncluded =
    normalizedScript.includes("هوش مصنوعی") || normalizedScript.includes("ai-generated") || normalizedScript.includes("ai disclosure");
  const durationAligned = scenes.length >= 2 && scenes[scenes.length - 1]?.endSec === input.targetDurationSec;
  const checks: AutomatedChecks = {
    sourceAttached: input.source.title.length > 0 && normalizedSource.length > 0,
    scriptNonEmpty: script.trim().length > 80,
    storyboardHasScenes: scenes.length >= 2,
    durationAligned,
    attributionIncluded,
    aiDisclosureIncluded,
    costWithinBudget: input.estimatedCostRial <= input.budgetCapRial,
    passed: false,
    notes: [
      isFa ? "بررسی خودکار جایگزین بازبینی انسانی نیست." : "Automated checks do not replace human review.",
    ],
  };
  checks.passed =
    checks.sourceAttached &&
    checks.scriptNonEmpty &&
    checks.storyboardHasScenes &&
    checks.durationAligned &&
    checks.attributionIncluded &&
    checks.aiDisclosureIncluded &&
    checks.costWithinBudget;

  return {
    script,
    storyboard: scenes,
    assets,
    previewMarkup,
    checks,
    checksPassed: checks.passed,
    model: input.model,
    promptVersion: "video-ai-script-v1",
    actualCostRial: input.estimatedCostRial,
  };
}
