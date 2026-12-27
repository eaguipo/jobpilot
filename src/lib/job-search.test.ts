import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, type Preferences } from "./preferences";
import type { Posting } from "./job-boards";
import { dropDuplicates, filterPostings, jobKey, knownJobs, locationMatches, titleMatches } from "./job-search";

const prefs = (over: Partial<Preferences> = {}): Preferences => ({ ...DEFAULT_PREFERENCES, targetTitles: ["Backend Engineer"], ...over });
const posting = (over: Partial<Posting> = {}): Posting => ({
  company: "Acme",
  title: "Backend Engineer",
  location: "Berlin",
  description: "x".repeat(60),
  applyUrl: "https://jobs.lever.co/acme/1",
  ...over,
});

describe("titleMatches", () => {
  it("needs every word of a target title, in any order, ignoring case and punctuation", () => {
    expect(titleMatches(["Backend Engineer"], "Senior Backend Engineer (Remote)")).toBe(true);
    expect(titleMatches(["backend engineer"], "Engineer, Backend")).toBe(true);
    expect(titleMatches(["Backend Engineer"], "Backend Designer")).toBe(false);
    expect(titleMatches(["Backend Engineer"], "Frontend Engineers")).toBe(false);
  });
  it("matches any one of several targets, and never matches with none or a blank one", () => {
    expect(titleMatches(["Designer", "Backend Engineer"], "Product Designer")).toBe(true);
    expect(titleMatches([], "Backend Engineer")).toBe(false);
    expect(titleMatches(["  "], "Backend Engineer")).toBe(false);
  });
  it("keeps C++ and C# apart from C", () => {
    expect(titleMatches(["C++ Developer"], "C++ Developer")).toBe(true);
    expect(titleMatches(["C++ Developer"], "C# Developer")).toBe(false);
  });
});

describe("locationMatches", () => {
  const cases: [Partial<Preferences>, string, boolean][] = [
    [{}, "Anywhere on earth, Mars", true],
    [{ locations: ["Berlin"] }, "Berlin, Germany", true],
    [{ locations: ["berlin"] }, "Munich", false],
    [{ locations: ["Berlin"] }, "", false],
    [{ locations: ["Berlin"] }, "Remote", true],
    [{ locations: ["Berlin"] }, "Remote - US", false],
    [{ remote: "remote" }, "Remote, US", true],
    [{ remote: "remote" }, "Berlin", false],
    [{ remote: "remote", locations: ["Germany"] }, "Remote, US", false],
    [{ remote: "remote", locations: ["Germany"] }, "Remote (Germany)", true],
    [{ remote: "onsite" }, "Remote", false],
    [{ remote: "onsite", locations: ["Berlin"] }, "Berlin", true],
    [{ remote: "hybrid", locations: ["Berlin"] }, "Remote", false],
    [{ remote: "hybrid", locations: ["Berlin"] }, "Berlin (Hybrid)", true],
  ];
  it.each(cases)("%j vs %j → %s", (over, location, expected) => {
    expect(locationMatches({ ...DEFAULT_PREFERENCES, ...over }, location)).toBe(expected);
  });
});

describe("filterPostings", () => {
  it("drops wrong titles, wrong locations and excluded companies, and counts them", () => {
    const list = [
      posting(),
      posting({ title: "Office Manager", applyUrl: "https://x.test/2" }),
      posting({ location: "Tokyo", applyUrl: "https://x.test/3" }),
      posting({ company: "Globex", applyUrl: "https://x.test/4" }),
    ];
    const r = filterPostings(prefs({ locations: ["Berlin"], excludedCompanies: ["globex"] }), list);
    expect(r.kept).toEqual([list[0]]);
    expect(r.filtered).toBe(3);
  });
});

describe("dropDuplicates", () => {
  it("drops jobs already saved by link, or by company and title from another source", () => {
    const known = knownJobs([{ company: "Acme, Inc.", title: "Backend Engineer", applyUrl: "https://boards.example/old" }, { company: "Zed", title: "Other", applyUrl: "https://jobs.lever.co/zed/9#top" }]);
    const list = [
      posting({ company: "Acme Inc", applyUrl: "https://jobs.lever.co/acme/1" }),
      posting({ company: "Zed", title: "Different title", applyUrl: "https://jobs.lever.co/zed/9" }),
      posting({ company: "New Co", applyUrl: "https://jobs.lever.co/new/1" }),
    ];
    const { fresh, duplicates } = dropDuplicates(list, known);
    expect(fresh.map((p) => p.company)).toEqual(["New Co"]);
    expect(duplicates).toBe(2);
  });
  it("collapses repeats inside one search", () => {
    const a = posting({ applyUrl: "https://jobs.lever.co/acme/1" });
    const b = posting({ applyUrl: "https://job-boards.greenhouse.io/acme/jobs/2" }); // same job on a second board
    expect(dropDuplicates([a, b, a], knownJobs([]))).toMatchObject({ duplicates: 2, fresh: [{ applyUrl: a.applyUrl }] });
  });
  it("adds at most the limit and doesn't count the rest as duplicates", () => {
    const list = Array.from({ length: 5 }, (_, i) => posting({ title: `Engineer ${i}`, applyUrl: `https://x.test/${i}` }));
    expect(dropDuplicates(list, knownJobs([]), 3)).toMatchObject({ duplicates: 0, fresh: [{}, {}, {}] });
  });
});

describe("jobKey", () => {
  it("ignores case, punctuation and spacing", () => {
    expect(jobKey("Acme, Inc.", "Sr.  Engineer")).toBe(jobKey("acme inc", "sr engineer"));
  });
});
