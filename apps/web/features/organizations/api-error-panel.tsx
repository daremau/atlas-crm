import Link from "next/link";
import type { ApiError } from "@/lib/api/errors";

/** Server-rendered error state for a failed API call, with the support reference. */
export function ApiErrorPanel({
  error,
  message = "We could not load your organizations. Please try again.",
  retryHref = "/app",
}: {
  error: ApiError;
  message?: string;
  retryHref?: string;
}) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center">
      <h1 className="text-xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="max-w-md text-muted-foreground">{message}</p>
      {error.requestId ? (
        <p className="text-sm text-muted-foreground">Reference: {error.requestId}</p>
      ) : null}
      <Link href={retryHref} className="text-sm font-medium underline underline-offset-4">
        Try again
      </Link>
    </main>
  );
}
