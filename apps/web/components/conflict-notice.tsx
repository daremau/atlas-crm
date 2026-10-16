"use client";

import { Button } from "@/components/ui/button";

/**
 * Shown under an edit form after a version conflict (409, D-044). The user's input is still on
 * screen; "Load latest version" is the explicit, opt-in reset. Nothing is overwritten silently.
 */
export function ConflictNotice({
  pending,
  onLoadLatest,
}: {
  pending: boolean;
  onLoadLatest: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-muted-foreground">
        Your changes are still in the form. Loading the latest version replaces them.
      </p>
      <Button type="button" variant="outline" size="lg" disabled={pending} onClick={onLoadLatest}>
        Load latest version
      </Button>
    </div>
  );
}
