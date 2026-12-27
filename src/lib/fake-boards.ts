/**
 * Offline stand-in for the job board APIs, used by the e2e tests (JOBPILOT_FAKE_BOARDS=1),
 * so they never depend on Greenhouse, Lever or Ashby being up.
 * Board slugs "missing" and "down" answer 404 and 503; anything else gets a sample posting.
 * Ashby boards list one posting, FAKE_ASHBY_ID.
 */

export const FAKE_ASHBY_ID = "0b6f1a52-3c1e-4d7a-9b8e-2f4c6d8a1e01";

const DESCRIPTION =
  "&lt;p&gt;Build the React and TypeScript front end of our hiring tools with Next.js.&lt;/p&gt;" +
  "&lt;ul&gt;&lt;li&gt;3+ years of React&lt;/li&gt;&lt;li&gt;GraphQL &amp;amp; AWS&lt;/li&gt;&lt;/ul&gt;";

export const FAKE_LEVER_IDS = ["7d1c0b52-3c1e-4d7a-9b8e-2f4c6d8a1e11", "7d1c0b52-3c1e-4d7a-9b8e-2f4c6d8a1e12", "7d1c0b52-3c1e-4d7a-9b8e-2f4c6d8a1e13"];
const FAKE_BODY = "Build and run the services behind our hiring tools with TypeScript and Postgres.";

export const fakeBoardFetch = (async (input: string | URL | Request) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  // /v1/boards/<slug>/…, /v0/postings/<slug>/…, /posting-api/job-board/<slug>
  const slug = url.pathname.split("/")[3] ?? "";
  if (slug === "missing") return new Response("{}", { status: 404 });
  if (slug === "down") return new Response("{}", { status: 503 });

  // Whole-board lists, for the scheduled job search: /v1/boards/<slug>/jobs, /v0/postings/<slug>, /posting-api/job-board/<slug>
  const parts = url.pathname.split("/").filter(Boolean);
  if (url.hostname === "boards-api.greenhouse.io" && parts.length === 4) {
    return Response.json({
      jobs: [{ id: 101, title: "Backend Engineer", company_name: "Initech", location: { name: "Berlin" }, content: `&lt;p&gt;${FAKE_BODY}&lt;/p&gt;` }],
    });
  }
  if ((url.hostname === "api.lever.co" || url.hostname === "api.eu.lever.co") && parts.length === 3) {
    return Response.json([
      { id: FAKE_LEVER_IDS[0], text: "Senior Backend Engineer", categories: { location: "Berlin" }, descriptionPlain: FAKE_BODY },
      { id: FAKE_LEVER_IDS[1], text: "Office Manager", categories: { location: "Berlin" }, descriptionPlain: FAKE_BODY },
      { id: FAKE_LEVER_IDS[2], text: "Backend Engineer", categories: { location: "Tokyo" }, descriptionPlain: FAKE_BODY },
    ]);
  }

  if (url.hostname === "boards-api.greenhouse.io") {
    return Response.json({ company_name: "Initech", title: "Frontend Engineer", location: { name: "Remote" }, content: DESCRIPTION });
  }
  if (url.hostname === "api.lever.co" || url.hostname === "api.eu.lever.co") {
    return Response.json({
      text: "Frontend Engineer",
      categories: { location: "Remote" },
      descriptionPlain: "Build the React and TypeScript front end of our hiring tools with Next.js.",
      lists: [{ text: "You have", content: "<li>3+ years of React</li>" }],
    });
  }
  if (url.hostname === "api.ashbyhq.com") {
    return Response.json({
      jobs: [{ id: FAKE_ASHBY_ID, title: "Frontend Engineer", location: "Remote", descriptionPlain: "Build the React and TypeScript front end of our hiring tools with Next.js." }],
    });
  }
  return new Response("{}", { status: 404 });
}) as typeof fetch;
