/**
 * Vercel entry: one Vercel Function answers /api/* (vercel.json rewrites those paths here) with
 * the leads API (server/) on Neon Postgres, added to the project from the Vercel Marketplace
 * (it sets DATABASE_URL). The daily job is a Vercel Cron Job calling /api/daily with CRON_SECRET.
 */
import { neon } from "@neondatabase/serverless";
import { waitUntil } from "@vercel/functions";
import { type Db, type Platform, type ServerEnv, daily, handle, postgres } from "../server/index.js";

/** The project's environment variables (Vercel runs this on Node.js). */
const env = (globalThis as unknown as { process: { env: ServerEnv & { DATABASE_URL?: string; CRON_SECRET?: string } } }).process.env;

let db: Db | undefined;
function database(): Db | null {
  if (!env.DATABASE_URL) return null;
  if (!db) {
    const sql = neon(env.DATABASE_URL);
    db = postgres((text, params) => sql.query(text, params) as Promise<Record<string, unknown>[]>);
  }
  return db;
}

const unavailable = (what: string) => {
  console.error(`[smoketest] ${what}: see README → "Going live on Vercel".`);
  return Response.json({ ok: false, error: "not-configured" }, { status: 503, headers: { "Cache-Control": "no-store" } });
};

export default {
  async fetch(request: Request): Promise<Response> {
    // vercel.json sends /api/<route> here as /api?route=<route>; the API routes by the public path.
    const url = new URL(request.url);
    const route = url.searchParams.get("route");
    if (route !== null && /^\/api\/?$/u.test(url.pathname)) {
      url.pathname = `/api/${route}`;
      url.searchParams.delete("route");
      request = new Request(url, request);
    }
    const store = database();
    if (!store) return unavailable("DATABASE_URL is not set (connect a Neon database to the project)");
    const platform: Platform = {
      db: store,
      // Without IP_HASH_SALT, the database URL (a secret of this project) keys the IP hashes.
      env: { ...env, IP_HASH_SALT: env.IP_HASH_SALT || env.DATABASE_URL },
      ip: request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      waitUntil,
    };
    if (url.pathname.replace(/\/+$/u, "") === "/api/daily") {
      if (!env.CRON_SECRET) return unavailable("CRON_SECRET is not set, so the daily job cannot run");
      if (request.headers.get("Authorization") !== `Bearer ${env.CRON_SECRET}`) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      await daily(platform);
      return Response.json({ ok: true });
    }
    return handle(request, platform);
  },
};
