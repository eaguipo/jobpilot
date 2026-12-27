"use client";

import { useActionState } from "react";
import type { SearchBoard, SearchRun } from "@/lib/data";
import type { NextSearch } from "@/lib/search-schedule";
import { addBoardAction, removeBoardAction, runSearchAction, type SearchPanelState } from "./search-actions";

const BOARD_NAMES = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby" } as const;
const idle: SearchPanelState = { status: "idle" };

function when(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function Status({ state, pending }: { state: SearchPanelState; pending: boolean }) {
  return (
    <p role="status" className={`text-sm ${state.status === "error" && !pending ? "text-red-600 dark:text-red-400" : "text-black/60 dark:text-white/60"}`}>
      {pending ? "" : state.status === "error" ? state.error : state.status === "done" ? state.message : ""}
    </p>
  );
}

/** Story 23: company boards to watch, "Run job search now", and when the last and next searches are. */
export function SearchPanel({
  boards,
  lastRun,
  next,
  searching,
}: {
  boards: SearchBoard[];
  lastRun: SearchRun | null;
  next: NextSearch;
  /** A search is queued or running right now. */
  searching: boolean;
}) {
  const [addState, add, adding] = useActionState<SearchPanelState, FormData>(addBoardAction, idle);
  const [runState, run, running] = useActionState<SearchPanelState, FormData>(runSearchAction, idle);

  return (
    <section aria-labelledby="job-search" className="mt-8 rounded-xl border border-black/10 p-4 dark:border-white/15">
      <h2 id="job-search" className="text-lg font-medium">
        Job search
      </h2>
      <p className="mt-1 text-sm text-black/60 dark:text-white/60">
        Pick the companies you want to work for. Twice a day JobPilot reads their open jobs and adds the ones that fit your{" "}
        <a href="/profile" className="text-blue-700 underline dark:text-blue-300">
          job preferences
        </a>
        .
      </p>

      <form action={add} aria-label="Add to watch list" className="mt-4 flex flex-wrap items-start gap-2">
        <label className="min-w-0 flex-1 text-sm font-medium">
          Careers page link
          <input
            name="boardLink"
            required
            placeholder="https://jobs.lever.co/acme"
            className="mt-1 w-full rounded-lg border border-black/20 bg-transparent px-3 py-2 text-sm font-normal dark:border-white/25"
          />
        </label>
        <button
          type="submit"
          disabled={adding}
          className="mt-6 rounded-lg border border-blue-600 px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50 dark:text-blue-300 dark:hover:bg-blue-950"
        >
          {adding ? "Adding…" : "Add company"}
        </button>
      </form>
      <div data-testid="board-status" className="mt-1">
        <Status state={addState} pending={adding} />
      </div>

      {boards.length > 0 && (
        <ul aria-label="Watch list" className="mt-3 flex flex-col gap-2">
          {boards.map((b) => (
            <li key={b.id} data-testid="board-row" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-black/10 px-3 py-2 text-sm dark:border-white/15">
              <div className="min-w-0">
                <span className="font-medium break-words">{b.slug}</span>{" "}
                <span className="text-black/50 dark:text-white/50">
                  {BOARD_NAMES[b.board]}
                  {b.region === "eu" ? " (EU)" : ""}
                </span>
                {b.lastError ? (
                  <p className="text-xs text-red-600 dark:text-red-400">{b.lastError}</p>
                ) : b.lastCheckedAt ? (
                  <p className="text-xs text-black/50 dark:text-white/50">Checked {when(b.lastCheckedAt)}</p>
                ) : (
                  <p className="text-xs text-black/50 dark:text-white/50">Not checked yet</p>
                )}
              </div>
              <form action={removeBoardAction}>
                <input type="hidden" name="boardId" value={b.id} />
                <button type="submit" aria-label={`Stop watching ${b.slug}`} className="rounded-lg border border-black/15 px-3 py-1 text-xs hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10">
                  Remove
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}

      <form action={run} aria-label="Run job search" className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={running || searching}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {running ? "Queuing…" : searching ? "Search waiting to run" : "Run job search now"}
        </button>
        <div data-testid="search-status">
          <Status state={runState} pending={running} />
        </div>
      </form>

      <dl className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-black/50 dark:text-white/50">Last search</dt>
        <dd data-testid="last-search">
          {lastRun ? (
            <>
              {when(lastRun.finishedAt)}: {lastRun.error ?? `added ${lastRun.jobsAdded} ${lastRun.jobsAdded === 1 ? "job" : "jobs"}`}
              <span className="text-black/50 dark:text-white/50">
                {" "}
                ({lastRun.postingsSeen} read, {lastRun.skippedFiltered} didn&apos;t fit, {lastRun.skippedDuplicate} already saved
                {lastRun.boardsFailed > 0 ? `, ${lastRun.boardsFailed} ${lastRun.boardsFailed === 1 ? "company" : "companies"} couldn't be read` : ""})
              </span>
            </>
          ) : (
            "Not yet"
          )}
        </dd>
        <dt className="text-black/50 dark:text-white/50">Next search</dt>
        <dd data-testid="next-search">
          {next.kind === "needs-setup"
            ? "Add a company and target job titles to turn on the automatic search."
            : next.kind === "soon"
              ? "Within the hour."
              : `After ${when(next.at.toISOString())}.`}
        </dd>
      </dl>
    </section>
  );
}
