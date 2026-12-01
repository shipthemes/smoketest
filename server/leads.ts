/**
 * The leads API: signup, email confirmation, queue position and referrals, the honest counter,
 * unsubscribe and fake-door intents. Every rule comes from src/site.config.ts.
 */
import { site } from "../src/site.config.js";
import { minutesAgo, now, today } from "./db.js";
import { sendEmail } from "./email.js";
import { type Platform, ipHash, isEmail, json, rateLimited, readBody, redirect, referralCode, stringRecord, text, token, turnstileOk } from "./util.js";

const CTA_KINDS = new Set(["waitlist", "access", "contact"]);
const { doubleOptIn, referrals, counter } = site.leads;

interface LeadRow {
  id: number;
  email: string;
  name: string | null;
  message: string | null;
  cta: string;
  status: "pending" | "confirmed" | "unsubscribed";
  confirm_token: string | null;
  unsubscribe_token: string;
  referral_code: string;
  referred_by: number | null;
  referrals_credited: number;
}

// Links in emails end the path with a slash: every host answers it directly (Vercel would redirect
// /api/confirm to /api/confirm/, and a one-click unsubscribe POST may not follow a redirect).
const unsubscribeUrl = (origin: string, lead: Pick<LeadRow, "unsubscribe_token">): string => `${origin}/api/unsubscribe/?token=${lead.unsubscribe_token}`;

/** Sends (or re-sends) the confirmation email and records the attempt. */
export async function sendConfirmation(p: Platform, origin: string, lead: LeadRow): Promise<void> {
  if (!lead.confirm_token) return;
  const sent = await sendEmail(p.env, {
    to: lead.email,
    subject: `Confirm your email for ${site.product.name}`,
    paragraphs: [
      `Thanks for signing up for ${site.product.name}. Please confirm this is your address — one click and you’re on the list:`,
      `${origin}/api/confirm/?token=${lead.confirm_token}`,
      "If you didn’t sign up, ignore this email and you won’t hear from us again.",
    ],
    unsubscribeUrl: unsubscribeUrl(origin, lead),
  });
  if (sent) await p.db.run("UPDATE leads SET email_attempts = email_attempts + 1, email_sent_at = ?2 WHERE id = ?1", lead.id, now(p.db));
  else await p.db.run("UPDATE leads SET email_attempts = email_attempts + 1 WHERE id = ?1", lead.id);
}

/** Tells the owner about a contact or access request (OWNER_EMAIL), and the webhook about any lead. */
function notify(p: Platform, event: "lead.created" | "lead.confirmed", lead: Record<string, unknown>): void {
  const { env } = p;
  if (env.LEADS_WEBHOOK_URL) {
    p.waitUntil(fetch(env.LEADS_WEBHOOK_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event, lead }) }).catch(() => undefined));
  }
  if (event === "lead.created" && env.OWNER_EMAIL && (lead.cta === "contact" || lead.cta === "access")) {
    const lines = Object.entries(lead).filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
    p.waitUntil(sendEmail(env, { to: env.OWNER_EMAIL, subject: `New ${String(lead.cta)} request on ${site.product.name}`, paragraphs: lines }));
  }
}

