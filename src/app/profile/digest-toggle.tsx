"use client";

import { useActionState } from "react";
import { setDigestAction, type DigestState } from "./actions";

/** Task 76: opt in or out of the daily email digest. Off until the user turns it on. */
export function DigestToggle({ initialEnabled, email }: { initialEnabled: boolean; email: string | null }) {
  const [state, action, pending] = useActionState<DigestState, FormData>(setDigestAction, { status: "idle" });
  const enabled = state.status === "saved" ? state.enabled : initialEnabled;

  return (
    <section aria-labelledby="digest-heading" className="flex flex-col gap-2">
      <h2 id="digest-heading" className="text-lg font-semibold">
        Daily email
      </h2>
      <p className="text-sm text-black/60 dark:text-white/60">
        One email a day{email ? ` to ${email}` : ""} with new matches and applications ready for your review. Nothing is sent on days
        with nothing new.
      </p>
      <form action={action} className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="enabled" defaultChecked={enabled} key={String(enabled)} className="h-4 w-4" />
          Email me a daily digest
        </label>
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg border border-blue-600 px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50 dark:text-blue-300 dark:hover:bg-blue-950"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        <p
          data-testid="digest-status"
          aria-live="polite"
          className={`text-sm ${state.status === "error" && !pending ? "text-red-600 dark:text-red-400" : "text-black/60 dark:text-white/60"}`}
        >
          {pending ? "" : state.status === "error" ? state.error : state.status === "saved" ? (state.enabled ? "Daily digest is on." : "Daily digest is off.") : ""}
        </p>
      </form>
    </section>
  );
}
