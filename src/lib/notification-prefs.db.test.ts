import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Digest settings table and unsubscribe function (task 76) against the LOCAL Supabase (`npm run test:db`).
 */
const url = process.env.API_URL;
const publishable = process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
const secret = process.env.SECRET_KEY ?? process.env.SERVICE_ROLE_KEY;
const enabled = !!(process.env.SUPABASE_DB_TEST && url && publishable && secret);
if (enabled && !/^http:\/\/(127\.0\.0\.1|localhost):/.test(url!)) {
  throw new Error(`Refusing to run notification prefs tests against a non-local Supabase: ${url}`);
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
let n = 0;

describe.skipIf(!enabled)("notification_prefs", () => {
  let admin: SupabaseClient;
  const userIds: string[] = [];

  async function signedIn() {
    const email = `prefs-${Date.now()}-${n++}@example.com`;
    const created = await admin.auth.admin.createUser({ email, password: "test-password-123!", email_confirm: true });
    if (created.error) throw created.error;
    userIds.push(created.data.user.id);
    const sb = createClient(url!, publishable!, noSession);
    const { error } = await sb.auth.signInWithPassword({ email, password: "test-password-123!" });
    if (error) throw error;
    return { id: created.data.user.id, sb };
  }
  const tokenOf = async (userId: string) => {
    const { data, error } = await admin.from("notification_prefs").select("unsubscribe_token").eq("user_id", userId).single();
    if (error) throw error;
    return data.unsubscribe_token as string;
  };

  beforeAll(() => {
    admin = createClient(url!, secret!, noSession);
  });
  afterAll(async () => {
    for (const id of userIds) await admin.auth.admin.deleteUser(id);
  });

  it("lets a user turn the digest on and off for themselves", async () => {
    const { id, sb } = await signedIn();
    expect((await sb.from("notification_prefs").select("digest_enabled")).data).toEqual([]);

    const on = await sb.from("notification_prefs").upsert({ digest_enabled: true }, { onConflict: "user_id" });
    expect(on.error).toBeNull();
    const off = await sb.from("notification_prefs").update({ digest_enabled: false }).eq("user_id", id);
    expect(off.error).toBeNull();

    const { data } = await sb.from("notification_prefs").select("user_id, digest_enabled, last_digest_at");
    expect(data).toEqual([{ user_id: id, digest_enabled: false, last_digest_at: null }]);
  });

  it("doesn't let a user see or change anyone else's row", async () => {
    const a = await signedIn();
    const b = await signedIn();
    await a.sb.from("notification_prefs").upsert({ digest_enabled: true }, { onConflict: "user_id" });

    expect((await b.sb.from("notification_prefs").select("user_id")).data).toEqual([]);
    await b.sb.from("notification_prefs").update({ digest_enabled: false }).eq("user_id", a.id);
    const forged = await b.sb.from("notification_prefs").insert({ user_id: a.id, digest_enabled: false });
    expect(forged.error?.code).toBe("42501");

    const { data } = await admin.from("notification_prefs").select("digest_enabled").eq("user_id", a.id).single();
    expect(data?.digest_enabled).toBe(true);
  });

  it("keeps last_digest_at and the unsubscribe token out of users' hands", async () => {
    const { id, sb } = await signedIn();
    await sb.from("notification_prefs").upsert({ digest_enabled: true }, { onConflict: "user_id" });

    expect((await sb.from("notification_prefs").select("unsubscribe_token")).error?.code).toBe("42501");
    const skip = await sb.from("notification_prefs").update({ last_digest_at: new Date().toISOString() }).eq("user_id", id);
    expect(skip.error?.code).toBe("42501");
    const swap = await sb.from("notification_prefs").update({ unsubscribe_token: crypto.randomUUID() }).eq("user_id", id);
    expect(swap.error?.code).toBe("42501");
  });

  it("gives signed-out visitors nothing but the unsubscribe function", async () => {
    const anon = createClient(url!, publishable!, noSession);
    expect((await anon.from("notification_prefs").select("user_id")).error?.code).toBe("42501");
    expect((await anon.from("notification_prefs").insert({ digest_enabled: true })).error?.code).toBe("42501");
  });

  it("unsubscribes with the token from the email, without signing in", async () => {
    const { id, sb } = await signedIn();
    await sb.from("notification_prefs").upsert({ digest_enabled: true }, { onConflict: "user_id" });
    const anon = createClient(url!, publishable!, noSession);

    expect((await anon.rpc("unsubscribe_digest", { p_token: crypto.randomUUID() })).data).toBe(false);
    expect((await anon.rpc("unsubscribe_digest", { p_token: await tokenOf(id) })).data).toBe(true);
    // A second click is harmless and reports nothing changed.
    expect((await anon.rpc("unsubscribe_digest", { p_token: await tokenOf(id) })).data).toBe(false);

    const { data } = await sb.from("notification_prefs").select("digest_enabled").single();
    expect(data?.digest_enabled).toBe(false);
  });

  it("removes the row when the user is deleted", async () => {
    const { id, sb } = await signedIn();
    await sb.from("notification_prefs").upsert({ digest_enabled: true }, { onConflict: "user_id" });
    await admin.auth.admin.deleteUser(id);
    const { data } = await admin.from("notification_prefs").select("user_id").eq("user_id", id);
    expect(data).toEqual([]);
  });
});
