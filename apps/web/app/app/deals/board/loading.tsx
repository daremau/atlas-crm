import { Skeleton } from "@/components/ui/skeleton";

export default function BoardLoading() {
  return (
    <main
      aria-busy="true"
      className="mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-4 px-4 py-8"
    >
      <p role="status" className="sr-only">
        Loading the board…
      </p>
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-10 w-full" />
      <div className="-mx-4 flex gap-3 overflow-hidden px-4">
        {Array.from({ length: 4 }, (_, column) => (
          <div key={column} className="flex w-72 shrink-0 flex-col gap-2">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ))}
      </div>
    </main>
  );
}
