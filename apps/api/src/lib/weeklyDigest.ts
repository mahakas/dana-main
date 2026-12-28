import type { Db } from "../db.js";
import type { Env } from "../env.js";
import {
  loadChildProgress,
  loadGamification,
  tehranDayKey,
  type ChildProgress,
  type GamificationStatus,
} from "./gamification.js";
import type { Mailer } from "./mailer.js";
import { readSettingValue } from "./settings.js";

/**
 * خلاصه هفتگی والد (فاز ۷، سند ۰۱ §۳٫۱۰ و سند ۱۶ §۵٫۷): انتخاب والد برای هر
 * لینک فرزند، اعلان درون‌برنامه‌ای و ایمیل اختیاری. محتوای پیام‌های چت هرگز
 * وارد خلاصه نمی‌شود؛ فقط آمار پیشرفت (زنجیره، دقایق مطالعه و موضوع‌های مسلط).
 *
 * پردازش تکرارپذیر است: هر لینک با UPDATE شرطی و RETURNING در PostgreSQLclaim
 * می‌شود (فقط ردیف‌های واقعاً به‌روزشده برمی‌گردند) تا دو کارگر هم‌زمان یا دو
 * اجرای پشت‌سرهم یک خلاصه را دوبار نفرستند.
 */

export interface WeeklyDigestOverview {
  gamification: GamificationStatus;
  progress: ChildProgress;
  weakTopics?: string[];
  unfinished?: { openMistakes: number; dueFlashcards: number };
}

export interface WeeklyDigestDeps {
  db: Db;
  mailer: Mailer;
  env: Pick<Env, "WEB_ORIGIN">;
  loadOverview?: (childId: string) => Promise<WeeklyDigestOverview>;
  now?: () => Date;
}

interface DueLinkRow {
  id: string;
  parent_user_id: string;
  child_user_id: string;
  last_digest_at: string | Date | null;
  parent_name: string | null;
  parent_email: string | null;
  child_name: string | null;
}

export interface WeeklyDigestRunSummary {
  enabled: boolean;
  checked: number;
  sent: number;
  notifications: number;
  emailsSent: number;
  skipped: number;
  failed: number;
}

export function buildWeeklyDigestText(input: {
  childName: string | null;
  gamification: Pick<GamificationStatus, "streakDays" | "xp">;
  progress: Pick<
    ChildProgress,
    "totalStudyMinutesLast7Days" | "masteredCount" | "totalTopics" | "plan"
  >;
  weakTopics?: string[];
  unfinished?: { openMistakes: number; dueFlashcards: number };
}): string {
  const childName = input.childName && input.childName.trim().length > 0 ? input.childName.trim() : "فرزند شما";
  const lines = [
    `خلاصه هفتگی «${childName}» در دانا:`,
    `زنجیره مطالعه: ${input.gamification.streakDays} روز پیاپی · امتیاز XP: ${input.gamification.xp}`,
    `زمان مطالعه ۷ روز اخیر: ${input.progress.totalStudyMinutesLast7Days} دقیقه`,
    `موضوع‌های مسلط: ${input.progress.masteredCount} از ${input.progress.totalTopics}`,
    ...(input.progress.plan ? [`پلن فعلی: ${input.progress.plan}`] : []),
    ...(input.weakTopics && input.weakTopics.length > 0
      ? [`موضوع‌های ضعیف: ${input.weakTopics.slice(0, 3).join("، ")}`]
      : []),
    ...(input.unfinished && (input.unfinished.openMistakes > 0 || input.unfinished.dueFlashcards > 0)
      ? [
          `کارهای باقی‌مانده: ${input.unfinished.openMistakes} اشتباه باز و ${input.unfinished.dueFlashcards} فلش‌کارت سررسید`,
        ]
      : []),
  ];
  return lines.join("\n");
}

