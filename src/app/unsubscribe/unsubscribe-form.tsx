"use client";

import Link from "next/link";
import { useActionState } from "react";
import { unsubscribeAction, type UnsubscribeState } from "./actions";

export function UnsubscribeForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<UnsubscribeState, FormData>(unsubscribeAction, { status: "idle" });
  if (state.status === "done") {
    return (
      <div data-testid="unsubscribe-done" className="flex flex-col gap-3">
        <p className="text-sm">You&apos;re unsubscribed. No more daily emails.</p>
        <Link href="/profile" className="text-sm text-blue-700 underline dark:text-blue-300">
          Turn it back on in your profile
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="token" value={token} />
      <button
        type="submit"
        disabled={pending}
        className="w-fit rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {pending ? "Unsubscribing…" : "Unsubscribe"}
      </button>
      {state.status === "error" && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
    </form>
  );
}
