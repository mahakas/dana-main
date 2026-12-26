import { z } from "zod";
import { ProblemError } from "./problem.js";

const CursorPayloadSchema = z.object({
  t: z.string().min(1),
  id: z.string().min(1),
});

export interface Cursor {
  /** زمان ایجاد رکورد (ISO) */
  createdAt: string;
  /** شناسه رکورد (uuid یا عدد bigserial به صورت رشته) */
  id: string;
}

export function encodeCursor(createdAt: Date | string, id: string | number): string {
  const t = createdAt instanceof Date ? createdAt.toISOString() : new Date(createdAt).toISOString();
  return Buffer.from(JSON.stringify({ t, id: String(id) }), "utf8").toString("base64url");
}

export function decodeCursor(raw?: string): Cursor | null {
  if (!raw) return null;
  try {
    const parsed = CursorPayloadSchema.parse(
      JSON.parse(Buffer.from(raw, "base64url").toString("utf8")),
    );
    return { createdAt: parsed.t, id: parsed.id };
  } catch {
    throw new ProblemError({
      status: 422,
      title: "درخواست نامعتبر",
      detail: "مقدار cursor معتبر نیست.",
    });
  }
}
