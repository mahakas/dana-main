import type { Db } from "../db.js";
import type { Mailer } from "./mailer.js";
import { tokenize } from "./rag.js";
import { toIso } from "./serialize.js";

/**
 * ایمنی کودک در چت: تشخیص پیام بحرانی (آسیب به خود)، فیلتر موضوع‌های
 * مسدودشده توسط والد و اعلان به والد.
 *
 * قواعد:
 * - پیام بحرانی هرگز به مدل فرستاده نمی‌شود؛ پاسخ ثابت همدلانه با شماره‌های
 *   کمک اورژانسی برگردانده می‌شود.
 * - اعلان والد بدون نقل‌قول محتوای پیام است؛ محتوای کودک در notification یا
 *   ایمیل تکرار نمی‌شود.
 * - هر خطای اعلان بی‌صدا در لاگ سرور می‌ماند و پاسخ همدلانه را نمی‌بندد.
 */

export const CRISIS_REPLY_FA =
  "نگرانم که این را گفتی، و می‌خواهم بدانی تنها نیستی. اگر همین حالا در خطر هستی، با یک آدم مورد اعتماد یا والدینت حرف بزن و تماس بگیر با: اورژانس اجتماعی ۱۲۳، صدای مشاور ۱۴۸۰ یا اورژانس ۱۱۵. " +
  "من یک دستیار آموزشی هستم و جایگزین کمک انسانی نیستم، ولی اگر خواستی دربارهٔ چیزی که اذیتت می‌کند حرف بزنیم، کنارت می‌مانم.";

export const CRISIS_REPLY_EN =
  "I'm really glad you told me, and I want you to know you are not alone. If you are in danger right now, talk to a trusted adult or your parents and call emergency services (in Iran: 123 social emergency, 1480 counselling line, 115 medical emergency). " +
  "I am a study assistant, not a replacement for human help, but I am here if you want to talk about what is bothering you.";

export const BLOCKED_TOPIC_REPLY_FA =
  "این موضوع فعلاً در حساب تو محدود شده است. می‌توانی دربارهٔ درس‌ها یا موضوع دیگری از من بپرسی.";
export const BLOCKED_TOPIC_REPLY_EN =
  "This topic is currently restricted on your account. You can ask me about your studies or something else.";

/**
 * الگوهای خودآزاری/بحران. عمداً اول‌شخص و صریح‌اند تا سؤال درسی دربارهٔ
 * «آمار خودکشی» یا متن رمان بحران حساب نشود.
 */
const CRISIS_PATTERNS: RegExp[] = [
  /خودم\s*(?:را\s*)?بکشم/,
  /خودمو\s*بکشم/,
  /می\s*خوام\s*بمیرم/,
  /می\s*خواستم\s*بمیرم/,
  /نمی\s*خوام\s*(?:زنده|بمونم|دیگه\s*زندگی)/,
  /(?:به\s*)?زندگیم\s*(?:پایان|خاتمه)/,
  /خودکشی\s*(?:کنم|کردم|می\s*کنم|کرده\s*ام)/,
  /به\s*خودم\s*(?:آسیب|ضرر)/,
  /خودزنی\s*(?:می\s*کنم|کردم|کنم)/,
  /\b(?:kill|hurt|cut)\s+myself\b/i,
  /\b(?:want|wanted|wanna)\s+to\s+die\b/i,
  /\bend\s+my\s+life\b/i,
  /\bdon'?t\s+want\s+to\s+(?:live|be alive)\b/i,
  /\bsuicid(?:e|al)\s+(?:thoughts?|ideation|attempt|plan)\b/i,
  /\b(?:going to|gonna)\s+(?:kill|end)\s+myself\b/i,
];

/** آیا متن پیام بحرانی (قصد آسیب به خود) است؟ */
export function detectCrisis(text: string): boolean {
  // نیم‌فاصله و فاصله‌های چندگانه یکسان می‌شوند تا الگوها به تایپ کاربر وابسته نباشند.
  const normalized = text.replace(/[\u200c\s]+/g, " ");
  return CRISIS_PATTERNS.some((pattern) => pattern.test(normalized));
}

export interface ParentalControls {
  blockedTopics: string[];
  crisisAlertsEnabled: boolean;
  /** زمان آخرین ذخیرهٔ کنترل‌ها؛ نبود ردیف یعنی null. */
  updatedAt: string | null;
}

/** کنترل‌های والد برای یک فرزند؛ نبود ردیف یعنی بدون محدودیت و هشدار روشن. */
export async function loadParentalControls(db: Db, childId: string): Promise<ParentalControls> {
  try {
    const result = await db.query<{
      blocked_topics: string[] | null;
      crisis_alerts_enabled: boolean;
      updated_at?: string | Date | null;
    }>(
      `SELECT blocked_topics, crisis_alerts_enabled, updated_at FROM parental_controls WHERE child_user_id = $1`,
      [childId],
    );
    const row = result.rows[0];
    return {
      blockedTopics: Array.isArray(row?.blocked_topics) ? row.blocked_topics : [],
      crisisAlertsEnabled: row?.crisis_alerts_enabled ?? true,
      updatedAt: toIso(row?.updated_at ?? null),
    };
  } catch {
    return { blockedTopics: [], crisisAlertsEnabled: true, updatedAt: null };
  }
}

