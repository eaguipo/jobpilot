/**
 * Digest entry point: `npm run digest`.
 * Env: SUPABASE_URL, SUPABASE_SECRET_KEY, APP_URL (e.g. https://jobpilot-ruby.vercel.app),
 * plus the email settings in src/lib/email.ts (EMAIL_PROVIDER, EMAIL_FROM, BREVO_API_KEY ...).
 */

import { createClient } from "@supabase/supabase-js";
import { getSender } from "../lib/email";
import { runDigest } from "./run";

async function main() {
  const url = process.env.SUPABASE_URL?.trim();
  const secret = process.env.SUPABASE_SECRET_KEY?.trim();
  const appUrl = process.env.APP_URL?.trim();
  if (!url || !secret || !appUrl) {
    console.error("SUPABASE_URL, SUPABASE_SECRET_KEY and APP_URL must be set.");
    process.exit(2);
  }
  const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

  const summary = await runDigest({ db, send: getSender(), appUrl, log: (l) => console.log(l) });
  console.log(`Digest: ${summary.users} opted in, ${summary.sent} sent, ${summary.skipped} skipped, ${summary.failed} failed`);

  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import("node:fs");
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Digest run\n\n| Opted in | Sent | Skipped | Failed |\n|---|---|---|---|\n| ${summary.users} | ${summary.sent} | ${summary.skipped} | ${summary.failed} |\n`,
    );
  }
  if (summary.failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
