"use client";

import { useEffect, useState } from "react";
import { apiFetchBlob } from "@/lib/api";
import { useMessages } from "@/lib/locale-context";

/**
 * نمایش امن تصویر کتاب/درس. بایت‌ها با احراز هویت از API گرفته می‌شوند و
 * در صورت خطا (حذف asset، دسترسی نداشتن یا قطعی) به‌جای تصویر شکسته پیام جایگزین نشان داده می‌شود.
 */
export function SchoolImage({
  src,
  alt,
  caption,
  className,
}: {
  src: string;
  alt: string;
  caption?: string;
  className?: string;
}) {
  const m = useMessages();
  const t = m.school;
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    setFailed(false);
    setObjectUrl(null);
    const path = src.startsWith("/v1/") ? src.slice(3) : src;
    apiFetchBlob(path)
      .then((blob) => {
        if (cancelled) return;
        created = URL.createObjectURL(blob);
        setObjectUrl(created);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [src]);

  if (failed) {
    return (
      <div role="img" aria-label={alt || t.imageUnavailable} className="rounded-[12px] border border-dashed border-border bg-surface-2/40 px-3 py-4 text-center text-[11px] text-text-muted">
        {t.imageUnavailable}
      </div>
    );
  }
  return (
    <figure className={className}>
      {objectUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={objectUrl} alt={alt || caption || t.studentLessonImages} loading="lazy" className="max-h-[420px] w-auto max-w-full rounded-[12px] border border-border object-contain" />
      ) : (
        <div className="grid min-h-24 place-items-center rounded-[12px] border border-border bg-surface-2/40 text-[11px] text-text-muted">
          {t.imageLoading}
        </div>
      )}
      {caption || alt ? (
        <figcaption className="mt-1.5 text-[11px] leading-5 text-text-muted">{caption || alt}</figcaption>
      ) : null}
    </figure>
  );
}
