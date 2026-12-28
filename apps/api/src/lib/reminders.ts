import type { Db } from "../db.js";
import { readSettingValue } from "./settings.js";

/**
 * یادآوری ملایم مطالعه (DANA-REMIND-41): فقط برای کاربرانی که خودشان در
 * تنظیمات روشن کرده‌اند. هر کاربر در هفته حداکثر به اندازهٔ سقف انتخابی خودش
 * یادآوری می‌گیرد، در ساعت سکوت انتخابی چیزی فرستاده نمی‌شود و اگر کار
 * سررسیدی (فلش‌کارت یا اشتباه باز) نباشد یادآوری ساخته نمی‌شود. ارسال با
 * UPDATE شرطی روی last_sent_at انجام می‌شود تا دو اجرای هم‌زمان یادآوری تکراری نسازند.
 */

const TEHRAN_HOUR_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Tehran",
  hour: "2-digit",
  hour12: false,
});

export interface ReminderRunSummary {
  enabled: boolean;
  checked: number;
  sent: number;
  skipped: number;
  failed: number;
}

interface DuePreferenceRow {
  user_id: string;
  max_per_week: number;
  quiet_start: number;
  quiet_end: number;
  last_sent_at: string | Date | null;
}

export function tehranHour(instant: Date): number {
  const hour = Number.parseInt(TEHRAN_HOUR_FORMATTER.format(instant), 10);
  return Number.isFinite(hour) ? hour % 24 : 0;
}

export function isQuietHour(hour: number, quietStart: number, quietEnd: number): boolean {
  if (quietStart === quietEnd) return false;
  if (quietStart > quietEnd) return hour >= quietStart || hour < quietEnd;
  return hour >= quietStart && hour < quietEnd;
}

export async function runDueStudyReminders(deps: { db: Db; now?: () => Date }): Promise<ReminderRunSummary> {
  const { db } = deps;
  const summary: ReminderRunSummary = { enabled: false, checked: 0, sent: 0, skipped: 0, failed: 0 };
  if (!(await readSettingValue(db, "study_reminders_enabled"))) return summary;

  const now = deps.now?.() ?? new Date();
  const hour = tehranHour(now);
  const due = await db.query<DuePreferenceRow>(
    `SELECT r.user_id, r.max_per_week, r.quiet_start, r.quiet_end, r.last_sent_at
       FROM reminder_preferences r
       JOIN users u ON u.id = r.user_id
      WHERE r.enabled = true AND u.deleted_at IS NULL AND u.is_suspended = false
        AND (r.last_sent_at IS NULL OR r.last_sent_at < now() - interval '20 hours')
      ORDER BY r.last_sent_at NULLS FIRST, r.updated_at ASC
      LIMIT 200`,
  );
  summary.enabled = true;
  summary.checked = due.rows.length;

  for (const row of due.rows) {
    if (isQuietHour(hour, Number(row.quiet_start), Number(row.quiet_end))) {
      summary.skipped += 1;
      continue;
    }
    try {
      const sentWeek = await db.query<{ count: number | string }>(
        `SELECT count(*)::int AS count FROM notifications
          WHERE user_id = $1 AND kind = 'study_reminder' AND created_at >= now() - interval '7 days'`,
        [row.user_id],
      );
      if (Number(sentWeek.rows[0]?.count ?? 0) >= Number(row.max_per_week)) {
        summary.skipped += 1;
        continue;
      }
      const work = await db.query<{ due_cards: number | string; open_mistakes: number | string }>(
        `SELECT (SELECT count(*)::int FROM flashcards WHERE user_id = $1 AND due_at <= now()) AS due_cards,
                (SELECT count(*)::int FROM mistake_entries WHERE user_id = $1 AND resolved_at IS NULL) AS open_mistakes`,
        [row.user_id],
      );
      const dueCards = Number(work.rows[0]?.due_cards ?? 0);
      const openMistakes = Number(work.rows[0]?.open_mistakes ?? 0);
      if (dueCards === 0 && openMistakes === 0) {
        summary.skipped += 1;
        continue;
      }
      const claim = await db.query<{ user_id: string }>(
        `UPDATE reminder_preferences SET last_sent_at = now(), updated_at = now()
          WHERE user_id = $1 AND enabled = true
            AND (last_sent_at IS NULL OR last_sent_at < now() - interval '20 hours')
          RETURNING user_id`,
        [row.user_id],
      );
      if (!claim.rows[0]) {
        summary.skipped += 1;
        continue;
      }
      const parts: string[] = [];
      if (dueCards > 0) parts.push(`${dueCards} فلش‌کارت سررسید`);
      if (openMistakes > 0) parts.push(`${openMistakes} اشتباه باز`);
      await db.query(
        `INSERT INTO notifications (user_id, kind, title, body, data)
         VALUES ($1, 'study_reminder', $2, $3, $4::jsonb)`,
        [
          row.user_id,
          "مرور امروزت آماده است",
          `امروز ${parts.join(" و ")} داری. یک قدم کوچک کافی است.`,
          JSON.stringify({ link: "/a/today", dueCards, openMistakes }),
        ],
      );
      summary.sent += 1;
    } catch {
      await db
        .query(`UPDATE reminder_preferences SET last_sent_at = $2 WHERE user_id = $1`, [row.user_id, row.last_sent_at])
        .catch(() => undefined);
      summary.failed += 1;
    }
  }
  return summary;
}
