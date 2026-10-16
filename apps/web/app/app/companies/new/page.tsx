import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { can } from "@atlas/contracts";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { CompanyForm } from "@/features/companies/company-form";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "New company · Atlas CRM" };

export default async function NewCompanyPage() {
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    [members, membership] = await Promise.all([listOrgMembers(current.id), getCurrentMembership()]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load this page. Please try again."
        retryHref="/app/companies/new"
      />
    );
  }

  if (membership === null || !can(membership.capabilities, "companies.write")) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">You can&apos;t create companies</h1>
        <p className="text-muted-foreground">
          Your role in {current.name} can view companies but not add them.
        </p>
        <Link href="/app/companies" className="text-sm font-medium underline underline-offset-4">
          Back to companies
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-2xl flex-1 flex-col gap-4 px-4 py-8">
      <div>
        <Link
          href="/app/companies"
          className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
        >
          Back to companies
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">New company</h1>
      </div>
      <CompanyForm
        mode="create"
        orgId={current.id}
        members={members}
        currentUserId={userId}
        cancelHref="/app/companies"
      />
    </main>
  );
}
