---
name: launch
description: Deploys the site and its leads API to Cloudflare (Worker + D1), Vercel (Function + Neon) or Netlify (Function + Netlify Database or Neon) — database, secrets, email sender, bot check, domain — and runs the pre-launch checks. Use when the owner says "put it live", "deploy" or "launch".
---

# launch — from local to live

`README.md` → "Before you launch" has the details behind steps 1–4; walk the owner through them.

1. **Address**: `product.url` = the real domain; `npm run og`. While it is example.com the build
   leaves out canonical links and the sitemap's pages, and V04 blocks the deploy.
2. **Icon**: the owner's square icon in `public/favicon.svg`, then `npm run icons` (V23 checks the
   files; read the PNGs to see them).
3. **Redirects**, if pages moved: `redirects` in `astro.config.mjs`, the same rules in
   `public/_redirects` and `vercel.json`, as `/old` and `/old/` (the build and V24 warn on drift).
4. **Host** — ask which. All three run the template's own leads API (double opt-in, queue,
   referrals, counter, data requests) with `leads.provider` `auto`; set `legal.hosting` to the host.
   - **Cloudflare**: steps 6–9 below (or the Deploy to Cloudflare button in README).
   - **Vercel**: README → "Going live on Vercel": the Deploy button (or import + Storage → Neon),
     `RESEND_API_KEY`, `CRON_SECRET`, `EMAIL_FROM` in the project's environment variables; the build
     creates the tables. Mention that Vercel's Hobby plan is for non-commercial use by its terms.
     Then step 10.
   - **Netlify**: README → "Going live on Netlify": the Deploy button (or import), a database —
     Netlify Database on credit-based plans (`npm install @netlify/database`, deploy) or a free Neon
     database in `DATABASE_URL` — and `RESEND_API_KEY`, `EMAIL_FROM` in environment variables. Then
     step 10.
   - **Another static host**: the leads API does not run there; switch to a browser provider with the
     `leads` skill (V20 says "needs nothing from the host"), `legal.hosting: "other"`. Then step 10.
5. `npm run build && npm run validate`; fix every error (warnings: explain them to the owner).
6. Cloudflare (owner logs in with `npx wrangler login` — you never handle their password):
   ```bash
   npx wrangler d1 create smoketest-leads          # paste the id into wrangler.jsonc
   npm run db:migrate                               # tables in the remote database
   npx wrangler secret put IP_HASH_SALT             # any long random string
   npx wrangler secret put RESEND_API_KEY           # double opt-in and data-request emails
   ```
7. Resend: the owner verifies their sending domain; set `EMAIL_FROM` in `wrangler.jsonc`
   (e.g. "Product <hello@example.com>", on their own domain), and `OWNER_EMAIL` for contact/access requests.
8. Optional bot check: create a Turnstile widget, put the **site key** in
   `leads.provider.turnstileSiteKey` and the **secret** with `npx wrangler secret put TURNSTILE_SECRET_KEY`.
9. `npm run deploy` (build → validate → D1 migrations → wrangler deploy). Then add the custom
   domain in the Cloudflare dashboard (Workers → the worker → Domains).
10. **Staging**: a copy that should stay out of search gets an `X-Robots-Tag: noindex` header on
    its host — never a `Disallow` in robots.txt, never in a file production ships.
11. Smoke test live: sign up with a real address (with the leads API: click the email link, check
    `/thanks/` shows the place in line, choose a plan on `/pricing/`, `npm run report -- --remote`,
    which needs `DATABASE_URL` (or Netlify Database's `NETLIFY_DB_URL`) in `.env`/`.env.local`). Open
    `/sitemap.xml` (pages end with `/`) and `/robots.txt` (its `Sitemap:` line).
12. **Search Console**: the owner adds the domain and submits `https://<their-domain>/sitemap.xml`.
