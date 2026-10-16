import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrganizationContext } from "@/features/organizations/api";
import { roleLabel } from "@/features/organizations/roles";

export const metadata: Metadata = { title: "Atlas CRM" };

// Placeholder for the dashboard (CRM-032): shows the current organization and the caller's role.
export default async function AppHome() {
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");

  return (
    <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 px-4 py-16 text-center">
      <h1 className="w-full max-w-full min-w-0 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
        {current.name} · {roleLabel(current.role)}
      </h1>
      <p className="text-muted-foreground">Your dashboard will appear here.</p>
      <Link
        href="/app/companies"
        className="mt-4 flex min-h-11 w-full max-w-sm flex-col items-start gap-1 rounded-xl border border-border p-4 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="font-medium">Companies</span>
        <span className="text-sm text-muted-foreground">
          Browse, create and edit the companies you work with.
        </span>
      </Link>
    </main>
  );
}
