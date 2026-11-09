import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { can } from "@atlas/contracts";
import { listPipelines } from "@/features/pipelines/api";
import { RuleForm } from "@/features/automations/rule-form";
import { stageOptions } from "@/features/automations/format";
import type { StageOption } from "@/features/automations/format";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "New automation · Atlas CRM" };

export default async function NewAutomationPage() {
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
        retryHref="/app/automations/new"
      />
    );
  }

  if (membership === null || !can(membership.capabilities, "automations.manage")) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">You can&apos;t create rules</h1>
        <p className="text-muted-foreground">
          Automations are managed by owners and admins of {current.name}.
        </p>
        <Link href="/app/automations" className="text-sm font-medium underline underline-offset-4">
          Back to automations
        </Link>
      </main>
    );
  }

  let stages: StageOption[];
  try {
    stages = stageOptions(await listPipelines(current.id));
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load this page. Please try again."
        retryHref="/app/automations/new"
      />
    );
  }

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col gap-4 px-4 py-8">
      <div>
        <Link
          href="/app/automations"
          className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
        >
          Back to automations
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">New rule</h1>
        <p className="text-muted-foreground">
          When a deal changes stage, check the conditions and create a task for someone to follow
          up.
        </p>
      </div>
      <RuleForm orgId={current.id} mode="create" stages={stages} />
    </main>
  );
}
