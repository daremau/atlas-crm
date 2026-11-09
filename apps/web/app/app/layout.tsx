import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { can } from "@atlas/contracts";
import { signOut } from "@/features/auth/actions";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ORG_COOKIE } from "@/features/organizations/current-organization";
import { OrgSwitcher } from "@/features/organizations/org-switcher";
import { Providers } from "./providers";
import { AppShell } from "@/components/app-shell";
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
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    membership = await getCurrentMembership();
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
    <Providers>
      <AppShell
        orgSwitcher={<OrgSwitcher orgs={context.orgs} currentId={context.current.id} />}
        canManageAutomations={
          membership !== null && can(membership.capabilities, "automations.manage")
        }
        orgId={context.current.id}
        userEmail={email}
        signOut={
          <form action={signOut}>
            <Button type="submit" variant="outline" size="lg" className="min-h-11 w-full">
              Sign out
            </Button>
          </form>
        }
      >
        {children}
      </AppShell>
    </Providers>
  );
}
