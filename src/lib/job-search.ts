/**
 * Decides which postings from a company board are worth adding (stories 23 and 24).
 * Pure, so every rule is easy to test: title and location matching against the user's
 * preferences, excluded companies, and duplicates.
 */

import { normaliseApplyUrl } from "./jobs";
import { isExcludedCompany, type Preferences } from "./preferences";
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

export interface FilterResult {
  kept: Posting[];
  /** Dropped for title, location or an excluded company. */
  filtered: number;
}

export function filterPostings(prefs: Preferences, postings: Posting[]): FilterResult {
  const kept = postings.filter(
    (p) => titleMatches(prefs.targetTitles, p.title) && locationMatches(prefs, p.location) && !isExcludedCompany(prefs, p.company),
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
