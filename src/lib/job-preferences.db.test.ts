import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Job preferences table (story 14) against the LOCAL Supabase (`npm run test:db`).
 */
const url = process.env.API_URL;
const publishable = process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
const secret = process.env.SECRET_KEY ?? process.env.SERVICE_ROLE_KEY;
const enabled = !!(process.env.SUPABASE_DB_TEST && url && publishable && secret);
if (enabled && !/^http:\/\/(127\.0\.0\.1|localhost):/.test(url!)) {
  throw new Error(`Refusing to run job preferences tests against a non-local Supabase: ${url}`);
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
let n = 0;

describe.skipIf(!enabled)("job_preferences", () => {
  let admin: SupabaseClient;
  const userIds: string[] = [];

  async function signedIn() {
    const email = `jobprefs-${Date.now()}-${n++}@example.com`;
    const created = await admin.auth.admin.createUser({ email, password: "test-password-123!", email_confirm: true });
    if (created.error) throw created.error;
    userIds.push(created.data.user.id);
    const sb = createClient(url!, publishable!, noSession);
    const { error } = await sb.auth.signInWithPassword({ email, password: "test-password-123!" });
    if (error) throw error;
    return { id: created.data.user.id, sb };
  }

  beforeAll(() => {
    admin = createClient(url!, secret!, noSession);
  });
  afterAll(async () => {
    for (const id of userIds) await admin.auth.admin.deleteUser(id);
  });

  it("starts empty, then stores and updates the user's own preferences", async () => {
    const { id, sb } = await signedIn();
    expect((await sb.from("job_preferences").select("user_id")).data).toEqual([]);

    const first = await sb.from("job_preferences").upsert(
      { target_titles: ["Backend Engineer"], locations: ["Berlin"], remote: "hybrid", min_salary: 90000, seniority: ["senior"], excluded_companies: ["Acme"], daily_application_cap: 5 },
      { onConflict: "user_id" },
    );
    expect(first.error).toBeNull();
    const second = await sb.from("job_preferences").upsert({ remote: "remote", min_salary: null }, { onConflict: "user_id" });
    expect(second.error).toBeNull();

    const { data } = await sb.from("job_preferences").select("*").single();
    expect(data).toMatchObject({ user_id: id, remote: "remote", min_salary: null });
  });

  it("applies defaults: no filters, any location type, cap of 10", async () => {
    const { sb } = await signedIn();
    await sb.from("job_preferences").insert({});
    const { data } = await sb.from("job_preferences").select("*").single();
    expect(data).toMatchObject({ target_titles: [], locations: [], remote: "any", min_salary: null, seniority: [], excluded_companies: [], daily_application_cap: 10 });
  });

  it("doesn't let a user see or change anyone else's row", async () => {
    const a = await signedIn();
    const b = await signedIn();
    await a.sb.from("job_preferences").insert({ target_titles: ["Designer"] });

    expect((await b.sb.from("job_preferences").select("user_id")).data).toEqual([]);
    await b.sb.from("job_preferences").update({ target_titles: ["Hacked"] }).eq("user_id", a.id);
    expect((await b.sb.from("job_preferences").insert({ user_id: a.id })).error?.code).toBe("42501");

    const { data } = await admin.from("job_preferences").select("target_titles").eq("user_id", a.id).single();
    expect(data?.target_titles).toEqual(["Designer"]);
  });

  it("rejects values outside the limits", async () => {
    const { sb } = await signedIn();
    const bad: Record<string, unknown>[] = [
      { remote: "sometimes" },
      { min_salary: -1 },
      { daily_application_cap: 51 },
      { daily_application_cap: -1 },
      { seniority: ["wizard"] },
      { target_titles: Array.from({ length: 21 }, (_, i) => `t${i}`) },
    ];
    for (const row of bad) {
      const res = await sb.from("job_preferences").insert(row);
      expect(res.error?.code, JSON.stringify(row)).toBe("23514");
    }
  });

  it("gives signed-out visitors nothing", async () => {
    const anon = createClient(url!, publishable!, noSession);
    expect((await anon.from("job_preferences").select("user_id")).error?.code).toBe("42501");
    expect((await anon.from("job_preferences").insert({})).error?.code).toBe("42501");
  });

  it("bumps updated_at on change and removes the row with the user", async () => {
    const { id, sb } = await signedIn();
    await sb.from("job_preferences").insert({});
    const before = (await sb.from("job_preferences").select("updated_at").single()).data!.updated_at;
    await new Promise((r) => setTimeout(r, 20));
    await sb.from("job_preferences").update({ remote: "remote" }).eq("user_id", id);
    const after = (await sb.from("job_preferences").select("updated_at").single()).data!.updated_at;
    expect(new Date(after).getTime()).toBeGreaterThan(new Date(before).getTime());

    await admin.auth.admin.deleteUser(id);
    expect((await admin.from("job_preferences").select("user_id").eq("user_id", id)).data).toEqual([]);
  });
});
