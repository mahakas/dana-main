/**
 * همگام‌سازی نشست بین تب‌های همین خاستگاه.
 *
 * هر تب توکن دسترسی را فقط در حافظهٔ خودش نگه می‌دارد؛ پس وقتی در یک تب
 * وارد یا خارج می‌شوی، تب‌های دیگر باید بفهمند و نشست را از نو برقرار کنند.
 * BroadcastChannel استاندارد و سبک همین کار را می‌کند (MDN)؛ در مرورگرهای
 * قدیمی که آن را ندارند، رویداد `storage` همان پیام را می‌رساند.
 */
export type SessionEventType = "login" | "logout" | "expired";

export interface SessionEvent {
  type: SessionEventType;
  at: number;
  id: string;
}

type SessionEventHandler = (event: SessionEvent) => void;

const CHANNEL_NAME = "dana.session";
const STORAGE_KEY = "dana.session.event";
const MAX_SEEN_EVENTS = 50;

const handlers = new Set<SessionEventHandler>();
const seen = new Set<string>();

let channel: BroadcastChannel | null = null;
let storageListening = false;
let subscribers = 0;

function isSessionEvent(value: unknown): value is SessionEvent {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<SessionEvent>;
  return (
    (candidate.type === "login" || candidate.type === "logout" || candidate.type === "expired") &&
    typeof candidate.at === "number" &&
    typeof candidate.id === "string"
  );
}

function dispatch(value: unknown): void {
  if (!isSessionEvent(value) || seen.has(value.id)) return;
  seen.add(value.id);
  if (seen.size > MAX_SEEN_EVENTS) {
    const oldest = seen.values().next().value;
    if (oldest) seen.delete(oldest);
  }
  for (const handler of handlers) {
    try {
      handler(value);
    } catch {
      // خطای یک شنونده نباید بقیه تب‌ها یا رابط را بشکند.
    }
  }
}

function listenStorage(): void {
  if (storageListening || typeof window === "undefined") return;
  storageListening = true;
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      dispatch(JSON.parse(event.newValue) as unknown);
    } catch {
      // پیام خراب را نادیده بگیر.
    }
  });
}

function ensureChannel(): void {
  if (typeof window === "undefined" || channel) return;
  if (typeof BroadcastChannel === "undefined") {
    listenStorage();
    return;
  }
  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<unknown>) => dispatch(event.data);
  } catch {
    channel = null;
    listenStorage();
  }
}

/** انتشار یک رویداد نشست برای تب‌های دیگر (تب فرستنده پیام را نمی‌گیرد). */
export function publishSessionEvent(type: SessionEventType): void {
  if (typeof window === "undefined") return;
  const event: SessionEvent = {
    type,
    at: Date.now(),
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
  };

  ensureChannel();
  if (channel) {
    try {
      channel.postMessage(event);
      return;
    } catch {
      // اگر کانال بسته/غیرفعال شد، به مسیر storage برمی‌گردیم.
      channel = null;
    }
  }

  listenStorage();
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(event));
  } catch {
    // دسترسی به حافظهٔ محلی بسته است؛ همگام‌سازی بین تب‌ها اختیاری است.
  }
}

/** اشتراک در رویدادهای نشست؛ تابع بازگشتی برای لغو اشتراک برمی‌گرداند. */
export function subscribeSessionEvents(handler: SessionEventHandler): () => void {
  ensureChannel();
  listenStorage();
  handlers.add(handler);
  subscribers += 1;
  return () => {
    handlers.delete(handler);
    subscribers = Math.max(0, subscribers - 1);
    if (subscribers === 0 && channel) {
      channel.close();
      channel = null;
    }
  };
}
