/** پیمایش امن مسیر POSIX برای نام فایل‌های داخل بسته (بدون وابستگی به Node path). */
export const PosixPath = {
  normalize(input: string): string {
    const segments: string[] = [];
    for (const part of input.split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") {
        if (segments.length === 0) return "";
        segments.pop();
        continue;
      }
      segments.push(part);
    }
    return segments.join("/");
  },
};
