import { describe, expect, it } from "vitest";
import { checkPreferences, isExcludedCompany, MAX_DAILY_CAP, MAX_TITLES, parseList } from "./preferences";

function form(fields: Record<string, string | string[]>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) fd.append(k, x);
  return fd;
}
const valid = { targetTitles: "Backend Engineer\nPlatform Engineer", locations: "Berlin", remote: "hybrid", minSalary: "90,000", dailyApplicationCap: "5" };

describe("parseList", () => {
  it("splits on lines and commas, trims, drops blanks and case-insensitive repeats", () => {
    expect(parseList(" Berlin ,\n\nberlin\r\nNew   York; Remote ")).toEqual(["Berlin", "New York", "Remote"]);
  });
  it("returns an empty list for non-text", () => {
    expect(parseList(null)).toEqual([]);
    expect(parseList(undefined)).toEqual([]);
  });
});

describe("checkPreferences", () => {
  it("accepts a full form and normalises it", () => {
    const r = checkPreferences(form({ ...valid, seniority: ["senior", "mid"], excludedCompanies: "Acme, Globex" }));
    expect(r).toEqual({
      ok: true,
      value: {
        targetTitles: ["Backend Engineer", "Platform Engineer"],
        locations: ["Berlin"],
        remote: "hybrid",
        minSalary: 90000,
        seniority: ["mid", "senior"],
        excludedCompanies: ["Acme", "Globex"],
        dailyApplicationCap: 5,
      },
    });
  });

  it("allows everything but the cap and remote to be empty", () => {
    const r = checkPreferences(form({ remote: "any", dailyApplicationCap: "0" }));
    expect(r).toMatchObject({ ok: true, value: { targetTitles: [], minSalary: null, seniority: [], dailyApplicationCap: 0 } });
  });

  it.each([
    ["unknown remote value", { ...valid, remote: "sometimes" }, /where you want to work/],
    ["missing remote", { targetTitles: "x", dailyApplicationCap: "5" }, /where you want to work/],
    ["negative salary", { ...valid, minSalary: "-5" }, /Minimum salary/],
    ["decimal salary", { ...valid, minSalary: "90.5" }, /Minimum salary/],
    ["huge salary", { ...valid, minSalary: "99999999" }, /Minimum salary/],
    ["text salary", { ...valid, minSalary: "lots" }, /Minimum salary/],
    ["blank cap", { ...valid, dailyApplicationCap: "" }, /Daily application cap/],
    ["cap over the max", { ...valid, dailyApplicationCap: String(MAX_DAILY_CAP + 1) }, /Daily application cap/],
    ["negative cap", { ...valid, dailyApplicationCap: "-1" }, /Daily application cap/],
    ["too many titles", { ...valid, targetTitles: Array.from({ length: MAX_TITLES + 1 }, (_, i) => `t${i}`).join("\n") }, /at most 20 target titles/],
    ["very long item", { ...valid, locations: "x".repeat(101) }, /too long/],
  ])("rejects %s", (_name, fields, message) => {
    const r = checkPreferences(form(fields));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(message);
  });

  it("rejects an unknown seniority level", () => {
    expect(checkPreferences(form({ ...valid, seniority: ["wizard"] })).ok).toBe(false);
  });

  it("accepts the cap limits", () => {
    expect(checkPreferences(form({ ...valid, dailyApplicationCap: String(MAX_DAILY_CAP) })).ok).toBe(true);
    expect(checkPreferences(form({ ...valid, dailyApplicationCap: "0" })).ok).toBe(true);
  });
});

describe("isExcludedCompany", () => {
  it("matches the whole name ignoring case and extra spaces, not part of a name", () => {
    const prefs = { excludedCompanies: ["Acme"] };
    expect(isExcludedCompany(prefs, "  acme ")).toBe(true);
    expect(isExcludedCompany(prefs, "Acme Corp")).toBe(false);
  });
});
