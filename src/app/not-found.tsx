import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-forest px-4">
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-forest-900 px-8 py-10 text-center text-ivory-100">
        <p className="text-[11px] uppercase tracking-label text-brass">Not found</p>
        <h1 className="mt-3 font-display text-3xl text-ivory-50">This record is not available</h1>
        <p className="mt-3 text-sm text-ivory-300/75">
          It may have been removed, or it belongs to an institution you are not a member of. Records are never exposed
          across institutions.
        </p>
        <Link
          href="/overview"
          className="mt-6 inline-flex items-center rounded-lg border border-brass/50 px-4 py-2 text-sm font-medium text-brass hover:bg-brass/10"
        >
          Return to the application
        </Link>
      </div>
    </main>
  );
}