/** POST /api/leads — the same answer whether the address is new or already listed. */
export async function createLead(request: Request, p: Platform): Promise<Response> {
  const body = await readBody(request);
  if (!body) return json({ ok: false, error: "invalid-request" }, 400);
  const email = text(body.email, 254)?.toLowerCase();
  const cta = text(body.cta, 20) ?? "waitlist";
  if (!isEmail(email) || !CTA_KINDS.has(cta)) return json({ ok: false, error: "invalid-email" }, 400);
  if (!(await turnstileOk(p, body.turnstileToken))) return json({ ok: false, error: "verification-failed" }, 400);
  const hash = await ipHash(p);
  if (await rateLimited(p, hash, "leads", 8)) return json({ ok: false, error: "rate-limited" }, 429);

  const origin = new URL(request.url).origin;
  // A contact message is not a signup: no confirmation email, no place in the queue or the counter.
  const listed = cta !== "contact";
  const confirmFirst = doubleOptIn && listed;
  const existing = await p.db.first<LeadRow>("SELECT * FROM leads WHERE email = ?1", email);
  if (existing && !listed) {
    // A known address writing again: the message still reaches the owner.
    notify(p, "lead.created", { email, cta, name: text(body.name, 120), message: text(body.message, 4000) });
    return json({ ok: true, next: "done" });
  }
  if (existing) {
    // A second signup with a pending address re-sends the link (at most every two minutes).
    if (existing.status === "pending" && confirmFirst) {
      const recent = await p.db.first("SELECT 1 AS recent FROM leads WHERE id = ?1 AND email_sent_at > ?2", existing.id, minutesAgo(p.db, 2));
      if (!recent) p.waitUntil(sendConfirmation(p, origin, existing));
    }
    return json({ ok: true, next: confirmFirst ? "confirm-email" : "done" });
  }

  const referrer = referrals.enabled ? text(body.ref, 16) : undefined;
  const referredBy = referrer ? await p.db.first<{ id: number }>("SELECT id FROM leads WHERE referral_code = ?1", referrer) : null;
  const fields = {
    email,
    name: text(body.name, 120) ?? null,
    message: text(body.message, 4000) ?? null,
    cta,
    answers: JSON.stringify(stringRecord(body.answers, 8)),
    utm: JSON.stringify(stringRecord(body.utm, 8, 200)),
    page: text(body.page, 200) ?? null,
    referrer: text(body.referrer, 500) ?? null,
    status: confirmFirst ? "pending" : "confirmed",
    confirm_token: confirmFirst ? token() : null,
    unsubscribe_token: token(),
    referral_code: referralCode(),
    referred_by: referredBy?.id ?? null,
    consent: text(body.consent, 300) ?? site.leads.consentText,
  };
  // The row is written before any email goes out; a failed send is retried by the daily job.
  const lead = await p.db.first<LeadRow>(
    `INSERT INTO leads (email, name, message, cta, answers, utm, page, referrer, status, confirm_token, unsubscribe_token, referral_code, referred_by, consent, ip_hash, confirmed_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
     ON CONFLICT (email) DO NOTHING RETURNING *`,
    fields.email, fields.name, fields.message, fields.cta, fields.answers, fields.utm, fields.page, fields.referrer, fields.status, fields.confirm_token, fields.unsubscribe_token, fields.referral_code, fields.referred_by, fields.consent, hash, confirmFirst ? null : now(p.db),
  );
  if (!lead) return json({ ok: true, next: confirmFirst ? "confirm-email" : "done" });

  notify(p, "lead.created", { ...fields, answers: JSON.parse(fields.answers), utm: JSON.parse(fields.utm), confirm_token: undefined, unsubscribe_token: undefined });
  if (confirmFirst) {
    p.waitUntil(sendConfirmation(p, origin, lead));
    return json({ ok: true, next: "confirm-email" });
  }
  if (!listed) return json({ ok: true, next: "done" });
  if (lead.referred_by) await credit(p, lead.referred_by);
  return json({ ok: true, next: "done", code: referrals.enabled ? lead.referral_code : undefined });
}

/** Credits one confirmed referral to the referrer, up to the configured cap. */
async function credit(p: Platform, referrerId: number): Promise<void> {
  await p.db.run("UPDATE leads SET referrals_credited = CASE WHEN referrals_credited + 1 < ?2 THEN referrals_credited + 1 ELSE ?2 END WHERE id = ?1", referrerId, referrals.maxCredited);
}

/** GET /api/confirm?token=… — the link in the confirmation email. */
export async function confirmLead(request: Request, p: Platform): Promise<Response> {
  const url = new URL(request.url);
  const thanks = new URL(site.leads.successPath, url.origin);
  const value = url.searchParams.get("token") ?? "";
  const lead = value ? await p.db.first<LeadRow>("UPDATE leads SET status = 'confirmed', confirmed_at = ?2, confirm_token = NULL WHERE confirm_token = ?1 AND status = 'pending' RETURNING *", value, now(p.db)) : null;
  if (!lead) {
    thanks.searchParams.set("state", "link-invalid");
    return redirect(thanks);
  }
  if (lead.referred_by && referrals.enabled) await credit(p, lead.referred_by);
  notify(p, "lead.confirmed", { email: lead.email, cta: lead.cta });
  thanks.searchParams.set("cta", lead.cta);
  thanks.searchParams.set("state", "confirmed");
  if (referrals.enabled) thanks.searchParams.set("code", lead.referral_code);
  return redirect(thanks);
}

