# Changelog

All notable changes to Smoketest are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/).

## [1.3.2] — 2026-12-13

- The home page wraps its sections in a `<main>` element, as the other pages already do. Screen readers can jump straight to the content, and Lighthouse accessibility on the home page is 100 again (was 98). The page looks the same.
- If you changed `src/pages/index.astro` in your site, put `<main>` after `<SiteHeader />` and `</main>` before `<SiteFooter />`.

## [1.3.1] — 2026-12-11

- Runs on Astro 7.5 (was 7.3.5). Pages, styles and content are unchanged.
- To update a site you built from an earlier version, run `npm install astro@7.5.0`.

## [1.3.0] — 2026-12-01

- Runs on **Vercel and Netlify** as well as Cloudflare, each with the template's own leads API:
  double opt-in, the queue and referrals, the honest counter, data requests, fake-door click
  counting, rate limits and the daily clean-up.
  - Vercel: one Vercel Function (`api/index.ts`) on Neon Postgres from the Vercel Marketplace. The
    build creates the tables (`npm run db:migrate:postgres`); the daily job is a Vercel Cron Job
    authorised with `CRON_SECRET`.
  - Netlify: Netlify Functions (`netlify/functions/`) on Netlify Database (turned on with
    `npm install @netlify/database`; Netlify creates it and applies `netlify/database/migrations/`)
    or on a Neon database in `DATABASE_URL`, whose tables the build creates; the daily job is a
    Scheduled Function.
- `leads.provider` defaults to `{ id: "auto" }`: the leads API on the host that builds the site.
  `cloudflare`, `vercel` and `netlify` name the host; existing `{ id: "cloudflare" }` configs work as
  before. `legal.hosting` defaults to `"auto"` as well, so the privacy policy names the host and its
  database.
- New provider `netlify-forms`: on a Netlify site, signups go to Netlify Forms, with no database.
- Deploy to Vercel, Deploy to Netlify and Deploy to Cloudflare buttons in the README, and a
  "Going live" section per host.
- The leads API's code moved from `worker/src/` to `server/`, shared by the three hosts; the
  Cloudflare entry is `worker/index.ts`. Its SQL runs on both SQLite (D1) and Postgres. The API also
  answers with a trailing slash (`/api/leads/`).
- `npm run deploy` also applies the D1 migrations. On Cloudflare's build machine (Workers Builds,
  `WORKERS_CI`) `npm run validate` reports errors without stopping the deploy, as on Vercel and
  Netlify; on your machine it still stops it.
- `npm run report -- --remote` reads Postgres (`DATABASE_URL`, or Netlify Database's `NETLIFY_DB_URL`)
  as well as D1, and `--url` reads any Neon database with the leads tables.
- `npm run validate` V20 checks what the chosen host needs, and fails when a build on one host is set
  up for another.
- Without `EMAIL_FROM`, emails go from Resend's test sender. `.dev.vars.example` no longer fills in
  `IP_HASH_SALT`; on Vercel and Netlify an unset salt falls back to the database URL.
- The honest counter's answer carries `CDN-Cache-Control: public, max-age=60`, so Vercel's and
  Netlify's CDNs answer page views without waking the database.

## [1.2.0] — 2026-11-26

- The footer's bottom row has a "Template by ShipThemes" link, next to Privacy. It is optional:
  set `credit: false` in `site.config.ts` to remove it. The MIT licence doesn't require it.

## [1.1.0] — 2026-11-25

- The sample content is now a made-up product, Paylark (polite reminders for unpaid invoices), instead
  of Smoketest describing itself: homepage copy in all three layouts, plans and hypothesis in
  `site.config.ts`, the two changelog entries, and the hero and "How it works" mockups, redrawn as
  Paylark's own screens. Replace it with your product, or let `/validate-setup` do it.
- The pill above the hero heading is a `pill` prop of the hero in `src/pages/index.astro` (it was
  text in `craft.css`); leave it out for none.
- Placeholder addresses use example.com: the email field reads `you@example.com`, and the sender
  examples in `wrangler.jsonc` and the `launch` skill use example.com.
- The skills live in `.claude/skills/`, where Claude Code and Cursor load them without a setup step;
  `npm run link-skills` is gone. Their descriptions say what each one does in the third person, and
  `validate-setup` counts its 13 questions correctly.
- The README links the live demo.
- Pages carry a `generator` meta tag naming the Astro version.
- Comments about the tool the homepage was first generated with are gone, and `design/history/`
  stays out of releases.

## [1.0.1] — 2026-11-18

- Fake-door pricing: the dialog no longer says "Your click was counted" when nothing stored the
  click. It adds that line only once the included Worker has recorded it (`/api/intent`); with a
  browser form service the dialog says only that no payment was taken.

## [1.0.0] — 2026-11-18

First public release, free under the MIT licence.

- A landing page that measures demand for a SaaS idea: calls to action from a waitlist to a demo
  booking, pre-order, contact or a link; three homepage layouts; ten pages including pricing,
  changelog, legal drafts and a data-request page.
- One settings file (`src/site.config.ts`): product, brand (six colour presets, light and dark,
  three font pairs), layout, calls to action, leads, pricing test, analytics, SEO and legal details.
- Leads: browser form services (Web3Forms, a webhook, Formspree, Loops, Supabase, Google Sheets,
  Mailchimp-style forms) or the included Cloudflare Worker with D1 for double opt-in, a real queue,
  referrals, a signup counter and data requests. The form never fakes success: until a provider is
  connected it sends nothing and says so.
- Fake-door pricing that always discloses itself, or plans linked to a hosted checkout.
- Cookieless analytics (Plausible, Umami, Fathom, Cloudflare) or GA4 with a consent banner.
- Starting-point legal drafts and `npm run validate`, which blocks `npm run deploy` on errors;
  `npm run report` compares signups and plan clicks with your hypothesis.
- Ready to launch: one URL style with a trailing slash, sitemap and `robots.txt` from your address,
  the icon set with a web manifest (`npm run icons`), a 404 page, and `_redirects` / `vercel.json`.
- Eight skills for coding agents (`npm run link-skills`), starting with `validate-setup`.
