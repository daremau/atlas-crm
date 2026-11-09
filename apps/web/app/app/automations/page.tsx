import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { can } from "@atlas/contracts";
import { ListPagination } from "@/components/list-parts";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { listAutomations } from "@/features/automations/api";
import { automationStatusLabel, describeAutomation } from "@/features/automations/format";
import { RuleActions } from "@/features/automations/rule-actions";
import { listPipelines } from "@/features/pipelines/api";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Automations · Atlas CRM" };

const PAGE_SIZE = 50;

function AccessPanel({ organizationName }: { organizationName: string }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">You can&apos;t manage automations</h1>
      <p className="text-muted-foreground">
        Automations are managed by owners and admins of {organizationName}. Ask one of them to make
        a change.
      </p>
      <Link href="/app" className="text-sm font-medium underline underline-offset-4">
        Back to the dashboard
      </Link>
    </main>
  );
}

export default async function AutomationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const cursor =
    typeof raw["cursor"] === "string" && raw["cursor"] !== "" ? raw["cursor"] : undefined;
  const notice = raw["notice"];
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");

  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    membership = await getCurrentMembership();
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load this page. Please try again."
        retryHref="/app/automations"
      />
    );
  }
  if (membership === null || !can(membership.capabilities, "automations.manage")) {
    return <AccessPanel organizationName={current.name} />;
  }

  let page: Awaited<ReturnType<typeof listAutomations>>;
  let stageNames: Map<string, string>;
  try {
    const [rules, pipelines] = await Promise.all([
      listAutomations(current.id, {
        limit: PAGE_SIZE,
        ...(cursor === undefined ? {} : { cursor }),
      }),
      listPipelines(current.id),
    ]);
    page = rules;
    stageNames = new Map(
      pipelines.flatMap((pipeline) =>
        pipeline.stages.map((stage) => [stage.id, `${stage.name} (${pipeline.name})`] as const),
      ),
    );
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    if (error.status === 400 && cursor !== undefined) redirect("/app/automations");
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load the automations. Please try again."
        retryHref="/app/automations"
      />
    );
  }

  const nextHref =
    page.nextCursor === null
      ? null
      : `/app/automations?cursor=${encodeURIComponent(page.nextCursor)}`;
  const empty = page.items.length === 0 && cursor === undefined;
  const createLink = (
    <Link href="/app/automations/new" className={buttonVariants({ size: "lg" })}>
      New rule
    </Link>
  );

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-4xl flex-1 flex-col gap-4 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Automations</h1>
        {empty ? null : createLink}
      </div>

      {notice === "created" || notice === "updated" || notice === "deleted" ? (
        <p role="status" className="text-sm text-muted-foreground">
          {notice === "created"
            ? "Rule created."
            : notice === "updated"
              ? "Rule saved."
              : "Rule deleted."}
        </p>
      ) : null}

      {empty ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-border p-6">
          <h2 className="text-lg font-semibold">No automation rules yet</h2>
          <p className="text-sm text-muted-foreground">
            Run a rule when a deal changes stage: for example, create a review task when a deal
            moves to Proposal and is worth more than 20,000.
          </p>
          {createLink}
        </div>
      ) : page.items.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-border p-6">
          <h2 className="text-lg font-semibold">No more rules</h2>
          <Link
            href="/app/automations"
            className="text-sm font-medium underline underline-offset-4"
          >
            Back to first page
          </Link>
        </div>
      ) : (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            Showing {page.items.length} {page.items.length === 1 ? "rule" : "rules"}
            {page.nextCursor === null ? "" : "; more are available"}.
          </p>
          <ul className="flex flex-col gap-3">
            {page.items.map((rule) => (
              <li key={rule.id} className="flex flex-col gap-2 rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/app/automations/${rule.id}`}
                    className="min-h-10 text-base font-medium underline-offset-4 hover:underline"
                  >
                    {rule.name}
                  </Link>
                  <Badge variant={rule.enabled ? "default" : "secondary"}>
                    {automationStatusLabel(rule.enabled)}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  {describeAutomation(rule, stageNames)}
                </p>
                <p className="text-xs text-muted-foreground">Version {rule.version}</p>
                <div className="flex flex-wrap items-start gap-3">
                  <Link
                    href={`/app/automations/${rule.id}`}
                    className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
                  >
                    Edit
                  </Link>
                  <RuleActions orgId={current.id} rule={rule} />
                </div>
              </li>
            ))}
          </ul>
          <ListPagination
            label="Automations"
            hint={`${String(page.items.length)} on this page`}
            firstHref="/app/automations"
            nextHref={nextHref}
            onLaterPage={cursor !== undefined}
          />
        </>
      )}
    </main>
  );
}
