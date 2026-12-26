/**
 * پل سازگاری نوعی با @dana/ai.
 *
 * پکیج AI برای تایپ‌های محیط اجرای Node از `globals.d.ts` خودش استفاده می‌کند که
 * فقط در tsconfig همان پکیج بارگذاری می‌شود؛ وقتی پکیج از بیرون import شود،
 * این نام‌های محیطی در برنامه مصرف‌کننده وجود ندارند. این اعلان حداقلی فقط همان
 * نام مورد استفاده در کد پکیج را تأمین می‌کند و هیچ ماژولی را سایه نمی‌اندازد.
 * اگر پکیج AI اعلان‌هایش را از فایل واردشده ارجاع دهد، این فایل قابل حذف است.
 */
interface DanaFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly body: {
    getReader(): {
      read(): Promise<{ done: boolean; value?: Uint8Array }>;
    };
  } | null;
  text(): Promise<string>;
  json(): Promise<unknown>;
}
