/**
 * Netlify entry for the daily job (a Scheduled Function, 03:17 UTC): retry unsent confirmation
 * emails, clear IP hashes past retention, prune expired signups and requests.
 */
import type { Config } from "@netlify/functions";
import { daily } from "../../server/index.js";
import { database, serverEnv } from "../platform.mts";

export default async (): Promise<void> => {
  const db = database();
  if (db) await daily({ db, env: serverEnv(), ip: null, waitUntil: () => undefined });
};

export const config: Config = { schedule: "17 3 * * *" };
