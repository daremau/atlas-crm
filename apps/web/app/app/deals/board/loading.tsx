import { Skeleton } from "@/components/ui/skeleton";

export default function BoardLoading() {
  return (
    <main aria-busy="true" className="workspace-page gap-5">
      <p role="status" className="sr-only">
        Loading the board…
      </p>
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-22 w-full" />
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 4 }, (_, column) => (
          <div key={column} className="flex w-64 shrink-0 flex-col gap-2.5">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ))}
      </div>
    </main>
  );
}
