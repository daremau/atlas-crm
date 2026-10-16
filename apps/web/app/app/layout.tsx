import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { signOut } from "@/features/auth/actions";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ORG_COOKIE } from "@/features/organizations/current-organization";
import { OrgSwitcher } from "@/features/organizations/org-switcher";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { createClient } from "@/lib/supabase/server";

export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Second, independent auth check: the proxy is only an optimistic redirect.
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/sign-in");
  const email = typeof data.claims.email === "string" ? data.claims.email : "";

  let context: Awaited<ReturnType<typeof getOrganizationContext>>;
  try {
    context = await getOrganizationContext();
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return <ApiErrorPanel error={error} />;
  }
  // A signed-in user without any organization must create one first.
  if (context.current === null) redirect("/onboarding");
  try {
    await getCurrentMembership();
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    // The membership vanished since the list was loaded: forget the remembered choice (once; with
    // no cookie to clear, retrying would loop).
    if (error.status === 404 && (await cookies()).has(ORG_COOKIE)) {
      redirect("/app/reset-organization");
    }
    return <ApiErrorPanel error={error} />;
  }

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <OrgSwitcher orgs={context.orgs} currentId={context.current.id} />
          <Link
            href="/app/settings/members"
            className="inline-flex min-h-9 items-center rounded-md px-1 text-sm font-medium underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            Settings
          </Link>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-muted-foreground sm:inline">{email}</span>
          <form action={signOut}>
            <Button type="submit" variant="outline">
              Sign out
            </Button>
          </form>
        </div>
      </header>
      {children}
    </div>
  );
}
