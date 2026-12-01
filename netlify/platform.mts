/**
 * What both Netlify functions (api.mts, daily.mts) need: the Postgres database and the settings
 * from the site's environment variables. The database is Netlify Database when it is turned on for
 * the project (`npm install @netlify/database` and deploy: Netlify sets NETLIFY_DB_URL and applies
 * netlify/database/migrations/), otherwise the Neon database in DATABASE_URL.
 */
import { neon } from "@neondatabase/serverless";
import { type Db, type ServerEnv, postgres } from "../server/index.js";

const env = (): ServerEnv & { NETLIFY_DB_URL?: string; DATABASE_URL?: string } => Netlify.env.toObject();

/** The connection string: Netlify Database's, else DATABASE_URL. */
export const databaseUrl = (): string | undefined => env().NETLIFY_DB_URL || env().DATABASE_URL || undefined;

let db: Db | undefined;

/** The project's database, or null while none is connected. */
export function database(): Db | null {
  if (db) return db;
  const url = databaseUrl();
  if (!url) {
    console.error("[smoketest] No database: turn on Netlify Database or set DATABASE_URL (README → \"Going live on Netlify\").");
    return null;
  }
  const sql = neon(url);
  db = postgres((text, params) => sql.query(text, params) as Promise<Record<string, unknown>[]>);
  return db;
}

/** Settings from the site's environment variables; without IP_HASH_SALT the database URL (a secret) keys the IP hashes. */
export function serverEnv(): ServerEnv {
  const settings = env();
  return { ...settings, IP_HASH_SALT: settings.IP_HASH_SALT || databaseUrl() };
}
