"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { StudySummaryDay } from "@/lib/types";
import type { Locale } from "@/lib/i18n";

/**
 * نمودار ستونی زمان مطالعه بر اساس دادهٔ واقعی /study/summary.
 * فقط وقتی دادهٔ واقعی وجود دارد رندر می‌شود؛ محورها با ارقام و روز محلی نمایش داده می‌شوند.
 */
export function StudyBarChart({
  days,
  locale,
  minutesLabel,
}: {
  days: StudySummaryDay[];
  locale: Locale;
  minutesLabel: string;
}) {
  const weekday = new Intl.DateTimeFormat(locale === "en" ? "en-US" : "fa-IR-u-ca-persian", {
    weekday: "short",
    timeZone: "UTC",
  });
  const data = days.map((entry) => {
    const date = new Date(`${entry.day}T12:00:00Z`);
    return {
      day: Number.isNaN(date.getTime()) ? entry.day : weekday.format(date),
      minutes: entry.minutes,
    };
  });
  const maxMinutes = Math.max(...data.map((item) => item.minutes), 0);
  const tickFormatter = (value: number) =>
    value.toLocaleString(locale === "en" ? "en-US" : "fa-IR");

  return (
    <div className="h-52 w-full" role="img" aria-label={minutesLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barCategoryGap="28%">
          <defs>
            <linearGradient id="dana-study-bar" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgb(var(--primary))" stopOpacity={0.95} />
              <stop offset="100%" stopColor="rgb(var(--iris))" stopOpacity={0.55} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="4 4" stroke="rgb(var(--border))" vertical={false} />
          <XAxis
            dataKey="day"
            tick={{ fontSize: 11, fill: "rgb(var(--text-muted))" }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            allowDecimals={false}
            domain={[0, Math.max(10, Math.ceil(maxMinutes / 10) * 10)]}
            tick={{ fontSize: 10, fill: "rgb(var(--text-muted))" }}
            axisLine={false}
            tickLine={false}
            tickFormatter={tickFormatter}
          />
          <Tooltip
            cursor={{ fill: "rgb(var(--primary) / 0.08)" }}
            contentStyle={{
              borderRadius: 14,
              border: "1px solid rgb(var(--border))",
              background: "rgb(var(--surface))",
              color: "rgb(var(--text))",
              fontSize: 12,
              direction: locale === "fa" ? "rtl" : "ltr",
            }}
            labelStyle={{ color: "rgb(var(--text-muted))", fontWeight: 700 }}
            formatter={(value) => [
              `${Number(value ?? 0).toLocaleString(locale === "en" ? "en-US" : "fa-IR")} ${minutesLabel}`,
              "",
            ]}
          />
          <Bar dataKey="minutes" fill="url(#dana-study-bar)" radius={[8, 8, 4, 4]} isAnimationActive animationDuration={700} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
