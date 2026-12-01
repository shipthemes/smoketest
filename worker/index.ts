/**
 * Cloudflare entry: the Worker serves the static site (dist/) and runs the leads API (server/)
 * on D1 for /api/*. Settings come from wrangler.jsonc (vars) and `wrangler secret put`.
 */
import { type Db, type Param, sqliteTime } from "../server/db.js";
import { type ServerEnv, daily, handle } from "../server/index.js";

interface Env extends ServerEnv {
  ASSETS: Fetcher;
  DB: D1Database;
}

/** D1 speaks the same SQL the API is written in (SQLite); this only maps the calls. */
function d1(database: D1Database): Db {
  const statement = (sql: string, params: Param[]) => database.prepare(sql).bind(...params);
  return {
    first: <T>(sql: string, ...params: Param[]) => statement(sql, params).first<T>(),
    all: async <T>(sql: string, ...params: Param[]) => (await statement(sql, params).all<T>()).results,
    run: async (sql: string, ...params: Param[]) => {
      await statement(sql, params).run();
    },
    time: sqliteTime,
  };
}

const platform = (env: Env, ctx: ExecutionContext, request?: Request) => ({
  db: d1(env.DB),
  env,
  ip: request?.headers.get("CF-Connecting-IP") ?? null,
  waitUntil: (promise: Promise<unknown>) => ctx.waitUntil(promise),
});

export default {
  async fetch(request, env, ctx): Promise<Response> {
    if (!new URL(request.url).pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    return handle(request, platform(env, ctx, request));
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    await daily(platform(env, ctx));
  },
} satisfies ExportedHandler<Env>;
