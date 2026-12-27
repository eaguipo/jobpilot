"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServer, requireUser } from "@/lib/supabase/server";
import { addSearchBoard, removeSearchBoard, requestJobSearch, type SearchRequest } from "@/lib/data";
import { parseBoardLink, SUPPORTED_BOARDS_HINT } from "@/lib/job-link";

export type SearchPanelState = { status: "idle" } | { status: "done"; message: string } | { status: "error"; error: string };

/** Story 23: watch a company's job board. */
export async function addBoardAction(_prev: SearchPanelState, formData: FormData): Promise<SearchPanelState> {
  await requireUser("/jobs");
  const input = formData.get("boardLink");
  const link = typeof input === "string" ? parseBoardLink(input) : null;
  if (!link) return { status: "error", error: `Paste a company's jobs page on ${SUPPORTED_BOARDS_HINT}, for example https://jobs.lever.co/acme.` };
  try {
    const added = await addSearchBoard(await createSupabaseServer(), link);
    if (!added) return { status: "error", error: "You already watch that company." };
  } catch (e) {
    // The 25-board limit comes with its own plain message.
    return { status: "error", error: e instanceof Error && /at most 25/.test(e.message) ? "You can watch at most 25 company boards." : "Couldn't add that company. Try again." };
  }
  revalidatePath("/jobs");
  return { status: "done", message: "Company added." };
}

export async function removeBoardAction(formData: FormData): Promise<void> {
  await requireUser("/jobs");
  const id = Number(formData.get("boardId"));
  if (!Number.isInteger(id)) return;
  await removeSearchBoard(await createSupabaseServer(), id);
  revalidatePath("/jobs");
}

const REQUEST_MESSAGES: Record<SearchRequest, { ok: boolean; text: string }> = {
  queued: { ok: true, text: "Search queued. It runs within the hour; new jobs appear below." },
  already_queued: { ok: true, text: "A search is already waiting to run." },
  no_boards: { ok: false, text: "Add at least one company first." },
  no_titles: { ok: false, text: "Add target job titles in your job preferences on the Profile page first." },
  too_soon: { ok: false, text: "You searched a moment ago. Try again in a few minutes." },
};

/** Story 23: "Run job search now". Takes no input; the arguments are what useActionState passes. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function runSearchAction(_prev: SearchPanelState, _formData: FormData): Promise<SearchPanelState> {
  await requireUser("/jobs");
  let outcome: SearchRequest;
  try {
    outcome = await requestJobSearch(await createSupabaseServer());
  } catch {
    return { status: "error", error: "Couldn't start the search. Try again." };
  }
  revalidatePath("/jobs");
  const m = REQUEST_MESSAGES[outcome];
  return m.ok ? { status: "done", message: m.text } : { status: "error", error: m.text };
}
