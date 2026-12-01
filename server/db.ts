/**
 * The leads API's view of its database: four calls, written once in SQL that SQLite (Cloudflare D1)
 * and Postgres (Neon on Vercel, Netlify Database) both run. Parameters are numbered (?1, ?2…);
 * times are computed here and passed in, never with a database's own date functions.
 */
export type Param = string | number | null;

export interface Db {
  /** The first row, or null. */
  first<T>(sql: string, ...params: Param[]): Promise<T | null>;
  all<T>(sql: string, ...params: Param[]): Promise<T[]>;
  run(sql: string, ...params: Param[]): Promise<void>;
  /** A moment written the way this database stores created_at, for comparisons and inserts. */
  time(at: Date): string;
}

/** Now, as the database stores it. */
export const now = (db: Db): string => db.time(new Date());

/** That many minutes ago, as the database stores it. */
export const minutesAgo = (db: Db, minutes: number): string => db.time(new Date(Date.now() - minutes * 60_000));

/** Today's date in UTC (YYYY-MM-DD). */
export const today = (): string => new Date().toISOString().slice(0, 10);

/** SQLite's datetime('now') format, which the D1 schema's defaults use: "2026-12-01 09:30:00". */
export const sqliteTime = (at: Date): string => at.toISOString().slice(0, 19).replace("T", " ");

/** Runs a query and returns its rows, e.g. Neon's `sql.query` or a pg Pool's `query`. */
export type PostgresQuery = (text: string, params: Param[]) => Promise<Record<string, unknown>[]>;

/** A Postgres database (Neon on Vercel, Netlify Database): ?1 placeholders become $1. */
export function postgres(query: PostgresQuery): Db {
  const exec = (sql: string, params: Param[]) => query(sql.replace(/\?(\d+)/gu, "$$$1"), params);
  return {
    first: async <T>(sql: string, ...params: Param[]) => ((await exec(sql, params))[0] as T | undefined) ?? null,
    all: async <T>(sql: string, ...params: Param[]) => (await exec(sql, params)) as T[],
    run: async (sql: string, ...params: Param[]) => {
      await exec(sql, params);
    },
    time: (at: Date) => at.toISOString(),
  };
}
