// npm run report — what the demand test measured, next to the hypothesis in site.config.ts.
//   npm run report                                  the local database of `npm run dev:api` (D1)
//   npm run report -- --remote                      the deployed database of the host in leads.provider:
//                                                     cloudflare  D1, through wrangler
//                                                     vercel      Neon, DATABASE_URL (`vercel env pull .env.local`)
//                                                     netlify     NETLIFY_DB_URL (Netlify Database's connection
//                                                                 string from the dashboard, in .env), else DATABASE_URL
//   npm run report -- --url postgres://…            any Neon database with the leads tables
//   npm run report -- --remote --pricing-visitors 840
// --pricing-visitors is the number of unique /pricing/ visitors from your analytics; with it the
// report computes the intent rate (plan clicks / visitors) and compares it with the target.
// The report states numbers and targets. It does not say whether the idea is good — you decide.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { loadSiteConfig, root } from "./lib/config.mjs";
import { connect, deployedUrl, loadEnvFiles } from "./lib/postgres.mjs";

const args = process.argv.slice(2);
const remote = args.includes("--remote");
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const visitors = args.includes("--pricing-visitors") ? Number(option("--pricing-visitors")) : null;
if (visitors !== null && !(visitors > 0)) {
  console.error("--pricing-visitors needs a positive number (unique /pricing/ visitors from your analytics)");
  process.exit(1);
}

const site = await loadSiteConfig();
const { id } = site.leads.provider;
if (!["cloudflare", "vercel", "netlify"].includes(id)) {
  const where = id === "netlify-forms" ? "in the Netlify project, under Forms (export them as CSV there)" : "in that service";
  console.log(`leads.provider is "${id}": signups live ${where}, so read them there.\nThis report reads the template's own leads database (provider auto, cloudflare, vercel or netlify).`);
  process.exit(0);
}

// Where to read: a Postgres connection string, or D1 through wrangler (local or remote).
loadEnvFiles();
const url = option("--url") ?? (remote && id !== "cloudflare" ? deployedUrl(id) : undefined);
if (remote && id !== "cloudflare" && !url) {
  console.error(id === "vercel"
    ? "DATABASE_URL is not set. Run `vercel env pull .env.local` (it writes the Neon DATABASE_URL), then try again."
    : "Neither NETLIFY_DB_URL nor DATABASE_URL is set. Put the database's connection string in .env (Netlify Database: from the Netlify dashboard), then try again.");
  process.exit(1);
}
const pool = url ? connect(url) : null;
const source = url ? (option("--url") ? "the database in --url" : "the deployed Postgres database") : `${remote ? "remote" : "local"} D1 database`;

/** Runs one query with ?1 parameters; wrangler takes no parameters, so they are written in as literals (our own values only). */
async function query(sql, ...params) {
  if (pool) return (await pool.query(sql.replace(/\?(\d+)/gu, "$$$1"), params)).rows;
  const inlined = sql.replace(/\?(\d+)/gu, (_, n) => `'${String(params[Number(n) - 1]).replace(/'/gu, "''")}'`);
  const wrangler = join(root, "node_modules", ".bin", "wrangler");
  const out = execFileSync(wrangler, ["d1", "execute", "smoketest-leads", remote ? "--remote" : "--local", "--json", "--command", inlined], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return JSON.parse(out)[0].results;
}

const count = "CAST(COUNT(*) AS INTEGER)";
const weekAgo = new Date(Date.now() - 7 * 86_400_000);
const since = pool ? weekAgo.toISOString() : weekAgo.toISOString().slice(0, 19).replace("T", " ");
const utmSource = pool ? "utm->>'utm_source'" : "json_extract(utm, '$.utm_source')";

const pct = (n) => `${(n * 100).toFixed(1)}%`;
const row = (label, value, note = "") => console.log(`  ${label.padEnd(28)} ${String(value).padStart(8)}  ${note}`);

const byStatus = Object.fromEntries((await query(`SELECT status, ${count} AS n FROM leads WHERE cta != 'contact' GROUP BY status`)).map((r) => [r.status, r.n]));
const confirmed = byStatus.confirmed ?? 0;
const pending = byStatus.pending ?? 0;
const unsubscribed = byStatus.unsubscribed ?? 0;
const byCta = await query(`SELECT cta, ${count} AS n FROM leads WHERE status = 'confirmed' AND cta != 'contact' GROUP BY cta ORDER BY n DESC`);
const sources = await query(`SELECT COALESCE(${utmSource}, CASE WHEN referred_by IS NOT NULL THEN '(referral)' ELSE '(direct)' END) AS source, ${count} AS n FROM leads WHERE status = 'confirmed' AND cta != 'contact' GROUP BY 1 ORDER BY n DESC LIMIT 10`);
const referred = (await query(`SELECT ${count} AS n FROM leads WHERE status = 'confirmed' AND referred_by IS NOT NULL`))[0].n;
const intents = await query(`SELECT plan, ${count} AS n FROM intents GROUP BY plan ORDER BY n DESC`);
const intentTotal = intents.reduce((sum, r) => sum + r.n, 0);
const messages = (await query(`SELECT ${count} AS n FROM leads WHERE cta = 'contact'`))[0].n;
const week = (await query(`SELECT ${count} AS n FROM leads WHERE status = 'confirmed' AND cta != 'contact' AND confirmed_at > ?1`, since))[0].n;
await pool?.end();

console.log(`\n${site.product.name} — demand report (${source})\n`);
if (site.hypothesis.statement) console.log(`Hypothesis: ${site.hypothesis.statement}\n`);

console.log("Signups");
row("Confirmed", confirmed, `target ${site.hypothesis.signupTarget}: ${confirmed >= site.hypothesis.signupTarget ? "reached" : `${site.hypothesis.signupTarget - confirmed} to go`}`);
row("Confirmed in the last 7 days", week);
row("Waiting for confirmation", pending, confirmed + pending > 0 ? `${pct(confirmed / (confirmed + pending))} of signups confirmed` : "");
row("Unsubscribed", unsubscribed);
row("Joined through a referral", referred, confirmed > 0 ? pct(referred / confirmed) : "");
for (const r of byCta) row(`  via ${r.cta}`, r.n);
if (messages) row("Contact messages", messages);

console.log("\nWhere confirmed signups came from");
if (sources.length === 0) console.log("  (none yet)");
for (const r of sources) row(r.source, r.n, confirmed > 0 ? pct(r.n / confirmed) : "");

console.log(`\nPricing (${site.pricing.mode})`);
if (intents.length === 0) console.log("  No plan clicks yet.");
for (const r of intents) row(`Chose ${r.plan}`, r.n, intentTotal ? pct(r.n / intentTotal) : "");
if (visitors) {
  const rate = intentTotal / visitors;
  row("Intent rate", pct(rate), `${intentTotal} clicks / ${visitors} visitors; target ${pct(site.hypothesis.intentRateTarget)}: ${rate >= site.hypothesis.intentRateTarget ? "at or above" : "below"} target`);
} else if (site.pricing.mode === "fake-door") {
  console.log(`  Add --pricing-visitors N (unique /pricing/ visitors from analytics) to compare with the ${pct(site.hypothesis.intentRateTarget)} target.`);
}
console.log("\nThese are counts of interest, not a verdict. Small numbers swing a lot: read them with the traffic behind them.\n");
