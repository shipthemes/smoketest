// Postgres for the Node scripts (db-migrate, report): Neon on Vercel, Netlify Database (Neon
// underneath) or any Neon database. Connection strings come from the environment or from .env /
// .env.local in the project root (`vercel env pull .env.local` writes DATABASE_URL there; never
// commit these files).
import { Pool } from "@neondatabase/serverless";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { root } from "./config.mjs";

/** Loads .env.local and .env into process.env without overriding what is already set. */
export function loadEnvFiles() {
  for (const name of [".env.local", ".env"]) {
    const path = join(root, name);
    if (existsSync(path)) process.loadEnvFile(path);
  }
}

/** The connection string the deployed API uses on a host. */
export function deployedUrl(host) {
  return host === "netlify" ? process.env.NETLIFY_DB_URL || process.env.DATABASE_URL : process.env.DATABASE_URL;
}

/** A pool for a Neon connection string (Neon's serverless driver, over WebSockets). */
export function connect(connectionString) {
  return new Pool({ connectionString });
}

/** The Postgres migrations, in order: netlify/database/migrations/<number>_<name>.sql. */
export const migrationsDir = join(root, "netlify", "database", "migrations");
