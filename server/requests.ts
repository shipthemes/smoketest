/**
 * Data subject requests from /legal/data-request: export, delete or unsubscribe. The request is
 * carried out only after the person clicks a link sent to that address, and the answer is the
 * same whether or not the address is on the list.
 */
import { site } from "../src/site.config.js";
import { minutesAgo, now } from "./db.js";
import { sendEmail } from "./email.js";
import { type Platform, ipHash, isEmail, json, rateLimited, readBody, redirect, text, token, turnstileOk } from "./util.js";

const KINDS = new Set(["export", "delete", "unsubscribe"]);
const PAGE = "/legal/data-request/";
const WEEK = 7 * 24 * 60;

/** POST /api/data-request */
export async function createRequest(request: Request, p: Platform): Promise<Response> {
  const body = await readBody(request);
  const email = text(body?.email, 254)?.toLowerCase();
  const kind = text(body?.kind, 20);
  if (!isEmail(email) || !kind || !KINDS.has(kind)) return json({ ok: false, error: "invalid-request" }, 400);
  if (!(await turnstileOk(p, body?.turnstileToken))) return json({ ok: false, error: "verification-failed" }, 400);
  if (await rateLimited(p, await ipHash(p), "data-request", 4)) return json({ ok: false, error: "rate-limited" }, 429);

  const known = await p.db.first("SELECT 1 AS known FROM leads WHERE email = ?1", email);
  if (known) {
    const value = token();
    await p.db.run("INSERT INTO data_requests (email, kind, token) VALUES (?1, ?2, ?3)", email, kind, value);
    const origin = new URL(request.url).origin;
    const action = { export: "send you a copy of the data we hold about this address", delete: "delete everything we hold about this address", unsubscribe: "stop all emails to this address" }[kind as "export" | "delete" | "unsubscribe"];
    await sendEmail(p.env, {
      to: email,
      subject: `Confirm your data request for ${site.product.name}`,
      paragraphs: [`Someone asked us to ${action}. If that was you, confirm with the link below (it works for 7 days):`, `${origin}/api/data-request/confirm/?token=${value}`, "If it wasn’t you, ignore this email; nothing will change."],
    });
  }
  return json({ ok: true });
}

/** GET /api/data-request/confirm?token=… — carries the request out. */
export async function confirmRequest(request: Request, p: Platform): Promise<Response> {
  const url = new URL(request.url);
  const page = new URL(PAGE, url.origin);
  const value = url.searchParams.get("token") ?? "";
  const row = value ? await p.db.first<{ email: string; kind: string }>("UPDATE data_requests SET status = 'done', done_at = ?2 WHERE token = ?1 AND status = 'pending' AND created_at > ?3 RETURNING email, kind", value, now(p.db), minutesAgo(p.db, WEEK)) : null;
  if (!row) {
    page.searchParams.set("state", "link-invalid");
    return redirect(page);
  }
  if (row.kind === "export") {
    const lead = await p.db.first("SELECT email, name, message, cta, answers, utm, page, referrer, status, referral_code, referrals_credited, consent, created_at, confirmed_at FROM leads WHERE email = ?1", row.email);
    await sendEmail(p.env, { to: row.email, subject: `Your data from ${site.product.name}`, paragraphs: ["Here is everything we hold about this address:", JSON.stringify(lead ?? {}, null, 2)] });
  } else if (row.kind === "delete") {
    await p.db.run("DELETE FROM leads WHERE email = ?1", row.email);
    await p.db.run("DELETE FROM data_requests WHERE email = ?1 AND kind != 'delete'", row.email);
  } else {
    await p.db.run("UPDATE leads SET status = 'unsubscribed', confirm_token = NULL WHERE email = ?1", row.email);
  }
  page.searchParams.set("state", `done-${row.kind}`);
  return redirect(page);
}
