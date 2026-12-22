import type { AuditKind, Job } from "./data";

/**
 * Daily email digest (task 76): what's new for one user since their last digest.
 * Pure: the digest job (step 4) loads the rows; this decides what goes in the email.
 *
 * "New" comes from the audit log, not jobs.updated_at, so a status change or an
 * edit doesn't make an old job look new.
 */

export type DigestJob = Pick<Job, "id" | "company" | "title" | "status" | "score" | "tailoredResume" | "coverLetter">;
export interface DigestEvent {
  jobId: number | null; // null once the job is deleted
  kind: AuditKind;
  createdAt: string;
}

export interface DigestItem {
  jobId: number;
  company: string;
  title: string;
  score: number | null;
}
export interface DigestSection {
  items: DigestItem[]; // at most MAX_ITEMS
  more: number; // how many were left out
}
export interface Digest {
  newMatches: DigestSection; // scored since last time, best score first
  readyForReview: DigestSection; // tailored since last time, not applied to yet
  // "Needs you" (forms with questions, account walls) joins here with Epic 5.
}

/** Longest list per section; the email links to the app for the rest. */
export const MAX_ITEMS = 10;
/** First digest after opting in looks back this far. */
export const FIRST_DIGEST_LOOKBACK_MS = 24 * 60 * 60 * 1000;

const TAILOR_KINDS: ReadonlySet<AuditKind> = new Set(["resume_tailored", "cover_letter_written"]);

export function digestSince(lastDigestAt: string | null, now: Date): Date {
  return lastDigestAt ? new Date(lastDigestAt) : new Date(now.getTime() - FIRST_DIGEST_LOOKBACK_MS);
}

/** The digest for one user, or null when there's nothing new (no email is sent). */
export function buildDigest(input: { jobs: DigestJob[]; events: DigestEvent[]; since: Date }): Digest | null {
  const since = input.since.getTime();
  const scored = new Set<number>();
  const tailored = new Set<number>();
  for (const e of input.events) {
    if (e.jobId === null || !(new Date(e.createdAt).getTime() > since)) continue;
    if (e.kind === "match_scored") scored.add(e.jobId);
    else if (TAILOR_KINDS.has(e.kind)) tailored.add(e.jobId);
  }

  // Only jobs still sitting in Matched: once applied to (or rejected), there's nothing to act on.
  const open = input.jobs.filter((j) => j.status === "Matched");
  const matches = open
    .filter((j) => scored.has(j.id) && j.score !== null)
    .sort((a, b) => b.score! - a.score! || a.id - b.id);
  const review = open
    .filter((j) => tailored.has(j.id) && (j.tailoredResume !== null || j.coverLetter !== null))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.id - b.id);

  if (matches.length === 0 && review.length === 0) return null;
  return { newMatches: section(matches), readyForReview: section(review) };
}

function section(jobs: DigestJob[]): DigestSection {
  return {
    items: jobs.slice(0, MAX_ITEMS).map((j) => ({ jobId: j.id, company: j.company, title: j.title, score: j.score })),
    more: Math.max(0, jobs.length - MAX_ITEMS),
  };
}
