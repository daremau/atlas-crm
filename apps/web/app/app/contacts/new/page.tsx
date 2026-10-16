import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { can } from "@atlas/contracts";
import { getCompany } from "@/features/companies/api";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import type { CompanyOption } from "@/features/companies/search";
import { ContactForm } from "@/features/contacts/contact-form";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "New contact · Atlas CRM" };

/** The company named by `?companyId=`; a missing or unreadable one simply preselects nothing. */
async function preselectedCompany(
  orgId: string,
  raw: string | string[] | undefined,
): Promise<CompanyOption | null> {
  const companyId = z.uuid().safeParse(Array.isArray(raw) ? raw[0] : raw);
  if (!companyId.success) return null;
  try {
    const company = await getCompany(orgId, companyId.data);
    return { id: company.id, name: company.name, archived: company.archivedAt !== null };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return null;
  }
}

export default async function NewContactPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  let company: CompanyOption | null;
  try {
    [members, membership, company] = await Promise.all([
      listOrgMembers(current.id),
      getCurrentMembership(),
      preselectedCompany(current.id, query["companyId"]),
    ]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load this page. Please try again."
        retryHref="/app/contacts/new"
      />
    );
  }

  if (membership === null || !can(membership.capabilities, "contacts.write")) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">You can&apos;t create contacts</h1>
        <p className="text-muted-foreground">
          Your role in {current.name} can view contacts but not add them.
        </p>
        <Link href="/app/contacts" className="text-sm font-medium underline underline-offset-4">
          Back to contacts
        </Link>
      </main>
    );
  }

  const backHref = company === null ? "/app/contacts" : `/app/companies/${company.id}`;
  return (
    <main className="mx-auto flex w-full min-w-0 max-w-2xl flex-1 flex-col gap-4 px-4 py-8">
      <div>
        <Link
          href={backHref}
          className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
        >
          {company === null ? "Back to contacts" : `Back to ${company.name}`}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">New contact</h1>
      </div>
      <ContactForm
        mode="create"
        orgId={current.id}
        members={members}
        currentUserId={userId}
        initialCompany={company}
        cancelHref={backHref}
      />
    </main>
  );
}
