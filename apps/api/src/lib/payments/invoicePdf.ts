import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export interface InvoicePdfData {
  number: string;
  buyerName: string;
  title: string;
  /** مبلغ کل پرداختی مشتری به ریال (شامل مالیات). */
  totalRial: bigint;
  discountRial: bigint;
  amountRial: bigint;
  /** درصد مالیات بر ارزش افزوده (تنظیم ادمین؛ نمایش تفکیک در فاکتور). */
  vatPercent: number;
  refId?: string | null;
  /** برچسب تاریخ صدور به تقویم جلالی، آماده نمایش. */
  issuedAtLabel: string;
}

export type InvoicePdfGenerator = (data: InvoicePdfData) => Promise<Buffer>;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** ریال → تومان با جداکننده هزارگان فارسی، بدون float. */
export function formatTomanFa(rial: bigint): string {
  const toman = rial / 10n;
  const grouped = toman
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",")
    .replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)] ?? d)
    .replaceAll(",", "٬");
  return `${grouped} تومان`;
}

export function buildInvoiceHtml(data: InvoicePdfData): string {
  const vat = Math.min(30, Math.max(0, Math.trunc(data.vatPercent)));
  const netRial = (data.totalRial * 100n) / BigInt(100 + vat);
  const vatRial = data.totalRial - netRial;
  const rows: Array<[string, string]> = [
    ["شماره فاکتور", data.number],
    ["تاریخ صدور", data.issuedAtLabel],
    ["خریدار", data.buyerName],
    ["عنوان سفارش", data.title],
    ["مبلغ قبل از تخفیف", formatTomanFa(data.amountRial)],
    ["تخفیف", formatTomanFa(data.discountRial)],
    [`مبلغ بدون مالیات (افزودن ${vat}٪ مالیات)`, formatTomanFa(netRial)],
    ["مالیات بر ارزش افزوده", formatTomanFa(vatRial)],
    ["جمع قابل پرداخت", formatTomanFa(data.totalRial)],
  ];
  if (data.refId) rows.push(["شماره پیگیری درگاه", data.refId]);

  const bodyRows = rows
    .map(([label, value]) => {
      const strong = label === "جمع قابل پرداخت";
      return `<tr${strong ? ' class="total"' : ""}><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<style>
  @page { size: A4; margin: 2cm; }
  body { font-family: "Noto Sans Arabic", "DejaVu Sans", sans-serif; color: #1a1a1a; }
  h1 { font-size: 22px; text-align: center; margin-bottom: 4px; }
  .sub { text-align: center; color: #666; font-size: 12px; margin-bottom: 24px; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { border: 1px solid #ccc; padding: 10px 12px; }
  th { background: #f3f4f6; text-align: right; width: 42%; font-weight: 600; }
  td { text-align: left; }
  tr.total th, tr.total td { background: #eef2ff; font-weight: 800; font-size: 16px; }
  .note { margin-top: 16px; font-size: 11px; color: #777; text-align: center; }
</style>
</head>
<body>
<h1>فاکتور فروش دانا</h1>
<div class="sub">معلم هوشمند فارسی</div>
<table>
${bodyRows}
</table>
<div class="note">این فاکتور به‌صورت خودکار هنگام پرداخت موفق صادر شده است.</div>
</body>
</html>`;
}

/**
 * تولید PDF فارسی فاکتور با WeasyPrint روی همان سرور API اجرا می‌شود.
 * نبود python3/weasyprint روی میزبان یعنی خطای خوانا؛ مسیر دانلود هرگز
 * متن ساده را به‌جای PDF قالب نمی‌کند.
 */
export function runWeasyPrint(html: string): Promise<Buffer> {
  const scriptPath = fileURLToPath(new URL("./invoice_weasyprint.py", import.meta.url));
  return new Promise<Buffer>((resolve, reject) => {
    const child = spawn("python3", [scriptPath], { timeout: 30_000 });
    const chunks: Buffer[] = [];
    let total = 0;
    child.stdout.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > 16 * 1024 * 1024) {
        child.kill();
        reject(new Error("خروجی PDF بیش از حد بزرگ بود."));
        return;
      }
      chunks.push(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`WeasyPrint با کد ${code} خارج شد.`));
        return;
      }
      resolve(Buffer.concat(chunks));
    });
    child.stdin.write(html);
    child.stdin.end();
  });
}

export async function generateInvoicePdf(data: InvoicePdfData): Promise<Buffer> {
  const pdf = await runWeasyPrint(buildInvoiceHtml(data));
  if (!pdf.subarray(0, 5).toString("latin1").startsWith("%PDF-")) {
    throw new Error("خروجی PDF معتبر نبود.");
  }
  return pdf;
}
