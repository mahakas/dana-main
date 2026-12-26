/**
 * حداقل تایپ‌های محیط اجرای Node برای این پکیج.
 *
 * ریشهٔ مخزن هنوز `@types/node` نصب نکرده و `lib` در tsconfig فقط ES2023 است؛
 * این اعلان‌ها فقط چیزی را تایپ می‌کنند که در Node 22 واقعاً وجود دارد
 * (`fetch`، `TextDecoder` و `process.env`). اگر روزی `@types/node` اضافه شود،
 * این فایل باید حذف شود.
 */

declare const process: {
  env: Record<string, string | undefined>;
};

interface DanaFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly body: {
    getReader(): {
      read(): Promise<{ done: boolean; value?: Uint8Array }>;
      cancel?: () => Promise<unknown>;
    };
  } | null;
  text(): Promise<string>;
  json(): Promise<unknown>;
}

declare function fetch(
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  },
): Promise<DanaFetchResponse>;

declare class TextDecoder {
  constructor(label?: string);
  decode(input?: Uint8Array, options?: { stream?: boolean }): string;
}
