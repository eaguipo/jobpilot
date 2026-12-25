import { expect, test } from "@playwright/test";
import { evidence } from "./evidence";

/**
 * Story 14: job preferences form.
 * Done-when: a user can set titles, locations, work type, minimum salary, seniority, excluded
 * companies and a daily cap, and they are still there after reloading.
 */
test.describe.configure({ mode: "serial" });

const save = (page: import("@playwright/test").Page) => page.getByRole("button", { name: "Save preferences" }).click();

test("preferences start with defaults, save, and are still there after a reload", async ({ page }) => {
  await page.goto("/profile");
  const section = page.getByRole("region", { name: "Job preferences" });
  await expect(section.getByLabel("Target job titles")).toHaveValue("");
  await expect(section.getByLabel("Work type")).toHaveValue("any");
  await expect(section.getByLabel("Daily application cap")).toHaveValue("10");

  await section.getByLabel("Target job titles").fill("Backend Engineer\nplatform engineer\nbackend engineer");
  await section.getByLabel("Locations").fill("Berlin, Lisbon");
  await section.getByLabel("Work type").selectOption("hybrid");
  await section.getByLabel("Minimum yearly salary").fill("90,000");
  await section.getByLabel("Senior", { exact: true }).check();
  await section.getByLabel("Staff").check();
  await section.getByLabel("Companies to skip").fill("Acme");
  await section.getByLabel("Daily application cap").fill("5");
  await save(page);
  await expect(page.getByTestId("prefs-status")).toHaveText("Preferences saved.");
  // The form shows the tidied values: the repeated title is gone and lists are one per line.
  await expect(section.getByLabel("Target job titles")).toHaveValue("Backend Engineer\nplatform engineer");
  await expect(section.getByLabel("Locations")).toHaveValue("Berlin\nLisbon");

  await page.reload();
  await expect(section.getByLabel("Target job titles")).toHaveValue("Backend Engineer\nplatform engineer");
  await expect(section.getByLabel("Work type")).toHaveValue("hybrid");
  await expect(section.getByLabel("Minimum yearly salary")).toHaveValue("90000");
  await expect(section.getByLabel("Senior", { exact: true })).toBeChecked();
  await expect(section.getByLabel("Staff")).toBeChecked();
  await expect(section.getByLabel("Mid-level")).not.toBeChecked();
  await expect(section.getByLabel("Companies to skip")).toHaveValue("Acme");
  await expect(section.getByLabel("Daily application cap")).toHaveValue("5");
  await evidence(section, "14-job-preferences");
});

test("a bad value shows an error, keeps what was typed and saves nothing", async ({ page }) => {
  await page.goto("/profile");
  const section = page.getByRole("region", { name: "Job preferences" });
  await section.getByLabel("Target job titles").fill("Changed title");
  await section.getByLabel("Daily application cap").fill("500");
  await save(page);
  await expect(page.getByTestId("prefs-status")).toContainText("Daily application cap must be a whole number from 0 to 50");
  await expect(section.getByLabel("Target job titles")).toHaveValue("Changed title");

  await page.reload();
  await expect(section.getByLabel("Target job titles")).toHaveValue("Backend Engineer\nplatform engineer");
  await expect(section.getByLabel("Daily application cap")).toHaveValue("5");
});

test("everything but the cap can be cleared again, and a cap of 0 is allowed", async ({ page }) => {
  await page.goto("/profile");
  const section = page.getByRole("region", { name: "Job preferences" });
  await section.getByLabel("Target job titles").fill("");
  await section.getByLabel("Locations").fill("");
  await section.getByLabel("Work type").selectOption("any");
  await section.getByLabel("Minimum yearly salary").fill("");
  await section.getByLabel("Senior", { exact: true }).uncheck();
  await section.getByLabel("Staff").uncheck();
  await section.getByLabel("Companies to skip").fill("");
  await section.getByLabel("Daily application cap").fill("0");
  await save(page);
  await expect(page.getByTestId("prefs-status")).toHaveText("Preferences saved.");

  await page.reload();
  await expect(section.getByLabel("Minimum yearly salary")).toHaveValue("");
  await expect(section.getByLabel("Senior", { exact: true })).not.toBeChecked();
  await expect(section.getByLabel("Daily application cap")).toHaveValue("0");
});
