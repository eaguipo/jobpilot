/** Validation for the job preferences form (story 14). Pure, so it is easy to test. */

export const REMOTE_OPTIONS = ["any", "remote", "hybrid", "onsite"] as const;
export type RemoteOption = (typeof REMOTE_OPTIONS)[number];
export const SENIORITY_LEVELS = ["intern", "junior", "mid", "senior", "staff", "lead", "executive"] as const;
export type Seniority = (typeof SENIORITY_LEVELS)[number];

export const MAX_TITLES = 20;
export const MAX_LOCATIONS = 20;
export const MAX_EXCLUDED = 100;
export const MAX_ITEM_CHARS = 100;
export const MAX_SALARY = 10_000_000;
export const MAX_DAILY_CAP = 50;
export const DEFAULT_DAILY_CAP = 10;

export interface Preferences {
  targetTitles: string[];
  locations: string[];
  remote: RemoteOption;
  /** Yearly, whole currency units; null = no minimum. */
  minSalary: number | null;
  seniority: Seniority[];
  excludedCompanies: string[];
  dailyApplicationCap: number;
}

export const DEFAULT_PREFERENCES: Preferences = {
  targetTitles: [],
  locations: [],
  remote: "any",
  minSalary: null,
  seniority: [],
  excludedCompanies: [],
  dailyApplicationCap: DEFAULT_DAILY_CAP,
};

export type PreferencesCheck = { ok: true; value: Preferences } | { ok: false; error: string };

/**
 * Splits a textarea (one item per line) or comma-separated text into trimmed items.
 * Blank lines are dropped and duplicates are removed ignoring case (the first spelling wins).
 */
export function parseList(input: unknown): string[] {
  if (typeof input !== "string") return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of input.split(/[\n\r,;]+/)) {
    const item = part.replace(/\s+/g, " ").trim();
    const key = item.toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function checkList(label: string, items: string[], max: number): string | null {
  if (items.length > max) return `Add at most ${max} ${label}.`;
  const long = items.find((i) => i.length > MAX_ITEM_CHARS);
  if (long) return `"${long.slice(0, 20)}…" is too long for ${label} (max ${MAX_ITEM_CHARS} characters).`;
  return null;
}

/** Whole number from a form field, or null for blank. NaN for anything else. */
function parseWholeNumber(input: unknown): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input !== "string") return NaN;
  const text = input.replace(/[\s,_]/g, "");
  if (text === "") return null;
  return /^\d{1,9}$/.test(text) ? Number(text) : NaN;
}

export function checkPreferences(form: { get(name: string): unknown; getAll(name: string): unknown[] }): PreferencesCheck {
  const targetTitles = parseList(form.get("targetTitles"));
  const locations = parseList(form.get("locations"));
  const excludedCompanies = parseList(form.get("excludedCompanies"));
  const listError =
    checkList("target titles", targetTitles, MAX_TITLES) ??
    checkList("locations", locations, MAX_LOCATIONS) ??
    checkList("excluded companies", excludedCompanies, MAX_EXCLUDED);
  if (listError) return { ok: false, error: listError };

  const remote = form.get("remote");
  if (!REMOTE_OPTIONS.includes(remote as RemoteOption)) return { ok: false, error: "Choose where you want to work: any, remote, hybrid or on-site." };

  const minSalary = parseWholeNumber(form.get("minSalary"));
  if (minSalary !== null && (Number.isNaN(minSalary) || minSalary > MAX_SALARY))
    return { ok: false, error: `Minimum salary must be a whole number from 0 to ${MAX_SALARY.toLocaleString("en-US")}, or left empty.` };

  const levels = form.getAll("seniority");
  if (!levels.every((l) => SENIORITY_LEVELS.includes(l as Seniority))) return { ok: false, error: "Pick seniority levels from the list." };
  // Keep the list's own order and drop repeats.
  const seniority = SENIORITY_LEVELS.filter((l) => levels.includes(l));

  const cap = parseWholeNumber(form.get("dailyApplicationCap"));
  if (cap === null || Number.isNaN(cap) || cap > MAX_DAILY_CAP)
    return { ok: false, error: `Daily application cap must be a whole number from 0 to ${MAX_DAILY_CAP}. Use 0 to pause applying.` };

  return {
    ok: true,
    value: { targetTitles, locations, remote: remote as RemoteOption, minSalary, seniority, excludedCompanies, dailyApplicationCap: cap },
  };
}

/** True if the company is on the user's excluded list (case-insensitive, whole name). */
export function isExcludedCompany(prefs: Pick<Preferences, "excludedCompanies">, company: string): boolean {
  const name = company.replace(/\s+/g, " ").trim().toLowerCase();
  return prefs.excludedCompanies.some((c) => c.toLowerCase() === name);
}
