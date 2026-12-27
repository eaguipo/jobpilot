/**
 * Decides which postings from a company board are worth adding (stories 23 and 24).
 * Pure, so every rule is easy to test: title and location matching against the user's
 * preferences, excluded companies, and duplicates.
 */

import { normaliseApplyUrl } from "./jobs";
import { isExcludedCompany, type Preferences, type Seniority } from "./preferences";
import type { Posting } from "./job-boards";

/** Most new jobs one search adds, so a big board doesn't flood the list. */
export const MAX_NEW_JOBS_PER_SEARCH = 25;

const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}+#]+/u).filter(Boolean);

/**
 * True if the title contains every word of at least one target title ("Backend Engineer"
 * matches "Senior Backend Engineer (Remote)" but not "Backend Designer").
 */
export function titleMatches(targetTitles: string[], title: string): boolean {
  const have = new Set(words(title));
  return targetTitles.some((target) => {
    const need = words(target);
    return need.length > 0 && need.every((w) => have.has(w));
  });
}

/** Free-text location against the work type and locations the user chose. */
export function locationMatches(prefs: Pick<Preferences, "locations" | "remote">, location: string): boolean {
  const text = location.toLowerCase();
  const isRemote = /\bremote\b/.test(text);
  const named = prefs.locations.length === 0 || prefs.locations.some((l) => text.includes(l.toLowerCase()));
  // "Remote" or "Anywhere" with no place named is open to everyone.
  const bareRemote = /^[\s(),/-]*(remote|anywhere|worldwide)[\s(),/-]*$/.test(text);
  switch (prefs.remote) {
    case "onsite":
      return !isRemote && named;
    case "remote":
      return isRemote && (named || bareRemote);
    case "hybrid":
      return named;
    case "any":
      return named || bareRemote;
  }
}

const LEVEL_WORDS: Record<Seniority, RegExp> = {
  intern: /\b(intern|internship|working student|werkstudent)\b/,
  junior: /\b(junior|jr|entry[- ]level|graduate|new grad)\b/,
  mid: /\b(mid|mid[- ]level|intermediate)\b/,
  senior: /\b(senior|sr)\b/,
  staff: /\b(staff|principal)\b/,
  lead: /\b(lead|manager|head of)\b/,
  executive: /\b(vp|vice president|director|chief|cto|cio|cpo|coo)\b/,
};

/** The levels a title says it is for ("Senior Staff Engineer" is both). Empty if it says nothing. */
export function titleLevels(title: string): Seniority[] {
  const t = title.toLowerCase().replace(/\./g, "");
  return (Object.keys(LEVEL_WORDS) as Seniority[]).filter((l) => LEVEL_WORDS[l].test(t));
}

/**
 * With levels chosen, a title that names levels must name one of them. A title that names none
 * passes, because many senior roles are advertised as just "Backend Engineer".
 */
export function seniorityMatches(selected: Seniority[], title: string): boolean {
  if (selected.length === 0) return true;
  const levels = titleLevels(title);
  return levels.length === 0 || levels.some((l) => selected.includes(l));
}

export interface FilterResult {
  kept: Posting[];
  /** Dropped for title, location or an excluded company. */
  filtered: number;
}

export function filterPostings(prefs: Preferences, postings: Posting[]): FilterResult {
  const kept = postings.filter(
    (p) =>
      titleMatches(prefs.targetTitles, p.title) &&
      seniorityMatches(prefs.seniority, p.title) &&
      locationMatches(prefs, p.location) && !isExcludedCompany(prefs, p.company),
  );
  return { kept, filtered: postings.length - kept.length };
}

/** "Acme, Inc." + "Sr. Engineer" → one comparable key, so the same job from two boards matches. */
export const jobKey = (company: string, title: string) => `${words(company).join(" ")}|${words(title).join(" ")}`;

export interface Known {
  applyUrls: Set<string>;
  keys: Set<string>;
}

/** What the user already has, from their saved jobs. */
export function knownJobs(jobs: { company: string; title: string; applyUrl: string }[]): Known {
  return {
    applyUrls: new Set(jobs.map((j) => normaliseApplyUrl(j.applyUrl) ?? j.applyUrl)),
    keys: new Set(jobs.map((j) => jobKey(j.company, j.title))),
  };
}

/**
 * Drops postings the user already has (same link, or same company and title) and repeats
 * within this search. Returns what's new, in order, and how many were duplicates.
 * Stops adding at `limit`; postings past it are neither kept nor counted as duplicates.
 */
export function dropDuplicates(postings: Posting[], known: Known, limit = MAX_NEW_JOBS_PER_SEARCH): { fresh: Posting[]; duplicates: number } {
  const urls = new Set(known.applyUrls);
  const keys = new Set(known.keys);
  const fresh: Posting[] = [];
  let duplicates = 0;
  for (const p of postings) {
    const url = normaliseApplyUrl(p.applyUrl) ?? p.applyUrl;
    const key = jobKey(p.company, p.title);
    if (urls.has(url) || keys.has(key)) {
      duplicates++;
      continue;
    }
    if (fresh.length >= limit) break;
    urls.add(url);
    keys.add(key);
    fresh.push({ ...p, applyUrl: url });
  }
  return { fresh, duplicates };
}