export async function processDueWeeklyDigests(deps: WeeklyDigestDeps): Promise<WeeklyDigestRunSummary> {
  const { db, mailer, env } = deps;
  const empty: WeeklyDigestRunSummary = {
    enabled: false,
    checked: 0,
    sent: 0,
    notifications: 0,
    emailsSent: 0,
    skipped: 0,
    failed: 0,
  };
  if (!(await readSettingValue(db, "parent_weekly_digest_enabled"))) {
    return empty;
  }
  const [intervalDays, emailEnabled] = await Promise.all([
    readSettingValue(db, "parent_weekly_digest_interval_days"),
    readSettingValue(db, "parent_weekly_digest_email_enabled"),
  ]);
  const now = deps.now?.() ?? new Date();
  const todayKey = tehranDayKey(now);
  const loadOverview =
    deps.loadOverview ??
    (async (childId: string) => {
      const [gamification, progress, weakResult, unfinishedResult] = await Promise.all([
        loadGamification(db, childId, { todayKey }),
        loadChildProgress(db, childId, { todayKey }),
        db.query<{ title: string }>(
          `SELECT l.title FROM school_mastery m
             JOIN school_book_lessons l ON l.id = m.scope_id AND m.scope_type = 'lesson'
            WHERE m.user_id = $1 AND m.status = 'weak'
            ORDER BY m.mastery_estimate ASC LIMIT 3`,
          [childId],
        ),
        db.query<{ open_mistakes: number | string; due_cards: number | string }>(
          `SELECT (SELECT count(*)::int FROM mistake_entries WHERE user_id = $1 AND resolved_at IS NULL) AS open_mistakes,
                  (SELECT count(*)::int FROM flashcards WHERE user_id = $1 AND due_at <= now()) AS due_cards`,
          [childId],
        ),
      ]);
      return {
        gamification,
        progress,
        weakTopics: weakResult.rows.map((row) => row.title),
        unfinished: {
          openMistakes: Number(unfinishedResult.rows[0]?.open_mistakes ?? 0),
          dueFlashcards: Number(unfinishedResult.rows[0]?.due_cards ?? 0),
        },
      };
    });

  const dueResult = await db.query<DueLinkRow>(
    `SELECT l.id, l.parent_user_id, l.child_user_id, l.last_digest_at,
            pu.name AS parent_name, pu.email AS parent_email, cu.name AS child_name
       FROM parent_links l
       JOIN users pu ON pu.id = l.parent_user_id
       JOIN users cu ON cu.id = l.child_user_id
      WHERE l.status = 'active' AND l.weekly_digest_enabled = true
        AND (l.last_digest_at IS NULL OR l.last_digest_at < now() - ($1::int * interval '1 day'))
        AND pu.deleted_at IS NULL AND cu.deleted_at IS NULL
      ORDER BY l.last_digest_at NULLS FIRST, l.created_at ASC
      LIMIT 50`,
    [intervalDays],
  );

  const summary: WeeklyDigestRunSummary = {
    enabled: true,
    checked: dueResult.rows.length,
    sent: 0,
    notifications: 0,
    emailsSent: 0,
    skipped: 0,
    failed: 0,
  };
  const dashboardUrl = `${env.WEB_ORIGIN.split(",")[0]?.trim() || "http://localhost:3000"}/a/parent`;

  for (const link of dueResult.rows) {
    let overview: WeeklyDigestOverview;
    try {
      overview = await loadOverview(link.child_user_id);
    } catch {
      summary.failed += 1;
      continue;
    }
    const bodyText = buildWeeklyDigestText({
      childName: link.child_name,
      gamification: overview.gamification,
      progress: overview.progress,
      weakTopics: overview.weakTopics,
      unfinished: overview.unfinished,
    });
    const claim = await db.query<{ id: string }>(
      `UPDATE parent_links SET last_digest_at = now()
        WHERE id = $1 AND status = 'active' AND weekly_digest_enabled = true
          AND (last_digest_at IS NULL OR last_digest_at < now() - ($2::int * interval '1 day'))
        RETURNING id`,
      [link.id, intervalDays],
    );
    if (!claim.rows[0]) {
      summary.skipped += 1;
      continue;
    }
    summary.sent += 1;
    const title = `خلاصه هفتگی ${link.child_name?.trim() || "فرزند شما"}`;
    try {
      await db.query(
        `INSERT INTO notifications (user_id, kind, title, body, data)
         VALUES ($1, 'weekly_digest', $2, $3, $4::jsonb) RETURNING id`,
        [
          link.parent_user_id,
          title,
          bodyText,
          JSON.stringify({
            childId: link.child_user_id,
            linkId: link.id,
            streakDays: overview.gamification.streakDays,
            studyMinutesLast7Days: overview.progress.totalStudyMinutesLast7Days,
            masteredCount: overview.progress.masteredCount,
            totalTopics: overview.progress.totalTopics,
          }),
        ],
      );
      summary.notifications += 1;
    } catch {
      // اگر ثبت اعلان شکست خورد، مهر زمانی را برگردان تا اجرای بعدی دوباره تلاش کند.
      await db
        .query(`UPDATE parent_links SET last_digest_at = $2 WHERE id = $1`, [link.id, link.last_digest_at])
        .catch(() => undefined);
      summary.failed += 1;
      summary.sent -= 1;
      continue;
    }
    if (emailEnabled && mailer.configured && link.parent_email) {
      try {
        const sent = await mailer.sendWeeklyDigestEmail({
          to: link.parent_email,
          parentName: link.parent_name,
          childName: link.child_name,
          summaryText: bodyText,
          dashboardUrl,
        });
        if (sent) summary.emailsSent += 1;
      } catch {
        // شکست ایمیل اعلان درون‌برنامه‌ای و مهر زمانی را برنمی‌گرداند؛ اجرای بعدی باز نمی‌فرستد.
      }
    }
  }
  return summary;
}
