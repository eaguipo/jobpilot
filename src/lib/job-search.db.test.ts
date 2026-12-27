import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Job search tables and functions (story 23) against the LOCAL Supabase (`npm run test:db`). */
const url = process.env.API_URL;
const publishable = process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
const secret = process.env.SECRET_KEY ?? process.env.SERVICE_ROLE_KEY;
const enabled = !!(process.env.SUPABASE_DB_TEST && url && publishable && secret);
if (enabled && !/^http:\/\/(127\.0\.0\.1|localhost):/.test(url!)) {
  throw new Error(`Refusing to run job search tests against a non-local Supabase: ${url}`);
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
let n = 0;

describe.skipIf(!enabled)("job search", () => {
  let admin: SupabaseClient;
  const userIds: string[] = [];

  async function signedIn() {
    const email = `search-${Date.now()}-${n++}@example.com`;
    const created = await admin.auth.admin.createUser({ email, password: "test-password-123!", email_confirm: true });
    if (created.error) throw created.error;
    userIds.push(created.data.user.id);
    const sb = createClient(url!, publishable!, noSession);
    const { error } = await sb.auth.signInWithPassword({ email, password: "test-password-123!" });
    if (error) throw error;
    return { id: created.data.user.id, sb };
  }
  const setUp = async (sb: SupabaseClient) => {
    await sb.from("job_preferences").upsert({ target_titles: ["Engineer"] }, { onConflict: "user_id" });
    await sb.from("job_search_boards").insert({ board: "lever", slug: "acme" });
  };
  const activeTasks = async (id: string) =>
    (await admin.from("tasks").select("kind, trigger, status").eq("user_id", id).eq("kind", "search_jobs")).data;

  beforeAll(() => {
    admin = createClient(url!, secret!, noSession);
  });
  afterAll(async () => {
    for (const id of userIds) await admin.auth.admin.deleteUser(id);
  });

  it("lets a user add, list and remove their own boards, and nobody else's", async () => {
    const a = await signedIn();
    const b = await signedIn();
    expect((await a.sb.from("job_search_boards").insert({ board: "greenhouse", slug: "initech" })).error).toBeNull();
    expect((await a.sb.from("job_search_boards").insert({ board: "greenhouse", slug: "initech" })).error?.code).toBe("23505");
    expect((await b.sb.from("job_search_boards").select("id")).data).toEqual([]);
    expect((await b.sb.from("job_search_boards").insert({ user_id: a.id, board: "lever", slug: "x" })).error?.code).toBe("42501");

    const { data } = await a.sb.from("job_search_boards").select("id, board, slug, region");
    expect(data).toMatchObject([{ board: "greenhouse", slug: "initech", region: "us" }]);
    await b.sb.from("job_search_boards").delete().eq("id", data![0].id);
    expect((await a.sb.from("job_search_boards").select("id")).data).toHaveLength(1);
    await a.sb.from("job_search_boards").delete().eq("id", data![0].id);
    expect((await a.sb.from("job_search_boards").select("id")).data).toEqual([]);
  });

  it("rejects bad boards and slugs, a 26th board, and users writing check fields", async () => {
    const { id, sb } = await signedIn();
    expect((await sb.from("job_search_boards").insert({ board: "linkedin", slug: "x" })).error?.code).toBe("23514");
    expect((await sb.from("job_search_boards").insert({ board: "lever", slug: "../etc" })).error?.code).toBe("23514");
    expect((await sb.from("job_search_boards").insert({ board: "lever", slug: "x", last_error: "hi" })).error?.code).toBe("42501");
    await admin.from("job_search_boards").insert(Array.from({ length: 25 }, (_, i) => ({ user_id: id, board: "lever", slug: `co${i}` })));
    expect((await sb.from("job_search_boards").insert({ board: "lever", slug: "one-too-many" })).error?.code).toBe("23514");
  });

  it("keeps search_runs read-only for users and invisible to others and anon", async () => {
    const a = await signedIn();
    const b = await signedIn();
    await admin.from("search_runs").insert({ user_id: a.id, trigger: "manual", jobs_added: 3 });
    expect((await a.sb.from("search_runs").select("jobs_added")).data).toEqual([{ jobs_added: 3 }]);
    expect((await b.sb.from("search_runs").select("id")).data).toEqual([]);
    expect((await a.sb.from("search_runs").insert({ trigger: "manual" })).error?.code).toBe("42501");
    expect((await a.sb.from("search_runs").delete().eq("user_id", a.id)).error?.code).toBe("42501");
    const anon = createClient(url!, publishable!, noSession);
    expect((await anon.from("search_runs").select("id")).error?.code).toBe("42501");
  });

  it("request_job_search explains why it can't queue, then queues once", async () => {
    const { id, sb } = await signedIn();
    expect((await sb.rpc("request_job_search")).data).toBe("no_boards");
    await sb.from("job_search_boards").insert({ board: "lever", slug: "acme" });
    expect((await sb.rpc("request_job_search")).data).toBe("no_titles");
    await sb.from("job_preferences").upsert({ target_titles: ["Engineer"] }, { onConflict: "user_id" });
    expect((await sb.rpc("request_job_search")).data).toBe("queued");
    expect((await sb.rpc("request_job_search")).data).toBe("already_queued");
    expect(await activeTasks(id)).toEqual([{ kind: "search_jobs", trigger: "manual", status: "queued" }]);

    await admin.from("tasks").update({ status: "done" }).eq("user_id", id);
    await admin.from("search_runs").insert({ user_id: id, trigger: "manual" });
    expect((await sb.rpc("request_job_search")).data).toBe("too_soon");

    const anon = createClient(url!, publishable!, noSession);
    expect((await anon.rpc("request_job_search")).error?.code).toBe("42501");
  });

  it("doesn't let users insert search tasks directly or call the scheduler", async () => {
    const { sb } = await signedIn();
    expect((await sb.from("tasks").insert({ kind: "search_jobs" })).error).not.toBeNull();
    expect((await sb.rpc("enqueue_due_searches")).error?.code).toBe("42501");
  });

  it("the scheduler queues only users with boards and titles whose last search is old enough", async () => {
    const ready = await signedIn();
    await setUp(ready.sb);
    const recent = await signedIn();
    await setUp(recent.sb);
    await admin.from("search_runs").insert({ user_id: recent.id, trigger: "schedule" });
    const old = await signedIn();
    await setUp(old.sb);
    await admin.from("search_runs").insert({ user_id: old.id, trigger: "schedule", finished_at: new Date(Date.now() - 13 * 3600e3).toISOString() });
    const noBoards = await signedIn();
    await noBoards.sb.from("job_preferences").upsert({ target_titles: ["Engineer"] }, { onConflict: "user_id" });
    const noTitles = await signedIn();
    await noTitles.sb.from("job_search_boards").insert({ board: "lever", slug: "acme" });

    await admin.rpc("enqueue_due_searches");
    expect(await activeTasks(ready.id)).toEqual([{ kind: "search_jobs", trigger: "schedule", status: "queued" }]);
    expect(await activeTasks(old.id)).toHaveLength(1);
    for (const u of [recent, noBoards, noTitles]) expect(await activeTasks(u.id)).toEqual([]);

    // Running it again doesn't double up.
    await admin.rpc("enqueue_due_searches");
    expect(await activeTasks(ready.id)).toHaveLength(1);
  });
});
