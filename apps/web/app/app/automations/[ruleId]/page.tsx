import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { can } from "@atlas/contracts";
import { getAutomation } from "@/features/automations/api";
import { stageOptions } from "@/features/automations/format";
import type { StageOption } from "@/features/automations/format";
import { RuleForm } from "@/features/automations/rule-form";
import { listPipelines } from "@/features/pipelines/api";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Edit automation · Atlas CRM" };

export default async function EditAutomationPage({
  params,
}: {
  params: Promise<{ ruleId: string }>;
}) {
  const { ruleId } = await params;
  if (!z.uuid().safeParse(ruleId).success) notFound();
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
        message="We could not load this rule. Please try again."
        retryHref={`/app/automations/${ruleId}`}
      />
    );
  }

  if (membership === null || !can(membership.capabilities, "automations.manage")) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">You can&apos;t edit rules</h1>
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
  let rule: Awaited<ReturnType<typeof getAutomation>>;
  try {
    [rule, stages] = await Promise.all([
      getAutomation(current.id, ruleId),
      listPipelines(current.id).then(stageOptions),
    ]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    if (error.status === 404) notFound();
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load this rule. Please try again."
        retryHref={`/app/automations/${ruleId}`}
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
        <h1 className="text-2xl font-semibold tracking-tight">Edit rule</h1>
        <p className="text-muted-foreground">
          Changes apply to the next deal stage move. The rule is at version {rule.version}.
        </p>
      </div>
      <RuleForm orgId={current.id} mode="edit" stages={stages} initial={rule} />
    </main>
  );
}
