"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Input } from "./Input";
import type { Locale } from "@/lib/i18n";
import { isoToJalali, jalaliMonthLength, jalaliToIso } from "@/lib/jalali";
import { useMessages } from "@/lib/locale-context";
import { normalizeDigits } from "@/lib/format";

const FA_MONTHS = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/**
 * فیلد تاریخ هماهنگ با زبان: در انگلیسی ورودی میلادی مرورگر، در فارسی
 * سه گزینهٔ سال/ماه/روز شمسی. مقدار ذخیره‌شده همیشه میلادی (YYYY-MM-DD) است
 * تا API و پایگاه داده یکسان بمانند.
 */
export function DateField({
  label,
  hint,
  value,
  onChange,
  locale,
  minJalaliYear = 1300,
  allowFuture = false,
  compact = false,
}: {
  label: string;
  hint?: string;
  /** ISO میلادی YYYY-MM-DD یا رشتهٔ خالی. */
  value: string;
  onChange: (iso: string) => void;
  locale: Locale;
  minJalaliYear?: number;
  /** برای تاریخ‌های آینده (مثل تاریخ امتحان) سقف «امروز» گذاشته نشود. */
  allowFuture?: boolean;
  /** نمایش فشرده برای نوارهای فیلتر. */
  compact?: boolean;
}) {
  if (locale === "en") {
    return (
      <Input
        label={label}
        hint={hint}
        type="date"
        dir="ltr"
        max={allowFuture ? undefined : todayIso()}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={compact ? "h-9 text-xs" : undefined}
      />
    );
  }
  return (
    <JalaliDateField
      label={label}
      hint={hint}
      value={value}
      onChange={onChange}
      minJalaliYear={minJalaliYear}
      allowFuture={allowFuture}
      compact={compact}
    />
  );
}

interface Parts {
  jy: number | null;
  jm: number | null;
  jd: number | null;
}

function partsFromIso(iso: string): Parts {
  const jalali = isoToJalali(iso);
  return { jy: jalali?.jy ?? null, jm: jalali?.jm ?? null, jd: jalali?.jd ?? null };
}

function isoFromParts(parts: Parts): string {
  return parts.jy && parts.jm && parts.jd ? jalaliToIso(parts.jy, parts.jm, parts.jd) : "";
}

function JalaliDateField({
  label,
  hint,
  value,
  onChange,
  minJalaliYear,
  allowFuture,
  compact,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (iso: string) => void;
  minJalaliYear: number;
  allowFuture: boolean;
  compact: boolean;
}) {
  const m = useMessages();
  const id = useId();
  const today = useMemo(() => {
    const now = new Date();
    return isoToJalali(todayIso()) ?? {
      jy: now.getFullYear() - 621,
      jm: now.getMonth() + 1,
      jd: now.getDate(),
    };
  }, []);
  const [parts, setParts] = useState<Parts>(() => partsFromIso(value));

  // مقدار بیرونی (بارگذاری پروفایل یا پاک شدن) را همگام می‌کند، ولی انتخاب
  // نیمه‌کارهٔ کاربر را پاک نمی‌کند: تا وقتی تاریخ کامل نشده، هر دو طرف خالی‌اند.
  useEffect(() => {
    const fromValue = partsFromIso(value);
    if (
      fromValue.jy !== parts.jy ||
      fromValue.jm !== parts.jm ||
      fromValue.jd !== parts.jd
    ) {
      setParts(fromValue);
    }
    // فقط با عوض شدن مقدار بیرونی بررسی می‌شود.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const years: number[] = [];
  const maxYear = today.jy + (allowFuture ? 3 : 0);
  for (let year = maxYear; year >= minJalaliYear; year -= 1) years.push(year);
  const monthLength =
    parts.jy && parts.jm ? jalaliMonthLength(parts.jy, parts.jm) : 31;
  const days = Array.from({ length: monthLength }, (_, index) => index + 1);
  const hasAny = parts.jy !== null || parts.jm !== null || parts.jd !== null;

  function update(next: Partial<Parts>) {
    const merged: Parts = { ...parts, ...next };
    if (merged.jy && merged.jm && merged.jd && merged.jd > jalaliMonthLength(merged.jy, merged.jm)) {
      merged.jd = jalaliMonthLength(merged.jy, merged.jm);
    }
    setParts(merged);
    onChange(isoFromParts(merged));
  }

  const selectClass = compact
    ? "h-9 w-full rounded-md border border-border bg-surface px-1.5 text-xs text-text transition-all duration-200 hover:border-border-strong focus:border-primary focus:outline-none"
    : "h-11 w-full rounded-[12px] border border-border bg-surface-2/45 px-2.5 text-sm text-text transition-all duration-200 hover:border-border-strong focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12";

  return (
    <div className={compact ? "flex w-full flex-col gap-1" : "flex w-full flex-col gap-1.5"}>
      <span
        className={compact ? "text-[11px] font-semibold text-text-muted" : "text-sm font-semibold text-text"}
        id={`${id}-label`}
      >
        {label}
      </span>
      <div
        className={compact ? "grid grid-cols-[1.1fr_1.3fr_1fr] gap-1.5" : "grid grid-cols-[1.1fr_1.3fr_1fr] gap-2"}
        role="group"
        aria-labelledby={`${id}-label`}
      >
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-text-muted">{m.profile.dateYear}</span>
          <select
            aria-label={m.profile.dateYear}
            className={selectClass}
            value={parts.jy ?? ""}
            onChange={(event) =>
              update({ jy: event.target.value ? Number(normalizeDigits(event.target.value)) : null })
            }
          >
            <option value="">—</option>
            {years.map((year) => (
              <option key={year} value={year}>
                {year.toLocaleString("fa-IR", { useGrouping: false })}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-text-muted">{m.profile.dateMonth}</span>
          <select
            aria-label={m.profile.dateMonth}
            className={selectClass}
            value={parts.jm ?? ""}
            onChange={(event) =>
              update({ jm: event.target.value ? Number(normalizeDigits(event.target.value)) : null })
            }
          >
            <option value="">—</option>
            {FA_MONTHS.map((month, index) => (
              <option key={month} value={index + 1}>
                {month}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-text-muted">{m.profile.dateDay}</span>
          <select
            aria-label={m.profile.dateDay}
            className={selectClass}
            value={parts.jd ?? ""}
            onChange={(event) =>
              update({ jd: event.target.value ? Number(normalizeDigits(event.target.value)) : null })
            }
          >
            <option value="">—</option>
            {days.map((day) => (
              <option key={day} value={day}>
                {day.toLocaleString("fa-IR", { useGrouping: false })}
              </option>
            ))}
          </select>
        </label>
      </div>
      {hasAny ? (
        <button
          type="button"
          onClick={() => {
            setParts({ jy: null, jm: null, jd: null });
            onChange("");
          }}
          className="inline-flex min-h-11 items-center self-start text-xs font-bold text-text-muted underline-offset-4 transition-colors hover:text-danger hover:underline sm:min-h-0"
        >
          {m.profile.dateClear}
        </button>
      ) : null}
      {hint ? <p className="text-xs leading-6 text-text-muted">{hint}</p> : null}
    </div>
  );
}
