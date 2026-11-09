import { Skeleton } from "@/components/ui/skeleton";

export default function ImportDetailLoading() {
  return (
    <main
      aria-busy="true"
      className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col gap-4 px-4 py-8"
    >
      <p role="status" className="sr-only">
        Loading import…
      </p>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-40 w-full" />
    </main>
  );
}
