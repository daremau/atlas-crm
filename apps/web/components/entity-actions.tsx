"use client";

import { Button } from "@/components/ui/button";

/** Edit and Archive/Unarchive buttons for a detail page header. */
export function EntityActions({
  archived,
  onEdit,
  onArchive,
}: {
  archived: boolean;
  onEdit: () => void;
  onArchive: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="lg" onClick={onEdit}>
        Edit
      </Button>
      <Button size="lg" variant={archived ? "outline" : "destructive"} onClick={onArchive}>
        {archived ? "Unarchive" : "Archive"}
      </Button>
    </div>
  );
}
