"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RotateCcw } from "lucide-react";

export default function ApplicationError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[church-media-os] application error", error.digest ?? error.message);
  }, [error]);

  return (
    <div className="mx-auto max-w-lg rounded-xl border border-line bg-white px-6 py-10 text-center">
      <p className="eyebrow">Something went wrong</p>
      <h1 className="mt-2 font-display text-2xl text-midnight">This view could not be loaded</h1>
      <p className="mt-2 text-sm text-ink-muted">
        The operation was not completed. No partial record was written. You can retry, or return to the overview.
      </p>
      {error.digest ? <p className="mt-3 font-mono text-[11px] text-ink-soft">Reference: {error.digest}</p> : null}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center gap-2 rounded-lg bg-midnight px-4 py-2 text-sm font-medium text-ivory-50 hover:bg-midnight-800"
        >
          <RotateCcw className="h-4 w-4" /> Try again
        </button>
        <Link
          href="/overview"
          className="inline-flex items-center rounded-lg border border-line bg-ivory-50 px-4 py-2 text-sm font-medium text-midnight hover:border-gold/70"
        >
          Back to overview
        </Link>
      </div>
    </div>
  );
}
