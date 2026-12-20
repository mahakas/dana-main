import pg from "pg";

/**
 * رابط حداقلی دیتابیس که در تست‌ها با پیاده‌سازی درون‌حافظه‌ای جایگزین می‌شود.
 * تمام مبالغ به ریال و در ستون‌های BIGINT ذخیره می‌شوند؛ pg آن‌ها را string برمی‌گرداند.
 */
export interface Db {
  query<R = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: R[]; rowCount: number | null }>;
  /**
   * اجرای چند کوئری روی یک اتصال در تراکنش؛ برای قفل مشورتی و رزرو اتمیک سهمیه.
   * در پیاده‌سازی ساختگی تست بدون BEGIN/COMMIT واقعی اجرا می‌شود.
   */
  transaction?<T>(work: (tx: Db) => Promise<T>): Promise<T>;
  /** بستن اتصال‌ها؛ در پیاده‌سازی ساختگی تست لازم نیست. */
  close?(): Promise<void>;
}

/** خطای نقض یکتایی Postgres (23505) */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

export function createDb(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });
  const queryOn = (
    runner: Pick<pg.PoolClient, "query">,
  ): Db["query"] =>
    async <R = Record<string, unknown>>(text: string, values?: unknown[]) => {
      const result = await runner.query(text, values);
      return { rows: result.rows as R[], rowCount: result.rowCount };
    };
  return {
    query: queryOn(pool),
    transaction: async <T>(work: (tx: Db) => Promise<T>) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const tx: Db = { query: queryOn(client) };
        const value = await work(tx);
        await client.query("COMMIT");
        return value;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // خطای rollback نباید خطای اصلی را بپوشاند؛ اتصال در finally آزاد می‌شود.
        }
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
