import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * سرو /.well-known/assetlinks.json از روی تنظیم عمومی ادمین در API.
 * این مسیر باید روی همان دامنهٔ TWA و بدون احراز هویت در دسترس باشد؛ اگر API
 * در دسترس نباشد آرایهٔ خالی برمی‌گردد تا cert verification اندروید خطای HTML نگیرد.
 */
export async function GET() {
  const base = (
    process.env.API_INTERNAL_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://127.0.0.1:3001/v1"
  ).replace(/\/+$/, "");
  try {
    const response = await fetch(`${base}/meta/assetlinks`, {
      cache: "no-store",
      headers: { accept: "application/json" },
    });
    if (!response.ok) throw new Error(`assetlinks API ${response.status}`);
    const body = (await response.json()) as unknown;
    return NextResponse.json(Array.isArray(body) ? body : [], {
      headers: { "cache-control": "public, max-age=300" },
    });
  } catch {
    return NextResponse.json([], {
      status: 200,
      headers: { "cache-control": "no-store" },
    });
  }
}
