/**
 * What both Netlify functions (api.mts, daily.mts) need: the project's Netlify Database and the
 * settings from its environment variables. Netlify creates the database on the first deploy
 * because `@netlify/database` is a dependency, and applies netlify/database/migrations/ on every deploy.
 */
import { getConnectionString, getDatabase } from "@netlify/database";
import { type Db, type ServerEnv, postgres } from "../server/index.js";

let db: Db | undefined;

/** The project's database, or null before Netlify has created it. */
export function database(): Db | null {
  if (db) return db;
  try {
    const connection = getDatabase();
    db = postgres(connection.driver === "serverless"
      ? (text, params) => connection.httpClient.query(text, params) as Promise<Record<string, unknown>[]>
      : async (text, params) => (await connection.pool.query(text, params)).rows);
    return db;
  } catch (error) {
    console.error("[smoketest] Netlify Database is not connected yet: see README → \"Going live on Netlify\".", error);
    return null;
  }
}

/** Settings from the site's environment variables; without IP_HASH_SALT the database URL (a secret) keys the IP hashes. */
export function serverEnv(): ServerEnv {
  const env: ServerEnv = Netlify.env.toObject();
  if (env.IP_HASH_SALT) return env;
  try {
    return { ...env, IP_HASH_SALT: getConnectionString() };
  } catch {
    return env;
  }
}
