// npm run db:migrate:postgres — creates the leads tables in a Postgres database: Neon on Vercel
// (the Vercel build runs this, see vercel.json) or any database in --url / DATABASE_URL.
// Netlify Database needs no call: Netlify applies netlify/database/migrations/ on every deploy.
// Each migration runs once (recorded in smoketest_migrations); 0001 is safe to re-run anyway.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { connect, loadEnvFiles, migrationsDir } from "./lib/postgres.mjs";

loadEnvFiles();
const args = process.argv.slice(2);
const url = args.includes("--url") ? args[args.indexOf("--url") + 1] : process.env.DATABASE_URL;
if (!url) {
  const message = "DATABASE_URL is not set, so no database tables were created.";
  if (process.env.VERCEL) {
    // A deploy without a database still serves the site; the leads API answers 503 until one is connected.
    console.warn(`[smoketest] ${message} Connect a Neon database (Storage → Neon) and redeploy to turn on the leads API.`);
    process.exit(0);
  }
  console.error(`${message} Pass --url, or put DATABASE_URL in .env.local (\`vercel env pull .env.local\`).`);
  process.exit(1);
}

const pool = connect(url);
await pool.query("CREATE TABLE IF NOT EXISTS smoketest_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
const done = new Set((await pool.query("SELECT name FROM smoketest_migrations")).rows.map((row) => row.name));
const files = readdirSync(migrationsDir).filter((name) => /^\d+_[\w-]+\.sql$/u.test(name)).sort();
let applied = 0;
for (const file of files) {
  const name = file.replace(/\.sql$/u, "");
  if (done.has(name)) continue;
  await pool.query(readFileSync(join(migrationsDir, file), "utf8"));
  await pool.query("INSERT INTO smoketest_migrations (name) VALUES ($1)", [name]);
  console.log(`[smoketest] applied migration ${name}`);
  applied += 1;
}
console.log(`[smoketest] database is up to date (${applied} migration(s) applied, ${files.length - applied} already there)`);
await pool.end();
