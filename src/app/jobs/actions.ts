"use server";

import { createSupabaseServer, requireUser } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { addJob, DataError, findJobByApplyUrl, findJobByCompanyTitle } from "@/lib/data";
import { checkNewJob, type JobField } from "@/lib/jobs";

type Values = Record<JobField, string>;

export type AddJobState =
  | { status: "idle" }
  | { status: "added"; jobId: number; label: string }
  | { status: "error"; errors: Partial<Record<JobField, string>>; values: Values };

export async function addJobAction(_prev: AddJobState, formData: FormData): Promise<AddJobState> {
  await requireUser(); // pages are guarded by middleware; actions check again
  const values: Values = {
    company: String(formData.get("company") ?? ""),
    title: String(formData.get("title") ?? ""),
    applyUrl: String(formData.get("applyUrl") ?? ""),
    description: String(formData.get("description") ?? ""),
  };
  const check = checkNewJob(values);
  if (!check.ok) return { status: "error", errors: check.errors, values };

  const db = await createSupabaseServer();
  const existing = await findJobByApplyUrl(db, check.job.applyUrl);
  if (existing) {
    return {
      status: "error",
      errors: { applyUrl: `Already added: ${existing.title} at ${existing.company}.` },
      values,
    };
  }

  // The same posting reached through another site has another link, but it is still one job.
  const sameJob = await findJobByCompanyTitle(db, check.job.company, check.job.title);
  if (sameJob) {
    return {
      status: "error",
      errors: { title: `You already have this job: ${sameJob.title} at ${sameJob.company}.` },
      values,
    };
  }

  let job;
  try {
    job = await addJob(db, check.job);
  } catch (e) {
    // Same link added at the same moment (e.g. double submit): the unique index wins.
    if (e instanceof DataError && e.code === "23505") {
      return { status: "error", errors: { applyUrl: "This job was already added." }, values };
    }
    throw e;
  }
  revalidatePath("/jobs");
  return { status: "added", jobId: job.id, label: `${job.title} at ${job.company}` };
}
