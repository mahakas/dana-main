/**
 * رجیستری سبک Prometheus بدون وابستگی خارجی (فاز ۹، سند ۲۰ §۱۶٫۴).
 * متریک‌ها: شمارش درخواست‌ها، هیستوگرام تأخیر HTTP با سطل‌های مرسوم،
 * وضعیت دیتابیس، حافظه و uptime. متن خروجی قالب exposition متنی Prometheus است.
 */

const BUCKETS = [0.05, 0.1, 0.25, 0.5, 0.8, 1, 2, 5] as const;

interface HistogramState {
  buckets: number[];
  sum: number;
  count: number;
}

function labelKey(labels: Record<string, string>): string {
  return Object.keys(labels)
    .sort()
    .map((key) => `${key}="${String(labels[key]).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ")}"`)
    .join(",");
}

export class MetricsRegistry {
  private readonly requestCounts = new Map<string, number>();
  private readonly histograms = new Map<string, HistogramState>();
  private readonly gauges = new Map<string, number>();
  private readonly counters = new Map<string, number>();
  private readonly startedAt = Date.now();

  observeRequest(method: string, route: string, status: number, durationSeconds: number): void {
    const labels = { method: method.toUpperCase(), route, status: String(status) };
    const countKey = labelKey(labels);
    this.requestCounts.set(countKey, (this.requestCounts.get(countKey) ?? 0) + 1);
    // درخواست‌های بدون مسیر ثبت‌شده (404) کارتینالیتی را با route ثابت نگه می‌دارند.
    const routeLabels = { method: labels.method, route };
    const histKey = labelKey(routeLabels);
    let histogram = this.histograms.get(histKey);
    if (!histogram) {
      histogram = { buckets: BUCKETS.map(() => 0), sum: 0, count: 0 };
      this.histograms.set(histKey, histogram);
    }
    const safeDuration = Number.isFinite(durationSeconds) && durationSeconds >= 0 ? durationSeconds : 0;
    for (let index = 0; index < BUCKETS.length; index += 1) {
      if (safeDuration <= (BUCKETS[index] ?? Infinity)) histogram.buckets[index] = (histogram.buckets[index] ?? 0) + 1;
    }
    histogram.sum += safeDuration;
    histogram.count += 1;
  }

  setGauge(name: string, value: number, labels: Record<string, string> = {}): void {
    const metric = this.sanitizeName(name);
    this.gauges.set(`${metric}{${labelKey(labels)}}`, value);
  }

  incCounter(name: string, labels: Record<string, string> = {}, value = 1): void {
    const metric = this.sanitizeName(name);
    const key = `${metric}{${labelKey(labels)}}`;
    this.counters.set(key, (this.counters.get(key) ?? 0) + value);
  }

  private sanitizeName(name: string): string {
    return name.replace(/[^a-zA-Z0-9_:]/g, "_");
  }

  render(): string {
    const lines: string[] = [];
    lines.push("# HELP dana_http_requests_total Total HTTP requests handled by the API.");
    lines.push("# TYPE dana_http_requests_total counter");
    for (const [key, value] of this.requestCounts) {
      lines.push(`dana_http_requests_total{${key}} ${value}`);
    }
    lines.push("# HELP dana_http_request_duration_seconds HTTP request duration in seconds.");
    lines.push("# TYPE dana_http_request_duration_seconds histogram");
    for (const [key, histogram] of this.histograms) {
      const labels = key ? `${key},` : "";
      for (let index = 0; index < BUCKETS.length; index += 1) {
        lines.push(
          `dana_http_request_duration_seconds_bucket{${labels}le="${BUCKETS[index]}"} ${histogram.buckets[index] ?? 0}`,
        );
      }
      lines.push(`dana_http_request_duration_seconds_bucket{${labels}le="+Inf"} ${histogram.count}`);
      lines.push(`dana_http_request_duration_seconds_sum{${key}} ${histogram.sum.toFixed(6)}`);
      lines.push(`dana_http_request_duration_seconds_count{${key}} ${histogram.count}`);
    }
    lines.push("# HELP dana_process_uptime_seconds Process uptime in seconds.");
    lines.push("# TYPE dana_process_uptime_seconds gauge");
    lines.push(`dana_process_uptime_seconds ${Math.floor((Date.now() - this.startedAt) / 1000)}`);
    const memory = process.memoryUsage();
    lines.push("# HELP dana_process_resident_memory_bytes Resident set size in bytes.");
    lines.push("# TYPE dana_process_resident_memory_bytes gauge");
    lines.push(`dana_process_resident_memory_bytes ${memory.rss}`);
    lines.push("# HELP dana_process_heap_used_bytes Heap used in bytes.");
    lines.push("# TYPE dana_process_heap_used_bytes gauge");
    lines.push(`dana_process_heap_used_bytes ${memory.heapUsed}`);
    for (const [key, value] of this.counters) {
      const name = key.slice(0, key.indexOf("{"));
      lines.push(`# TYPE ${name} counter`);
      lines.push(`${key} ${value}`);
    }
    for (const [key, value] of this.gauges) {
      const name = key.slice(0, key.indexOf("{"));
      lines.push(`# TYPE ${name} gauge`);
      lines.push(`${key} ${value}`);
    }
    return `${lines.join("\n")}\n`;
  }
}
