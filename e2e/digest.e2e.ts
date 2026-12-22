import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { evidence } from "./evidence";
import { E2E_USER } from "./test-user";

/**
 * Task 76: the daily email digest setting and the emailed unsubscribe link.
 * Done-when: a user can turn the digest on and off on the Profile page, and the link in an
 * email turns it off without signing in. (Sending itself is covered by the db tests.)
 */
test.describe.configure({ mode: "serial" });

const admin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.E2E_SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });

/** The test user's unsubscribe token: users can't read it, only the digest job (and this test) can. */
async function tokenAndState() {
  const db = admin();
  const { data: list } = await db.auth.admin.listUsers({ perPage: 1000 });
  const id = list!.users.find((u) => u.email === E2E_USER.email)!.id;
  const { data, error } = await db.from("notification_prefs").select("unsubscribe_token, digest_enabled").eq("user_id", id).single();
  if (error) throw error;
  return { token: data.unsubscribe_token as string, enabled: data.digest_enabled as boolean };
}

test("the digest is off until the user turns it on, and the choice sticks", async ({ page }) => {
  await page.goto("/profile");
  const box = page.getByLabel("Email me a daily digest");
  await expect(box).not.toBeChecked();

  await box.check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("digest-status")).toHaveText("Daily digest is on.");
  await page.reload();
  await expect(page.getByLabel("Email me a daily digest")).toBeChecked();
  await evidence(page.getByRole("region", { name: "Daily email" }), "76-digest-toggle");

  await page.getByLabel("Email me a daily digest").uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("digest-status")).toHaveText("Daily digest is off.");
  await page.reload();
  await expect(page.getByLabel("Email me a daily digest")).not.toBeChecked();
});

test("the unsubscribe link works without signing in, and only after a click", async ({ page, browser }) => {
  // Turn the digest on first.
  await page.goto("/profile");
  await page.getByLabel("Email me a daily digest").check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("digest-status")).toHaveText("Daily digest is on.");
  const { token, enabled } = await tokenAndState();
  expect(enabled).toBe(true);

  const anon = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const p = await anon.newPage();
  await p.goto(`/unsubscribe?token=${token}`);
  await expect(p.getByRole("heading", { name: "Unsubscribe" })).toBeVisible();
  // Just opening the link (as a mail scanner would) changes nothing.
  expect((await tokenAndState()).enabled).toBe(true);

  await p.getByRole("button", { name: "Unsubscribe" }).click();
  await expect(p.getByTestId("unsubscribe-done")).toContainText("You're unsubscribed");
  await evidence(p.locator("main"), "76-unsubscribed");
  expect((await tokenAndState()).enabled).toBe(false);
  await anon.close();

  await page.goto("/profile");
  await expect(page.getByLabel("Email me a daily digest")).not.toBeChecked();
});

test("a bad or missing token is rejected", async ({ browser }) => {
  const anon = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const p = await anon.newPage();
  for (const url of ["/unsubscribe", "/unsubscribe?token=nope", "/unsubscribe?token=00000000-0000-4000-8000-000000000000"]) {
    await p.goto(url);
    if (url.endsWith("0000")) {
      // A well-formed but unknown token looks the same as a real one: it must not reveal anything.
      await p.getByRole("button", { name: "Unsubscribe" }).click();
      await expect(p.getByTestId("unsubscribe-done")).toBeVisible();
    } else {
      await expect(p.getByText("isn't valid")).toBeVisible();
      await expect(p.getByRole("button", { name: "Unsubscribe" })).toHaveCount(0);
    }
  }
  await anon.close();
});
