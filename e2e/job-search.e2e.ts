import { execFileSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { evidence } from "./evidence";

/**
 * Story 23: scheduled job search.
 * Done-when: the user watches a company, runs "Run job search now", the worker adds the postings
 * that fit their preferences, and the Jobs page shows the last and next search.
 *
 * Own fresh account. The worker really runs (npm run worker's entry point) against the local
 * database with the offline fake boards: the fake Lever board "acme" lists a Berlin backend job,
 * an office manager job and a Tokyo backend job.
 */
test.describe.configure({ mode: "serial" });

const PASSWORD = "a-good-password-1";
const email = `search-${Date.now()}@example.com`;
let page: Page;

async function signUp(browser: Browser) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const p = await context.newPage();
  await p.goto("/signup");
  await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password").fill(PASSWORD);
  await p.getByRole("button", { name: "Create account" }).click();
  await expect(p).toHaveURL(/\/jobs$/);
  return p;
}

/** Runs the real worker once, like the hourly GitHub Actions job does. */
function runWorker() {
  execFileSync("./node_modules/.bin/tsx", ["src/worker/main.ts"], {
    env: {
      ...process.env,
      SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      SUPABASE_SECRET_KEY: process.env.E2E_SUPABASE_SECRET_KEY,
      JOBPILOT_FAKE_LLM: "1",
      JOBPILOT_FAKE_BOARDS: "1",
    },
    stdio: "pipe",
  });
}

const panel = (p: Page) => p.getByRole("region", { name: "Job search" });
const runNow = (p: Page) => panel(p).getByRole("button", { name: /Run job search now|Search waiting/ });

test.beforeAll(async ({ browser }) => {
  page = await signUp(browser);
});
test.afterAll(async () => {
  await page.context().close();
});

test("without companies or titles, the search explains what's missing", async () => {
  await page.goto("/jobs");
  await expect(page.getByTestId("last-search")).toHaveText("Not yet");
  await expect(page.getByTestId("next-search")).toContainText("Add a company and target job titles");
  await runNow(page).click();
  await expect(page.getByTestId("search-status")).toHaveText("Add at least one company first.");
});

test("adding companies checks the link and refuses repeats", async () => {
  await page.goto("/jobs");
  await panel(page).getByLabel("Careers page link").fill("https://www.linkedin.com/company/acme");
  await panel(page).getByRole("button", { name: "Add company" }).click();
  await expect(page.getByTestId("board-status")).toContainText("Paste a company's jobs page on Greenhouse, Lever or Ashby");

  await panel(page).getByLabel("Careers page link").fill("https://jobs.lever.co/acme");
  await panel(page).getByRole("button", { name: "Add company" }).click();
  await expect(page.getByTestId("board-status")).toHaveText("Company added.");
  await expect(page.getByTestId("board-row")).toHaveCount(1);
  await expect(page.getByTestId("board-row")).toContainText("acme");
  await expect(page.getByTestId("board-row")).toContainText("Not checked yet");

  await panel(page).getByLabel("Careers page link").fill("https://jobs.lever.co/acme/");
  await panel(page).getByRole("button", { name: "Add company" }).click();
  await expect(page.getByTestId("board-status")).toHaveText("You already watch that company.");
  await expect(page.getByTestId("board-row")).toHaveCount(1);

  await runNow(page).click();
  await expect(page.getByTestId("search-status")).toContainText("Add target job titles in your job preferences");
});

test("a search adds only the postings that fit the preferences, and shows the last and next search", async () => {
  await page.goto("/profile");
  const prefs = page.getByRole("region", { name: "Job preferences" });
  await prefs.getByLabel("Target job titles").fill("Backend Engineer");
  await prefs.getByLabel("Locations").fill("Berlin");
  await prefs.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByTestId("prefs-status")).toHaveText("Preferences saved.");

  await page.goto("/jobs");
  await expect(page.getByTestId("next-search")).toHaveText("Within the hour.");
  await runNow(page).click();
  await expect(page.getByTestId("search-status")).toContainText("Search queued");
  // While it waits for the worker, the button says so and can't be pressed twice.
  await page.reload();
  await expect(runNow(page)).toBeDisabled();
  await expect(runNow(page)).toHaveText("Search waiting to run");

  runWorker();

  await page.reload();
  await expect(page.getByTestId("job-card")).toHaveCount(1);
  await expect(page.getByTestId("job-card")).toContainText("Senior Backend Engineer");
  await expect(page.getByTestId("job-card")).toContainText("Acme");
  await expect(page.getByTestId("job-card")).toContainText("Matched");
  await expect(page.getByTestId("last-search")).toContainText("added 1 job");
  await expect(page.getByTestId("last-search")).toContainText("3 read, 2 didn't fit, 0 already saved");
  await expect(page.getByTestId("next-search")).toContainText(/^After /);
  await expect(page.getByTestId("board-row")).toContainText("Checked");
  await expect(runNow(page)).toBeEnabled();
  await evidence(panel(page), "23-job-search");
});

test("running again right away is held back", async () => {
  await page.goto("/jobs");
  await runNow(page).click();
  await expect(page.getByTestId("search-status")).toHaveText("You searched a moment ago. Try again in a few minutes.");
  await expect(page.getByTestId("job-card")).toHaveCount(1);
});

test("a company can be removed", async () => {
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Stop watching acme" }).click();
  await expect(page.getByTestId("board-row")).toHaveCount(0);
  // The job it found stays.
  await expect(page.getByTestId("job-card")).toHaveCount(1);
});
