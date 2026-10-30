import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCompany } from "@/features/companies/api";
import type { CompanyOption } from "@/features/companies/search";
import { getContact } from "@/features/contacts/api";
import type { ContactOption } from "@/features/contacts/search";
import { DealForm } from "@/features/deals/deal-form";
import { canChooseDealOwner, canCreateDeal } from "@/features/deals/permissions";
import { requestedFirst } from "@/features/deals/stages";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { listPipelines } from "@/features/pipelines/api";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "New deal · Atlas CRM" };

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

export default async function NewDealPage({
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
  const pipelineId = uuidParam(query["pipelineId"]);

  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  let pipelines: Awaited<ReturnType<typeof listPipelines>>;
  let company: CompanyOption | null;
  let contact: ContactOption | null;
  try {
    [members, membership, pipelines, company, contact] = await Promise.all([
      listOrgMembers(current.id),
      getCurrentMembership(),
      listPipelines(current.id),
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
    ]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load this page. Please try again."
        retryHref="/app/deals/new"
      />
    );
  }

  const capabilities = membership?.capabilities ?? [];
  if (!canCreateDeal(capabilities)) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">You can&apos;t create deals</h1>
        <p className="text-muted-foreground">
          Your role in {current.name} can view deals but not add them.
        </p>
        <Link href="/app/deals" className="text-sm font-medium underline underline-offset-4">
          Back to deals
        </Link>
      </main>
    );
  }

  const backHref =
    company !== null
      ? `/app/companies/${company.id}`
      : contact !== null
        ? `/app/contacts/${contact.id}`
        : "/app/deals";
  const backLabel =
    company !== null
      ? `Back to ${company.name}`
      : contact !== null
        ? `Back to ${contact.fullName}`
        : "Back to deals";

  // A requested pipeline (e.g. from the board) starts the deal there; anything unknown falls
  // back to the default first (CRM-031).
  const ordered = requestedFirst(pipelines, pipelineId);

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-2xl flex-1 flex-col gap-4 px-4 py-8">
      <div>
        <Link
          href={backHref}
          className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
        >
          {backLabel}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">New deal</h1>
      </div>
      {pipelines.length === 0 ? (
        <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
          This organization has no pipeline yet, so a deal has nowhere to start.
        </p>
      ) : (
        <DealForm
          mode="create"
          orgId={current.id}
          members={members}
          currentUserId={userId}
          canChooseOwner={canChooseDealOwner(capabilities)}
          pipelines={ordered}
          initialCompany={company}
          initialContact={contact}
          cancelHref={backHref}
        />
      )}
    </main>
  );
}
