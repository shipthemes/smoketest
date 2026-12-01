/** Netlify entry: a Netlify Function answers /api/* with the leads API (server/) on Postgres (netlify/platform.mts). */
import type { Config, Context } from "@netlify/functions";
import { handle } from "../../server/index.js";
import { database, serverEnv } from "../platform.mts";

export default async (request: Request, context: Context): Promise<Response> => {
  const db = database();
  if (!db) return Response.json({ ok: false, error: "not-configured" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  return handle(request, { db, env: serverEnv(), ip: context.ip || null, waitUntil: (promise) => context.waitUntil(promise) });
};

export const config: Config = { path: "/api/*" };
