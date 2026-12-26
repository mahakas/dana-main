import nodemailer from "nodemailer";
import type { Env } from "../env.js";

/**
 * ایمیل رضایت والد (فاز ۷ تکمیل، سند ۱۱: «ایمیل والد + تأیید کد»).
 * ارسال با SMTP سازگار با Nodemailer و فقط از env سرور می‌آید (الگوی رسمی
 * createTransport با host/port/secure/auth از متغیر محیط). اگر SMTP تنظیم
 * نشده باشد mailer ساخته نمی‌شود و رضایتِ ثبت‌شده توسط والد لینک‌شده (با
 * تأیید کد لینک) سر جایش می‌ماند؛ پاسخ مسیر صریح می‌گوید ایمیل فرستاده شده
 * یا نه تا «ارسال» ساختگی ادعا نشود. راز SMTP هرگز در تنظیم ادمین یا DB نیست.
 */
export interface ConsentEmailInput {
  to: string;
  childName: string | null;
  consentAtIso: string;
  dashboardUrl: string;
}

export interface WeeklyDigestEmailInput {
  to: string;
  parentName: string | null;
  childName: string | null;
  summaryText: string;
  dashboardUrl: string;
}

export interface SafetyAlertEmailInput {
  to: string;
  parentName: string | null;
  childName: string;
  dashboardUrl: string;
}

export interface Mailer {
  configured: boolean;
  sendConsentEmail(input: ConsentEmailInput): Promise<boolean>;
  sendWeeklyDigestEmail(input: WeeklyDigestEmailInput): Promise<boolean>;
  sendSafetyAlertEmail(input: SafetyAlertEmailInput): Promise<boolean>;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function createMailer(env: Env): Mailer {
  const host = env.SMTP_HOST.trim();
  const from = env.SMTP_FROM.trim();
  if (host.length === 0 || from.length === 0) {
    return {
      configured: false,
      async sendConsentEmail() {
        return false;
      },
      async sendWeeklyDigestEmail() {
        return false;
      },
      async sendSafetyAlertEmail() {
        return false;
      },
    };
  }
  const user = env.SMTP_USER.trim();
  const transporter = nodemailer.createTransport({
    host,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    // تایم‌اوت صریح: SMTP بدتنظیم نباید درخواست ثبت رضایت را بی‌نهایت معطل کند.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    ...(user.length > 0 ? { auth: { user, pass: env.SMTP_PASS } } : {}),
  });
  return {
    configured: true,
    async sendConsentEmail(input) {
      const childName = input.childName && input.childName.trim().length > 0 ? input.childName.trim() : "فرزند شما";
      const text = [
        "سلام،",
        `رضایت والد برای حساب «${childName}» در دانا امروز ثبت شد (زمان ثبت: ${input.consentAtIso}).`,
        "اگر شما این رضایت را نداده‌اید، لینک والد را از داشبورد والد قطع کنید یا با پشتیبانی تماس بگیرید.",
        `داشبورد والد: ${input.dashboardUrl}`,
      ].join("\n");
      const html = `<p>سلام،</p><p>رضایت والد برای حساب «${escapeHtml(childName)}» در دانا امروز ثبت شد (زمان ثبت: ${escapeHtml(input.consentAtIso)}).</p><p>اگر شما این رضایت را نداده‌اید، لینک والد را از داشبورد والد قطع کنید یا با پشتیبانی تماس بگیرید.</p><p><a href="${escapeHtml(input.dashboardUrl)}">داشبورد والد</a></p>`;
      await transporter.sendMail({
        from,
        to: input.to,
        subject: "ثبت رضایت والد در دانا",
        text,
        html,
      });
      return true;
    },
    async sendWeeklyDigestEmail(input) {
      const parentName = input.parentName && input.parentName.trim().length > 0 ? input.parentName.trim() : "والد گرامی";
      const childName = input.childName && input.childName.trim().length > 0 ? input.childName.trim() : "فرزند شما";
      const text = [
        `سلام ${parentName}،`,
        `این خلاصه هفتگی پیشرفت «${childName}» در دانا است:`,
        input.summaryText,
        `برای مشاهده جزئیات به داشبورد والد سر بزنید: ${input.dashboardUrl}`,
        "برای قطع این ایمیل‌ها، تنظیم اعلان هفتگی همان فرزند را در داشبورد والد خاموش کنید.",
      ].join("\n");
      const html = `<p>سلام ${escapeHtml(parentName)}،</p><p>این خلاصه هفتگی پیشرفت «${escapeHtml(childName)}» در دانا است:</p><p>${escapeHtml(input.summaryText).replaceAll("\n", "<br>")}</p><p><a href="${escapeHtml(input.dashboardUrl)}">داشبورد والد</a></p><p style="font-size:12px;color:#666">برای قطع این ایمیل‌ها، تنظیم اعلان هفتگی همان فرزند را در داشبورد والد خاموش کنید.</p>`;
      await transporter.sendMail({
        from,
        to: input.to,
        subject: `خلاصه هفتگی پیشرفت ${childName} در دانا`,
        text,
        html,
      });
      return true;
    },
    async sendSafetyAlertEmail(input) {
      const parentName = input.parentName?.trim() || "والد گرامی";
      // عمداً هیچ نقل‌قولی از پیام کودک در ایمیل نیست؛ فقط هشدار و راه تماس.
      const text = [
        `سلام ${parentName}،`,
        `«${input.childName}» پیامی با نشانه‌های خطر در دانا فرستاده است. لطفاً همین حالا با او صحبت کنید.`,
        "اگر فکر می‌کنید خطر فوری است با اورژانس اجتماعی ۱۲۳ یا صدای مشاور ۱۴۸۰ (اورژانس ۱۱۵) تماس بگیرید.",
        `داشبورد والد: ${input.dashboardUrl}`,
        "محتوای پیام برای حفظ حریم خصوصی نمایش داده نمی‌شود.",
      ].join("\n");
      const html = `<p>سلام ${escapeHtml(parentName)}،</p><p>«${escapeHtml(input.childName)}» پیامی با نشانه‌های خطر در دانا فرستاده است. لطفاً همین حالا با او صحبت کنید.</p><p>اگر فکر می‌کنید خطر فوری است با اورژانس اجتماعی ۱۲۳ یا صدای مشاور ۱۴۸۰ (اورژانس ۱۱۵) تماس بگیرید.</p><p><a href="${escapeHtml(input.dashboardUrl)}">داشبورد والد</a></p><p style="font-size:12px;color:#666">محتوای پیام برای حفظ حریم خصوصی نمایش داده نمی‌شود.</p>`;
      await transporter.sendMail({
        from,
        to: input.to,
        subject: `هشدار ایمنی دربارهٔ ${input.childName} در دانا`,
        text,
        html,
      });
      return true;
    },
  };
}