/**
 * The queue: a confirmed signup's place is 1 + the confirmed signups ahead of it, ordered by
 * signup number minus `positionsPerReferral` for each credited referral (capped). A real order,
 * not a decoration: it is what the owner sees in `npm run report`.
 */
async function position(p: Platform, lead: Pick<LeadRow, "id" | "referrals_credited">): Promise<number> {
  const per = referrals.positionsPerReferral;
  const cap = referrals.maxCredited;
  const key = lead.id - per * Math.min(lead.referrals_credited, cap);
  const credited = "(CASE WHEN referrals_credited < ?2 THEN referrals_credited ELSE ?2 END)";
  const row = await p.db.first<{ ahead: number }>(
    `SELECT CAST(COUNT(*) AS INTEGER) AS ahead FROM leads WHERE status = 'confirmed' AND cta != 'contact' AND id != ?4
       AND ((id - ?1 * ${credited}) < ?3 OR ((id - ?1 * ${credited}) = ?3 AND id < ?4))`,
    per, cap, key, lead.id,
  );
  return (row?.ahead ?? 0) + 1;
}

/** GET /api/status?code=… — place in the queue and referrals, for the thank-you page. */
export async function leadStatus(request: Request, p: Platform): Promise<Response> {
  const code = new URL(request.url).searchParams.get("code") ?? "";
  const lead = code ? await p.db.first<Pick<LeadRow, "id" | "status" | "referrals_credited">>("SELECT id, status, referrals_credited FROM leads WHERE referral_code = ?1 AND cta != 'contact'", code) : null;
  if (!lead || lead.status !== "confirmed") return json({ ok: false }, 404);
  return json({ ok: true, position: await position(p, lead), referrals: lead.referrals_credited, perReferral: referrals.positionsPerReferral });
}

/** GET /api/count — the honest counter: confirmed signups, or null below the threshold. Cached for a minute. */
export async function leadCount(_request: Request, p: Platform): Promise<Response> {
  if (!counter.enabled) return json({ count: null });
  const row = await p.db.first<{ n: number }>("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM leads WHERE status = 'confirmed' AND cta != 'contact'");
  const count = row?.n ?? 0;
  // CDN-Cache-Control lets Vercel's and Netlify's CDNs answer page views without waking the database.
  return new Response(JSON.stringify({ count: count >= counter.threshold ? count : null }), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60", "CDN-Cache-Control": "public, max-age=60" } });
}

/** GET or POST /api/unsubscribe?token=… — the link in every email (POST is one-click unsubscribe). */
export async function unsubscribe(request: Request, p: Platform): Promise<Response> {
  const url = new URL(request.url);
  const value = url.searchParams.get("token") ?? "";
  if (value) await p.db.run("UPDATE leads SET status = 'unsubscribed', confirm_token = NULL WHERE unsubscribe_token = ?1", value);
  if (request.method === "POST") return new Response(null, { status: 204 });
  const thanks = new URL(site.leads.successPath, url.origin);
  thanks.searchParams.set("state", "unsubscribed");
  return redirect(thanks);
}

/** POST /api/intent — a fake-door click, counted once per plan, visitor and day. */
export async function recordIntent(request: Request, p: Platform): Promise<Response> {
  const body = await readBody(request);
  const plan = text(body?.plan, 40);
  if (!plan || !site.pricing.plans.some((option) => option.id === plan)) return json({ ok: false }, 400);
  const hash = await ipHash(p);
  await p.db.run("INSERT INTO intents (plan, page, ip_hash, day) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING", plan, text(body?.page, 200) ?? null, hash, today());
  return new Response(null, { status: 204 });
}

/** The daily job: retry confirmation emails that did not go out. */
export async function retryConfirmations(p: Platform, origin: string): Promise<void> {
  const leads = await p.db.all<LeadRow>(
    "SELECT * FROM leads WHERE status = 'pending' AND email_attempts < 5 AND email_sent_at IS NULL AND created_at > ?1 LIMIT 50",
    minutesAgo(p.db, 3 * 24 * 60),
  );
  for (const lead of leads) await sendConfirmation(p, origin, lead);
}
