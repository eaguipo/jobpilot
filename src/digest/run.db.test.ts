import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EmailError, fakeSender } from "../lib/email";
import { runDigest } from "./run";

/** Digest job tests against the LOCAL Supabase (`npm run test:db`) with the fake email sender. */
const url = process.env.API_URL;
const secret = process.env.SECRET_KEY ?? process.env.SERVICE_ROLE_KEY;
const enabled = !!(process.env.SUPABASE_DB_TEST && url && secret);
if (enabled && !/^http:\/\/(127\.0\.0\.1|localhost):/.test(url!)) {
  throw new Error(`Refusing to run digest tests against a non-local Supabase: ${url}`);
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const APP = "https://app.example.com";

describe.skipIf(!enabled)("digest job", () => {
  let admin: SupabaseClient;
  const userIds: string[] = [];
  let n = 0;

  async function user(opts: { optedIn?: boolean; lastDigestAt?: string | null } = {}) {
    const email = `digest-${Date.now()}-${n++}@example.com`;
    const created = await admin.auth.admin.createUser({ email, password: "test-password-123!", email_confirm: true });
    if (created.error) throw created.error;
    const id = created.data.user.id;
    userIds.push(id);
    const { error } = await admin
      .from("notification_prefs")
      .insert({ user_id: id, digest_enabled: opts.optedIn ?? true, last_digest_at: opts.lastDigestAt ?? null });
    if (error) throw error;
    return { id, email };
  }
  /** A scored job: the audit trigger writes the match_scored entry. */
  async function scoredJob(userId: string, title: string, score = 80) {
    const { data, error } = await admin
      .from("jobs")
      .insert({ user_id: userId, company: "Umbrella", title, apply_url: `https://jobs.example.com/${Date.now()}-${n++}`, description: "Frontend role: React, TypeScript, GraphQL and AWS required." })
      .select("id")
      .single();
    if (error) throw error;
    const up = await admin.from("jobs").update({ score, met: [], gaps: [] }).eq("id", data.id);
    if (up.error) throw up.error;
    return data.id as number;
  }
  const lastDigest = async (id: string) =>
    (await admin.from("notification_prefs").select("last_digest_at").eq("user_id", id).single()).data!.last_digest_at as string | null;

  beforeAll(() => {
    admin = createClient(url!, secret!, noSession);
  });
  afterAll(async () => {
    for (const id of userIds) await admin.auth.admin.deleteUser(id);
  });

  it("emails an opted-in user what is new, then records the time", async () => {
    const u = await user();
    await scoredJob(u.id, "Staff Engineer", 91);
    const send = fakeSender();
    const now = new Date();
    const summary = await runDigest({ db: admin, send, appUrl: APP, now });

    const mine = send.outbox.filter((m) => m.to === u.email);
    expect(mine).toHaveLength(1);
    expect(mine[0].subject).toContain("1 new match");
    expect(mine[0].text).toContain("Staff Engineer at Umbrella (91/100)");
    expect(mine[0].unsubscribeUrl).toMatch(/^https:\/\/app\.example\.com\/unsubscribe\?token=/);
    expect(summary.sent).toBeGreaterThanOrEqual(1);
    expect(new Date((await lastDigest(u.id))!).getTime()).toBe(now.getTime());
  });

  it("sends nothing the second time when nothing changed", async () => {
    const u = await user();
    await scoredJob(u.id, "Backend Engineer");
    const first = fakeSender();
    // The database clock (a VM) can differ from this machine's, so run "later" than any audit entry.
    const t1 = new Date(Date.now() + 3_600_000);
    await runDigest({ db: admin, send: first, appUrl: APP, now: t1 });
    const second = fakeSender();
    await runDigest({ db: admin, send: second, appUrl: APP, now: new Date(t1.getTime() + 3_600_000) });
    expect(first.outbox.filter((m) => m.to === u.email)).toHaveLength(1);
    expect(second.outbox.filter((m) => m.to === u.email)).toHaveLength(0);
  });

  it("skips users who did not opt in", async () => {
    const u = await user({ optedIn: false });
    await scoredJob(u.id, "Data Engineer");
    const send = fakeSender();
    await runDigest({ db: admin, send, appUrl: APP });
    expect(send.outbox.filter((m) => m.to === u.email)).toHaveLength(0);
    expect(await lastDigest(u.id)).toBeNull();
  });

  it("keeps last_digest_at when the send fails, so the next run covers it", async () => {
    const u = await user();
    await scoredJob(u.id, "SRE");
    const logs: string[] = [];
    const failing = async () => {
      throw new EmailError("Email provider returned 503", true);
    };
    const summary = await runDigest({ db: admin, send: failing, appUrl: APP, log: (l) => logs.push(l) });
    expect(summary.failed).toBeGreaterThanOrEqual(1);
    expect(await lastDigest(u.id)).toBeNull();

    const ok = fakeSender();
    await runDigest({ db: admin, send: ok, appUrl: APP });
    expect(ok.outbox.filter((m) => m.to === u.email)).toHaveLength(1);
  });

  it("never writes the email address to the log", async () => {
    const u = await user();
    await scoredJob(u.id, "QA Engineer");
    const logs: string[] = [];
    await runDigest({ db: admin, send: fakeSender(), appUrl: APP, log: (l) => logs.push(l) });
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join("\n")).not.toContain(u.email);
  });
});
