/**
 * Smoketest's leads API, the same on every host. Each host has a small entry that builds a
 * `Platform` (database, settings, visitor IP) and calls `handle` / `daily`:
 *   Cloudflare  worker/index.ts                 Worker + D1
 *   Vercel      api/index.js                    Vercel Function + Neon Postgres
 *   Netlify     netlify/functions/api.mts       Netlify Function + Netlify Database or Neon (Postgres)
 *
 *   POST /api/leads                    signup (waitlist, access, contact)
 *   GET  /api/confirm?token=           double opt-in link
 *   GET  /api/status?code=             queue position and referrals
 *   GET  /api/count                    honest counter
 *   GET|POST /api/unsubscribe?token=   unsubscribe (POST: one-click)
 *   POST /api/intent                   fake-door plan click
 *   POST /api/data-request             export / delete / unsubscribe request
 *   GET  /api/data-request/confirm     carries a verified request out
 */
import { site } from "../src/site.config.js";
import { minutesAgo } from "./db.js";
import { confirmLead, createLead, leadCount, leadStatus, recordIntent, retryConfirmations, unsubscribe } from "./leads.js";
import { confirmRequest, createRequest } from "./requests.js";
import { type Platform, json } from "./util.js";

export type { Platform, ServerEnv } from "./util.js";
export { type Db, type PostgresQuery, postgres, sqliteTime } from "./db.js";

type Handler = (request: Request, p: Platform) => Promise<Response>;

const routes: Record<string, Partial<Record<string, Handler>>> = {
  "/api/leads": { POST: createLead },
  "/api/confirm": { GET: confirmLead },
  "/api/status": { GET: leadStatus },
  "/api/count": { GET: leadCount },
  "/api/unsubscribe": { GET: unsubscribe, POST: unsubscribe },
  "/api/intent": { POST: recordIntent },
  "/api/data-request": { POST: createRequest },
  "/api/data-request/confirm": { GET: confirmRequest },
};

/** Answers one /api/* request. A trailing slash is ignored (/api/leads/ is /api/leads). */
export async function handle(request: Request, p: Platform): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/u, "") : url.pathname;
  const handler = routes[path]?.[request.method];
  if (!handler) return json({ ok: false, error: "not-found" }, 404);
  // Forms post from this site only.
  const origin = request.headers.get("Origin");
  if (request.method === "POST" && origin && origin !== url.origin && path !== "/api/unsubscribe") return json({ ok: false, error: "forbidden" }, 403);
  try {
    return await handler(request, p);
  } catch (error) {
    console.error("[smoketest] API error", path, error);
    return json({ ok: false, error: "server-error" }, 500);
  }
}

/** The daily job: retry unsent confirmation emails, clear old IP hashes, prune what expired. */
export async function daily(p: Platform): Promise<void> {
  const { db } = p;
  const days = Number(p.env.IP_HASH_RETENTION_DAYS ?? "30") || 30;
  await retryConfirmations(p, new URL(site.product.url).origin);
  const retention = minutesAgo(db, days * 24 * 60);
  await db.run("UPDATE leads SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < ?1", retention);
  await db.run("UPDATE intents SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < ?1", retention);
  await db.run("DELETE FROM leads WHERE status = 'pending' AND created_at < ?1", minutesAgo(db, 30 * 24 * 60));
  await db.run("DELETE FROM attempts WHERE created_at < ?1", minutesAgo(db, 24 * 60));
  await db.run("DELETE FROM data_requests WHERE status = 'pending' AND created_at < ?1", minutesAgo(db, 7 * 24 * 60));
}
