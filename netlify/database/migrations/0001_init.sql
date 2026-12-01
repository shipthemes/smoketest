-- Smoketest leads database on Postgres: Netlify Database (applied by Netlify on every deploy) and
-- Neon on Vercel (applied by `npm run db:migrate:postgres`, which the Vercel build runs).
-- The same tables as the Cloudflare D1 schema in worker/migrations/0001_init.sql.

-- One row per email. A signup is `pending` until the email link is clicked (double opt-in),
-- then `confirmed`; `unsubscribed` keeps the row so the address is not re-added silently.
CREATE TABLE IF NOT EXISTS leads (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  name text,
  message text,
  cta text NOT NULL,
  answers jsonb NOT NULL DEFAULT '{}',
  utm jsonb NOT NULL DEFAULT '{}',
  page text,
  referrer text,
  status text NOT NULL CHECK (status IN ('pending', 'confirmed', 'unsubscribed')),
  confirm_token text UNIQUE,
  unsubscribe_token text NOT NULL UNIQUE,
  referral_code text NOT NULL UNIQUE,
  referred_by integer REFERENCES leads (id) ON DELETE SET NULL,
  referrals_credited integer NOT NULL DEFAULT 0,
  consent text NOT NULL,
  -- HMAC of the IP, kept for abuse checks and cleared after IP_HASH_RETENTION_DAYS.
  ip_hash text,
  email_attempts integer NOT NULL DEFAULT 0,
  email_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz
);
CREATE INDEX IF NOT EXISTS leads_status ON leads (status);
CREATE INDEX IF NOT EXISTS leads_referred_by ON leads (referred_by);

-- Fake-door clicks: one per plan, visitor and day.
CREATE TABLE IF NOT EXISTS intents (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan text NOT NULL,
  page text,
  ip_hash text,
  day text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan, ip_hash, day)
);

-- Submissions per IP hash and route, for rate limiting; pruned daily.
CREATE TABLE IF NOT EXISTS attempts (
  ip_hash text NOT NULL,
  route text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attempts_ip ON attempts (ip_hash, route, created_at);

-- Data subject requests (export, delete, unsubscribe), verified by an emailed link.
CREATE TABLE IF NOT EXISTS data_requests (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('export', 'delete', 'unsubscribe')),
  token text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
  created_at timestamptz NOT NULL DEFAULT now(),
  done_at timestamptz
);
