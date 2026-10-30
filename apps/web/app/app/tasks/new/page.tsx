import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCompany } from "@/features/companies/api";
import type { CompanyOption } from "@/features/companies/search";
import { getContact } from "@/features/contacts/api";
import type { ContactOption } from "@/features/contacts/search";
import { getDeal } from "@/features/deals/api";
import type { DealOption } from "@/features/deals/search";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { canChooseAssignee, canCreateTask } from "@/features/tasks/permissions";
import { TaskForm } from "@/features/tasks/task-form";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "New task · Atlas CRM" };

type Raw = string | string[] | undefined;

/** The id named by a query parameter; anything that is not a uuid preselects nothing. */
function uuidParam(raw: Raw): string | null {
  const parsed = z.uuid().safeParse(Array.isArray(raw) ? raw[0] : raw);
  return parsed.success ? parsed.data : null;
}

/** Runs a lookup for a preselection; a missing or unreadable record just preselects nothing. */
async function lookup<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return null;
  }
}

export default async function NewTaskPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, Raw>>;
}) {
  const query = await searchParams;
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  const companyId = uuidParam(query["companyId"]);
  const contactId = uuidParam(query["contactId"]);
  const dealId = uuidParam(query["dealId"]);

  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  let company: CompanyOption | null;
  let contact: ContactOption | null;
  let deal: DealOption | null;
  try {
    [members, membership, company, contact, deal] = await Promise.all([
      listOrgMembers(current.id),
      getCurrentMembership(),
      companyId === null
        ? Promise.resolve(null)
        : lookup(async () => {
            const found = await getCompany(current.id, companyId);
            return { id: found.id, name: found.name, archived: found.archivedAt !== null };
          }),
      contactId === null
        ? Promise.resolve(null)
        : lookup(async () => {
            const found = await getContact(current.id, contactId);
            return {
              id: found.id,
              fullName: found.fullName,
              email: found.email,
              companyName: found.company?.name ?? null,
            };
          }),
      dealId === null
        ? Promise.resolve(null)
        : lookup(async () => {
            const found = await getDeal(current.id, dealId);
            return { id: found.id, name: found.name, archived: found.archivedAt !== null };
          }),
    ]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load this page. Please try again."
        retryHref="/app/tasks/new"
      />
    );
  }

  const capabilities = membership?.capabilities ?? [];
  if (!canCreateTask(capabilities)) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">You can&apos;t create tasks</h1>
        <p className="text-muted-foreground">
          Your role in {current.name} can view tasks but not add them.
        </p>
        <Link href="/app/tasks" className="text-sm font-medium underline underline-offset-4">
          Back to tasks
        </Link>
      </main>
    );
  }

  const backHref =
    company !== null
      ? `/app/companies/${company.id}`
      : contact !== null
        ? `/app/contacts/${contact.id}`
        : deal !== null
          ? `/app/deals/${deal.id}`
          : "/app/tasks";
  const backLabel =
    company !== null
      ? `Back to ${company.name}`
      : contact !== null
        ? `Back to ${contact.fullName}`
        : deal !== null
          ? `Back to ${deal.name}`
          : "Back to tasks";

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-2xl flex-1 flex-col gap-4 px-4 py-8">
      <div>
        <Link
          href={backHref}
          className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
        >
          {backLabel}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">New task</h1>
      </div>
      <TaskForm
        mode="create"
        orgId={current.id}
        members={members}
        currentUserId={userId}
        canChooseAssignee={canChooseAssignee(capabilities)}
        initialCompany={company}
        initialContact={contact}
        initialDeal={deal}
        cancelHref={backHref}
      />
    </main>
  );
}
