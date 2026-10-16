import { Skeleton } from "@/components/ui/skeleton";

export default function CompaniesLoading() {
  return (
    <main
      aria-busy="true"
      className="mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-4 px-4 py-8"
    >
      <p role="status" className="sr-only">
        Loading companies…
      </p>
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-10 w-full" />
      <div className="flex flex-col gap-2">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-12 w-full" />
        ))}
      </div>
    </main>
  );
}
