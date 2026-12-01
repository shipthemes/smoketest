// Postgres for the Node scripts (db-migrate, report): Neon on Vercel or Netlify Database.
// Connection strings come from the environment or from .env / .env.local in the project root
// (`vercel env pull .env.local` writes DATABASE_URL there; never commit these files).
import { getDatabase } from "@netlify/database";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { root } from "./config.mjs";

/** Loads .env and .env.local into process.env without overriding what is already set. */
export function loadEnvFiles() {
  for (const name of [".env.local", ".env"]) {
    const path = join(root, name);
    if (existsSync(path)) process.loadEnvFile(path);
  }
}

/** The connection string for a host: DATABASE_URL on Vercel (Neon), NETLIFY_DB_URL on Netlify. */
export const urlVariable = (host) => (host === "netlify" ? "NETLIFY_DB_URL" : "DATABASE_URL");

/** A pool for a connection string (Neon's serverless driver for Neon, node-postgres for any other). */
export function connect(connectionString) {
  return getDatabase({ connectionString }).pool;
}

/** The Postgres migrations, in order: netlify/database/migrations/<number>_<name>.sql. */
export const migrationsDir = join(root, "netlify", "database", "migrations");
