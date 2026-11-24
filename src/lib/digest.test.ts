import { describe, expect, it } from "vitest";
import { buildDigest, digestSince, MAX_ITEMS, type DigestEvent, type DigestJob } from "./digest";

const since = new Date("2026-11-24T12:00:00Z");
const after = "2026-11-24T13:00:00Z";
const before = "2026-11-24T11:00:00Z";

const job = (id: number, over: Partial<DigestJob> = {}): DigestJob => ({
  id,
  company: `Co ${id}`,
  title: `Role ${id}`,
  status: "Matched",
  score: 70,
  tailoredResume: null,
  coverLetter: null,
  ...over,
});
const ev = (jobId: number | null, kind: DigestEvent["kind"], createdAt = after): DigestEvent => ({ jobId, kind, createdAt });

describe("digestSince", () => {
  it("uses the last digest time, or looks back 24 hours the first time", () => {
    const now = new Date("2026-11-25T08:00:00Z");
    expect(digestSince("2026-11-24T08:00:00Z", now).toISOString()).toBe("2026-11-24T08:00:00.000Z");
    expect(digestSince(null, now).toISOString()).toBe("2026-11-24T08:00:00.000Z");
  });
});

describe("buildDigest", () => {
  it("returns null when nothing happened since the last digest", () => {
    expect(buildDigest({ jobs: [job(1)], events: [], since })).toBeNull();
    expect(buildDigest({ jobs: [job(1)], events: [ev(1, "match_scored", before)], since })).toBeNull();
  });

  it("doesn't count an event at exactly the last digest time twice", () => {
    expect(buildDigest({ jobs: [job(1)], events: [ev(1, "match_scored", since.toISOString())], since })).toBeNull();
  });

  it("lists new matches best score first, ties by job id", () => {
    const jobs = [job(1, { score: 60 }), job(2, { score: 90 }), job(3, { score: 60 })];
    const d = buildDigest({ jobs, events: [ev(3, "match_scored"), ev(1, "match_scored"), ev(2, "match_scored")], since });
    expect(d?.newMatches.items.map((i) => i.jobId)).toEqual([2, 1, 3]);
    expect(d?.newMatches.items[0]).toEqual({ jobId: 2, company: "Co 2", title: "Role 2", score: 90 });
    expect(d?.readyForReview).toEqual({ items: [], more: 0 });
  });

  it("lists a job once even if it was scored several times", () => {
    const d = buildDigest({ jobs: [job(1)], events: [ev(1, "match_scored"), ev(1, "match_scored")], since });
    expect(d?.newMatches.items).toHaveLength(1);
  });

  it("lists jobs tailored since last time that still have a document", () => {
    const jobs = [job(1, { tailoredResume: "r" }), job(2, { coverLetter: "c" }), job(3)];
    const events = [ev(1, "resume_tailored"), ev(2, "cover_letter_written"), ev(3, "resume_tailored")];
    const d = buildDigest({ jobs, events, since });
    expect(d?.readyForReview.items.map((i) => i.jobId)).toEqual([1, 2]);
  });

  it("leaves out jobs that aren't in Matched any more", () => {
    const jobs = [job(1, { status: "Applied" }), job(2, { status: "Rejected", tailoredResume: "r" })];
    expect(buildDigest({ jobs, events: [ev(1, "match_scored"), ev(2, "resume_tailored")], since })).toBeNull();
  });

  it("ignores events for deleted jobs and jobs whose score was cleared", () => {
    const events = [ev(null, "match_scored"), ev(99, "match_scored"), ev(1, "match_scored")];
    expect(buildDigest({ jobs: [job(1, { score: null })], events, since })).toBeNull();
  });

  it("doesn't count submitted applications as new matches or reviews", () => {
    expect(buildDigest({ jobs: [job(1)], events: [ev(1, "application_submitted")], since })).toBeNull();
  });

  it(`keeps each section to ${MAX_ITEMS} items and counts the rest`, () => {
    const jobs = Array.from({ length: MAX_ITEMS + 3 }, (_, i) => job(i + 1, { score: i }));
    const d = buildDigest({ jobs, events: jobs.map((j) => ev(j.id, "match_scored")), since });
    expect(d?.newMatches.items).toHaveLength(MAX_ITEMS);
    expect(d?.newMatches.items[0].score).toBe(MAX_ITEMS + 2);
    expect(d?.newMatches.more).toBe(3);
  });
});
