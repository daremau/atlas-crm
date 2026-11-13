import { Skeleton } from "@/components/ui/skeleton";

export default function AutomationRuleLoading() {
  return (
    <main
      aria-busy="true"
      className="mx-auto flex w-full min-w-0 max-w-xl flex-1 flex-col gap-3 px-4 py-8"
    >
      <p role="status" className="sr-only">
        Loading automation rule…
      </p>
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-48 w-full" />
    </main>
  );
}
