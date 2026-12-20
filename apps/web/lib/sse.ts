/** خواندن جریان SSE از پاسخ fetch (بدون EventSource چون نیاز به هدر Authorization دارد). */

export interface SseEvent {
  event: string;
  data: string;
  id?: string;
}

export function parseSseBlock(raw: string): SseEvent | null {
  let event = "message";
  let id: string | undefined;
  const dataLines: string[] = [];

  for (const line of raw.split(/\r?\n/)) {
    if (line.length === 0 || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);

    if (field === "event") event = value;
    else if (field === "data") dataLines.push(value);
    else if (field === "id") id = value;
  }

  if (dataLines.length === 0 && event === "message") return null;
  return { event, data: dataLines.join("\n"), ...(id ? { id } : {}) };
}

export async function* readSse(
  response: Response,
): AsyncGenerator<SseEvent, void, void> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let boundary = buffer.search(/\r?\n\r?\n/);
      while (boundary !== -1) {
        const raw = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, "");
        const event = parseSseBlock(raw);
        if (event) yield event;
        boundary = buffer.search(/\r?\n\r?\n/);
      }
    }

    buffer += decoder.decode();
    const last = parseSseBlock(buffer);
    if (last) yield last;
  } finally {
    reader.releaseLock();
  }
}

/**
 * استخراج متن توکن از داده‌ی SSE.
 * سرور ممکن است رشته خام یا JSON مثل {text} / {delta} / {content} بفرستد.
 */
export function extractTokenText(data: string): string | null {
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as unknown;
    if (typeof parsed === "string") return parsed;
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      for (const key of ["text", "delta", "content", "token"]) {
        const value = record[key];
        if (typeof value === "string") return value;
      }
    }
    return null;
  } catch {
    return data;
  }
}
