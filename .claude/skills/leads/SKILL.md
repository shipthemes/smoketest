---
name: leads
description: Chooses and connects where signups go — the template's own leads API on Cloudflare (D1), Vercel (Neon) or Netlify (Netlify Database), Netlify Forms, or Loops, Mailchimp, Kit, MailerLite, Brevo, Buttondown, Formspree, Web3Forms, Supabase, Google Sheets or a webhook — and tests it end to end. Use when the owner asks where emails are stored or wants to switch provider.
---

# leads — connect the signup form

All options are in `leads.provider` (see the comments in `src/config/schema.ts` and `README.md`).

| Owner wants | Provider | Needs |
|---|---|---|
| Own data, double opt-in, queue + referrals, honest counter | `auto` (default; or `cloudflare`, `vercel`, `netlify` to name the host) | The host's database (D1, Neon, Netlify Database), Resend for emails |
| On Netlify, no database, signups emailed or exported by Netlify | `netlify-forms` | form detection turned on in the Netlify project |
| Fastest, emailed to them | `web3forms` / `formspree` | access key / form ID |
| Already on an email tool | `loops` (fetch) or `embed` with `service` mailchimp, kit, mailerlite, brevo, buttondown | form ID / the form `action` from their embed code |
| A database they own | `supabase` | project URL, publishable key, the insert-only table from README |
| A spreadsheet | `google-sheets` | Apps Script web app URL (script in README) |
| Their own automation | `webhook` | URL (Zapier, Make, n8n) |

Steps:
1. Ask which row fits; recommend `auto` unless they already pay for an email tool. Ask where the site
   will be hosted (Cloudflare, Vercel, Netlify, other) and set `legal.hosting` to it when they know
   (`auto` picks the host that builds the site; on their machine it falls back to `legal.hosting`).
2. Set `leads.provider` — with `none`, or while a `{{PLACEHOLDER}}` is left in it, the form sends
   nothing and tells visitors "This form isn't connected yet" (V03 fails); for `embed`, copy `action`, the email field name and hidden fields from
   their embed code (check the field name — defaults are in `EMBED_EMAIL_FIELD`).
   `embed` sends the email only: it cannot be used with `access`/`contact` CTAs.
3. Secrets (Resend, Turnstile secret, IP salt, webhook) go in `.dev.vars` locally; in production,
   `npx wrangler secret put …` on Cloudflare, the project's environment variables on Vercel and
   Netlify (README → "Going live" lists them) — never in the config.
4. Test: `npm run dev:api` (the same API as on Vercel and Netlify, on local SQLite), submit the
   hero form, follow the confirmation link printed in the log, check `/thanks/` shows the place in
   line, then `npm run report`. On Netlify, `npx netlify dev` also runs it on a local Postgres.
5. `npm run validate`.
