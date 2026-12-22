import type { Metadata } from "next";
import { isUnsubscribeToken } from "@/lib/digest-token";
import { UnsubscribeForm } from "./unsubscribe-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Unsubscribe · JobPilot", robots: { index: false } };

/**
 * Task 76: the link in every digest email. Opening it does nothing by itself (mail apps
 * and scanners open links to check them); the person has to press the button.
 */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  return (
    <main className="mx-auto w-full max-w-md px-4 py-12">
      <h1 className="text-2xl font-semibold">Unsubscribe</h1>
      {isUnsubscribeToken(token) ? (
        <>
          <p className="mt-2 mb-6 text-sm text-black/60 dark:text-white/60">Stop the daily JobPilot email digest?</p>
          <UnsubscribeForm token={token} />
        </>
      ) : (
        <p className="mt-2 text-sm text-red-600 dark:text-red-400">This unsubscribe link isn&apos;t valid. Open the latest digest email and try again.</p>
      )}
    </main>
  );
}