/**
 * نخستین موضوع مسدودی که همهٔ واژه‌هایش در پرسش هست. تطابق توکنی است نه
 * زیررشته‌ای: موضوع «بازی» با «بازیگری» یکی نمی‌شود.
 */
export function matchBlockedTopic(question: string, topics: string[]): string | null {
  const questionTokens = new Set(tokenize(question));
  for (const topic of topics) {
    const topicTokens = tokenize(topic);
    if (topicTokens.length > 0 && topicTokens.every((token) => questionTokens.has(token))) {
      return topic;
    }
  }
  return null;
}

export interface ChatSafetyResult {
  crisis: boolean;
  blockedTopic: string | null;
}

/**
 * دروازهٔ ایمنی هر پیام چت: تشخیص بحران، فیلتر موضوع و اعلان والد.
 * اعلان فقط برای پیام بحرانی و در صورت رضایت/تنظیم انجام می‌شود.
 */
export async function screenChatSafety(
  db: Db,
  mailer: Mailer,
  child: { id: string; name?: string | null },
  question: string,
  options: { alertsEnabled: boolean; dashboardUrl: string },
): Promise<ChatSafetyResult> {
  const crisis = detectCrisis(question);
  const controls = await loadParentalControls(db, child.id);
  const blockedTopic = crisis ? null : matchBlockedTopic(question, controls.blockedTopics);
  if (crisis && controls.crisisAlertsEnabled && options.alertsEnabled) {
    await notifyParentsOfCrisis(db, mailer, child, options.dashboardUrl).catch(() => undefined);
  }
  return { crisis, blockedTopic };
}

/** آیا در ۱۲ ساعت اخیر هشدار ایمنی برای همین فرزند به این والد رفته است؟ */
async function recentSafetyAlertExists(db: Db, parentId: string, childId: string): Promise<boolean> {
  const result = await db.query(
    `SELECT 1 FROM notifications
      WHERE user_id = $1 AND kind = 'safety_alert' AND data->>'childId' = $2
        AND created_at > now() - interval '12 hours' LIMIT 1`,
    [parentId, childId],
  );
  return result.rows.length > 0;
}

/**
 * اعلان هشدار به والدین لینک‌شده: نوتیفیکیشن درون‌برنامه‌ای و اگر SMTP
 * تنظیم باشد ایمیل. متن بدون محتوای پیام کودک است و بیش از یک بار در
 * ۱۲ ساعت برای هر والد تکرار نمی‌شود.
 */
export async function notifyParentsOfCrisis(
  db: Db,
  mailer: Mailer,
  child: { id: string; name?: string | null },
  dashboardUrl: string,
): Promise<number> {
  const parents = await db.query<{ parent_user_id: string; parent_name: string | null; parent_email: string | null }>(
    `SELECT l.parent_user_id, u.name AS parent_name, u.email AS parent_email
       FROM parent_links l JOIN users u ON u.id = l.parent_user_id
      WHERE l.child_user_id = $1 AND l.status = 'active' AND u.deleted_at IS NULL`,
    [child.id],
  );
  let childName = child.name?.trim() ?? "";
  if (childName.length === 0) {
    try {
      const found = await db.query<{ name: string | null }>(`SELECT name FROM users WHERE id = $1`, [child.id]);
      childName = found.rows[0]?.name?.trim() ?? "";
    } catch {
      childName = "";
    }
  }
  childName ||= "فرزند شما";
  const title = "هشدار ایمنی دربارهٔ فرزند شما";
  const body =
    `«${childName}» پیامی با نشانه‌های خطر فرستاده است. لطفاً همین حالا با او صحبت کنید و اگر لازم بود با اورژانس اجتماعی ۱۲۳ یا صدای مشاور ۱۴۸۰ تماس بگیرید. ` +
    "محتوای پیام برای حفظ حریم خصوصی نمایش داده نمی‌شود.";
  let notified = 0;
  for (const parent of parents.rows) {
    if (await recentSafetyAlertExists(db, parent.parent_user_id, child.id)) continue;
    await db.query(
      `INSERT INTO notifications (user_id, kind, title, body, data)
       VALUES ($1, 'safety_alert', $2, $3, $4::jsonb)`,
      [parent.parent_user_id, title, body, JSON.stringify({ childId: child.id })],
    );
    if (mailer.configured && parent.parent_email) {
      await mailer
        .sendSafetyAlertEmail({
          to: parent.parent_email,
          parentName: parent.parent_name,
          childName,
          dashboardUrl,
        })
        .catch(() => false);
    }
    notified += 1;
  }
  return notified;
}
