"use client";

import { useActionState } from "react";
import { MAX_DAILY_CAP, REMOTE_OPTIONS, SENIORITY_LEVELS, type Preferences } from "@/lib/preferences";
import { savePreferencesAction, type PreferencesState } from "./actions";

const REMOTE_LABELS = { any: "Any", remote: "Remote", hybrid: "Hybrid", onsite: "On-site" } as const;
const SENIORITY_LABELS = {
  intern: "Intern",
  junior: "Junior",
  mid: "Mid-level",
  senior: "Senior",
  staff: "Staff",
  lead: "Lead / Manager",
  executive: "Executive",
} as const;

const field = "w-full rounded-lg border border-black/20 bg-transparent px-3 py-2 text-sm dark:border-white/25";
const hint = "text-xs text-black/60 dark:text-white/60";

/** Story 14: what the user is looking for. Used for job search filters and the daily application cap. */
export function PreferencesForm({ initial }: { initial: Preferences }) {
  const [state, action, pending] = useActionState<PreferencesState, FormData>(savePreferencesAction, { status: "idle" });
  // Fields as text. After a save they show the tidied values; after a rejected save, what the user typed.
  const v =
    state.status === "error"
      ? state.draft
      : (() => {
          const p = state.status === "saved" ? state.prefs : initial;
          return {
            targetTitles: p.targetTitles.join("\n"),
            locations: p.locations.join("\n"),
            remote: p.remote as string,
            minSalary: p.minSalary === null ? "" : String(p.minSalary),
            seniority: p.seniority as string[],
            excludedCompanies: p.excludedCompanies.join("\n"),
            dailyApplicationCap: String(p.dailyApplicationCap),
          };
        })();
  // Remount the inputs when the values change, because React empties a form after its action runs.
  const key = JSON.stringify([state.status, v]);

  return (
    <section aria-labelledby="prefs-heading" className="flex flex-col gap-3">
      <h2 id="prefs-heading" className="text-lg font-semibold">
        Job preferences
      </h2>
      <p className="text-sm text-black/60 dark:text-white/60">What you are looking for. Everything here is optional except the daily cap.</p>
      <form action={action} key={key} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Target job titles
          <textarea name="targetTitles" rows={3} defaultValue={v.targetTitles} className={field} />
          <span className={`${hint} font-normal`}>One per line, for example “Backend Engineer”.</span>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Locations
          <textarea name="locations" rows={2} defaultValue={v.locations} className={field} />
          <span className={`${hint} font-normal`}>One per line: cities, regions or countries.</span>
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Work type
            <select name="remote" defaultValue={v.remote} className={field}>
              {REMOTE_OPTIONS.map((o) => (
                <option key={o} value={o}>
                  {REMOTE_LABELS[o]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Minimum yearly salary
            <input name="minSalary" inputMode="numeric" defaultValue={v.minSalary} placeholder="No minimum" className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Daily application cap
            <input name="dailyApplicationCap" inputMode="numeric" required defaultValue={v.dailyApplicationCap} className={field} />
            <span className={`${hint} font-normal`}>0 to {MAX_DAILY_CAP}. 0 pauses applying.</span>
          </label>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">Seniority</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {SENIORITY_LEVELS.map((level) => (
              <label key={level} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="seniority" value={level} defaultChecked={v.seniority.includes(level)} className="h-4 w-4" />
                {SENIORITY_LABELS[level]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Companies to skip
          <textarea name="excludedCompanies" rows={2} defaultValue={v.excludedCompanies} className={field} />
          <span className={`${hint} font-normal`}>One per line. Jobs from these companies are never applied to.</span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {pending ? "Saving…" : "Save preferences"}
          </button>
          <p
            data-testid="prefs-status"
            aria-live="polite"
            className={`text-sm ${state.status === "error" && !pending ? "text-red-600 dark:text-red-400" : "text-black/60 dark:text-white/60"}`}
          >
            {pending ? "" : state.status === "error" ? state.error : state.status === "saved" ? "Preferences saved." : ""}
          </p>
        </div>
      </form>
    </section>
  );
}
