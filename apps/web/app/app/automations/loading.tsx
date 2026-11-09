import { Skeleton } from "@/components/ui/skeleton";

export default function AutomationsLoading() {
  return (
    <main
      aria-busy="true"
      className="mx-auto flex w-full min-w-0 max-w-4xl flex-1 flex-col gap-4 px-4 py-8"
    >
      <p role="status" className="sr-only">
        Loading automations…
      </p>
      <Skeleton className="h-8 w-44" />
      <div className="flex flex-col gap-3">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-28 w-full" />
        ))}
      </div>
    </main>
  );
}
