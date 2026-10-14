"use client";

import { Button } from "@/components/ui/button";

// Server errors reach the browser without their message in production; the digest is the
// reference that matches the server log entry. Expected API failures are rendered by the layout
// (`ApiErrorPanel`) with the request id.
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main
      role="alert"
      className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center"
    >
      <h1 className="text-xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="max-w-md text-muted-foreground">
        An unexpected error occurred. You can try again.
      </p>
      {error.digest ? (
        <p className="text-sm text-muted-foreground">Reference: {error.digest}</p>
      ) : null}
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
