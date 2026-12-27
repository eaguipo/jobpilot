import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeGenerate } from "../lib/fake-llm";
import { runWorker } from "./run";

/** The job search task (story 23) run by the worker, against the LOCAL Supabase (`npm run test:db`). */
const url = process.env.API_URL;
const publishable = process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
const secret = process.env.SECRET_KEY ?? process.env.SERVICE_ROLE_KEY;
const enabled = !!(process.env.SUPABASE_DB_TEST && url && publishable && secret);
if (enabled && !/^http:\/\/(127\.0\.0\.1|localhost):/.test(url!)) {
  throw new Error(`Refusing to run job search worker tests against a non-local Supabase: ${url}`);
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const BODY = "Build and run the services behind our hiring tools with TypeScript and Postgres.";
const id = (n: number) => `7d1c0b52-3c1e-4d7a-9b8e-2f4c6d8a1e${String(n).padStart(2, "0")}`;
let n = 0;

/** Answers Lever list requests: "acme" has four postings, "gone" is a 404. Records the slugs asked for. */
function leverFetch(asked: string[] = []) {
  return (async (input: string | URL | Request) => {
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const slug = u.pathname.split("/")[3];
    asked.push(slug);
    if (slug === "gone") return new Response("{}", { status: 404 });
    return Response.json([
      { id: id(1), text: "Senior Backend Engineer", categories: { location: "Berlin" }, descriptionPlain: BODY },
      { id: id(2), text: "Office Manager", categories: { location: "Berlin" }, descriptionPlain: BODY },
      { id: id(3), text: "Backend Engineer", categories: { location: "Tokyo" }, descriptionPlain: BODY },
      { id: id(4), text: "Backend Engineer", categories: { location: "Berlin" }, descriptionPlain: "Too short." },
    ]);
  }) as typeof fetch;
}

describe.skipIf(!enabled)("worker: search_jobs", () => {
  let admin: SupabaseClient;
  const userIds: string[] = [];

  async function user(prefs: Record<string, unknown> = { target_titles: ["Backend Engineer"], locations: ["Berlin"] }, boards = ["acme"]) {
    const email = `search-w-${Date.now()}-${n++}@example.com`;
    const created = await admin.auth.admin.createUser({ email, password: "test-password-123!", email_confirm: true });
    if (created.error) throw created.error;
    userIds.push(created.data.user.id);
    const sb = createClient(url!, publishable!, noSession);
    const { error } = await sb.auth.signInWithPassword({ email, password: "test-password-123!" });
    if (error) throw error;
    await sb.from("job_preferences").upsert(prefs, { onConflict: "user_id" });
    for (const slug of boards) await sb.from("job_search_boards").insert({ board: "lever", slug });
    return { id: created.data.user.id, sb };
  }
  const run = (fetchBoard = leverFetch()) => runWorker({ db: admin, generate: fakeGenerate, workerId: "w-search", fetchBoard, log: () => {} });
  const jobs = async (userId: string) => (await admin.from("jobs").select("title, company, apply_url, status, score").eq("user_id", userId).order("id")).data!;
  const runs = async (userId: string) => (await admin.from("search_runs").select("*").eq("user_id", userId).order("id")).data!;

  beforeAll(() => {
    admin = createClient(url!, secret!, noSession);
  });
  afterAll(async () => {
    for (const uid of userIds) await admin.auth.admin.deleteUser(uid);
  });

  it("adds only postings that fit the preferences, unscored, and records the run and board status", async () => {
    const u = await user();
    expect((await u.sb.rpc("request_job_search")).data).toBe("queued");
    await run();

    expect(await jobs(u.id)).toEqual([
      { title: "Senior Backend Engineer", company: "Acme", apply_url: `https://jobs.lever.co/acme/${id(1)}`, status: "Matched", score: null },
    ]);
    expect(await runs(u.id)).toMatchObject([
      { trigger: "manual", boards_checked: 1, boards_failed: 0, postings_seen: 4, jobs_added: 1, skipped_filtered: 3, skipped_duplicate: 0, error: null },
    ]);
    const { data: board } = await u.sb.from("job_search_boards").select("last_checked_at, last_error").single();
    expect(board?.last_error).toBeNull();
    expect(board?.last_checked_at).not.toBeNull();
    // The user sees the new job and the run through RLS.
    expect((await u.sb.from("jobs").select("id")).data).toHaveLength(1);
    expect((await u.sb.from("search_runs").select("id")).data).toHaveLength(1);
  });

  it("finds nothing new the second time, and skips jobs the user already added by hand", async () => {
    const u = await user();
    await u.sb.from("jobs").insert({ company: "Acme", title: "Senior Backend Engineer", apply_url: "https://acme.example/careers/1", description: BODY });
    await u.sb.rpc("request_job_search");
    await run();
    // Same company and title as the hand-added job, so it counts as a duplicate even with another link.
    expect(await jobs(u.id)).toHaveLength(1);
    expect((await runs(u.id))[0]).toMatchObject({ jobs_added: 0, skipped_duplicate: 1 });

    await admin.from("search_runs").delete().eq("user_id", u.id);
    await u.sb.rpc("request_job_search");
    await run();
    expect((await runs(u.id))[0]).toMatchObject({ jobs_added: 0, skipped_duplicate: 1 });
  });

  it("drops excluded companies", async () => {
    const u = await user({ target_titles: ["Backend Engineer"], locations: ["Berlin"], excluded_companies: ["ACME"] });
    await u.sb.rpc("request_job_search");
    await run();
    expect(await jobs(u.id)).toEqual([]);
    expect((await runs(u.id))[0]).toMatchObject({ jobs_added: 0, skipped_filtered: 4 });
  });

  it("records a board that can't be read and still searches the others", async () => {
    const u = await user(undefined, ["gone", "acme"]);
    await u.sb.rpc("request_job_search");
    await run();
    expect(await jobs(u.id)).toHaveLength(1);
    expect((await runs(u.id))[0]).toMatchObject({ boards_checked: 2, boards_failed: 1, error: null });
    const { data } = await u.sb.from("job_search_boards").select("slug, last_error").order("id");
    expect(data).toEqual([
      { slug: "gone", last_error: "Board not found. Check the company name in its jobs link." },
      { slug: "acme", last_error: null },
    ]);
  });

  it("notes it when no board could be read, without failing the task", async () => {
    const u = await user(undefined, ["gone"]);
    await u.sb.rpc("request_job_search");
    const summary = await run();
    expect(summary).toMatchObject({ done: 1, failed: 0 });
    expect((await runs(u.id))[0]).toMatchObject({ boards_failed: 1, error: "None of your company boards could be read." });
  });

  it("only searches for the user who asked, and uses their own boards", async () => {
    const a = await user(undefined, ["acme"]);
    const b = await user(undefined, ["other"]);
    const asked: string[] = [];
    await a.sb.rpc("request_job_search");
    await run(leverFetch(asked));
    expect(asked).toEqual(["acme"]);
    expect(await jobs(b.id)).toEqual([]);
    expect(await runs(b.id)).toEqual([]);
  });

  it("fails for good, with a plain message, when the target titles were removed after queuing", async () => {
    const u = await user();
    await u.sb.rpc("request_job_search");
    await u.sb.from("job_preferences").update({ target_titles: [] }).eq("user_id", u.id);
    const summary = await run();
    expect(summary).toMatchObject({ failed: 1 });
    const { data } = await admin.from("tasks").select("status, last_error").eq("user_id", u.id).eq("kind", "search_jobs").single();
    expect(data).toEqual({ status: "failed", last_error: "Add target job titles in your job preferences first." });
  });

  it("runs on schedule: enqueue_due_searches then the worker, marked as a scheduled run", async () => {
    const u = await user();
    await admin.rpc("enqueue_due_searches");
    await run();
    expect((await runs(u.id))[0]).toMatchObject({ trigger: "schedule", jobs_added: 1 });
    // Just ran, so it isn't due again.
    await admin.rpc("enqueue_due_searches");
    expect((await admin.from("tasks").select("id").eq("user_id", u.id).eq("kind", "search_jobs").in("status", ["queued", "running"])).data).toEqual([]);
  });
});
