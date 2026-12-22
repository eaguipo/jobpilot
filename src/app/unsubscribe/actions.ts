"use server";

import { createSupabaseServer } from "@/lib/supabase/server";
import { unsubscribeDigest } from "@/lib/data";
import { isUnsubscribeToken } from "@/lib/digest-token";

export type UnsubscribeState = { status: "idle" } | { status: "done" } | { status: "error"; error: string };

/** Task 76: the emailed link. No sign-in needed; the token alone can only turn the digest off. */
export async function unsubscribeAction(_prev: UnsubscribeState, formData: FormData): Promise<UnsubscribeState> {
  const token = formData.get("token");
  if (!isUnsubscribeToken(token)) return { status: "error", error: "This unsubscribe link isn't valid." };
  try {
    await unsubscribeDigest(await createSupabaseServer(), token);
  } catch {
    return { status: "error", error: "Couldn't unsubscribe right now. Try again in a minute." };
  }
  // Same answer whether or not it was on: a token can't be used to find out.
  return { status: "done" };
}
