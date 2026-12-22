/**
 * Daily digest job (task 76): for every user who opted in, build what's new, email it,
 * and only after a successful send move last_digest_at forward.
 * Runs with the Supabase secret key (bypasses RLS), so each query is scoped to one user.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { buildDigest, digestSince, type DigestEvent, type DigestJob } from "../lib/digest";
import { digestSubject, renderDigestEmail, unsubscribeLink } from "../lib/digest-email";
import { EmailError, type SendEmail } from "../lib/email";

export interface DigestSummary {
  users: number;
  sent: number;
  skipped: number; // nothing new, or no email address
  failed: number;
}

interface PrefsRow {
  user_id: string;
  last_digest_at: string | null;
  unsubscribe_token: string;
}

export async function runDigest(opts: {
  db: SupabaseClient;
  send: SendEmail;
  appUrl: string;
  now?: Date;
  log?: (line: string) => void;
}): Promise<DigestSummary> {
  const { db, send, appUrl } = opts;
  const now = opts.now ?? new Date();
  const log = opts.log ?? (() => {});
  const summary: DigestSummary = { users: 0, sent: 0, skipped: 0, failed: 0 };

  const { data: prefs, error } = await db
    .from("notification_prefs")
    .select("user_id, last_digest_at, unsubscribe_token")
    .eq("digest_enabled", true)
    .order("user_id");
  if (error) throw new Error(`Could not load digest settings: ${error.message}`);

  for (const p of (prefs ?? []) as PrefsRow[]) {
    summary.users++;
    // Log the user id only, never the email address.
    try {
      const since = digestSince(p.last_digest_at, now);
      const [jobs, events, user] = await Promise.all([
        db.from("jobs").select("id, company, title, status, score, tailored_resume, cover_letter").eq("user_id", p.user_id),
        db.from("audit_log").select("job_id, kind, created_at").eq("user_id", p.user_id).gt("created_at", since.toISOString()),
        db.auth.admin.getUserById(p.user_id),
      ]);
      if (jobs.error) throw new Error(jobs.error.message);
      if (events.error) throw new Error(events.error.message);

      const digest = buildDigest({
        since,
        jobs: (jobs.data ?? []).map(
          (j): DigestJob => ({
            id: j.id,
            company: j.company,
            title: j.title,
            status: j.status,
            score: j.score,
            tailoredResume: j.tailored_resume,
            coverLetter: j.cover_letter,
          }),
        ),
        events: (events.data ?? []).map((e): DigestEvent => ({ jobId: e.job_id, kind: e.kind, createdAt: e.created_at })),
      });
      const email = user.data.user?.email;
      if (!digest || !email) {
        log(`user ${p.user_id}: ${digest ? "no email address" : "nothing new"}`);
        summary.skipped++;
        continue;
      }

      const rendered = renderDigestEmail(digest, { appUrl, unsubscribeToken: p.unsubscribe_token });
      await send({
        to: email,
        subject: digestSubject(digest),
        text: rendered.text,
        html: rendered.html,
        unsubscribeUrl: unsubscribeLink(appUrl, p.unsubscribe_token),
      });
      // Only now: a failed send leaves last_digest_at alone, so tomorrow's digest still covers it.
      const { error: upErr } = await db.from("notification_prefs").update({ last_digest_at: now.toISOString() }).eq("user_id", p.user_id);
      if (upErr) throw new Error(`Sent, but could not record it: ${upErr.message}`);
      log(`user ${p.user_id}: sent`);
      summary.sent++;
    } catch (e) {
      summary.failed++;
      log(`user ${p.user_id}: failed (${e instanceof Error ? e.message : String(e)})`);
      // Bad config (key, sender) fails every user the same way: stop instead of repeating it.
      if (e instanceof EmailError && !e.retryable) break;
    }
  }
  return summary;
}
