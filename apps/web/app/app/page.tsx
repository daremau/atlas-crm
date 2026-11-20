import type { Metadata } from "next";
import { Plus } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { getDashboard } from "@/features/dashboard/api";
import { DashboardCards } from "@/features/dashboard/cards";
import { DueSoonTasks, RecentDeals } from "@/features/dashboard/recent-lists";
import { RevenueChart } from "@/features/dashboard/revenue-chart";
import { StageChart } from "@/features/dashboard/stage-chart";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getOrganizationContext } from "@/features/organizations/api";
import { roleLabel } from "@/features/organizations/roles";
import { canCreateDeal } from "@/features/deals/permissions";
import { canCreateTask } from "@/features/tasks/permissions";
import { getCurrentMembership } from "@/features/organizations/api";
import { getSignedInUserId } from "@/features/shared/session-data";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Dashboard · Atlas CRM" };

// The organization home (CRM-032): headline figures, stage and revenue charts, and the two
// short lists, all from one dashboard call. A brand-new organization gets zeros and empty
// states, never an error.
export default async function AppHome() {
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  let dashboard: Awaited<ReturnType<typeof getDashboard>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    [dashboard, membership] = await Promise.all([getDashboard(current.id), getCurrentMembership()]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load the dashboard. Please try again."
        retryHref="/app"
      />
    );
  }

  const canWrite = membership !== null && canCreateDeal(membership.capabilities);

  return (
    <main className="workspace-page gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="workspace-title">Dashboard</h1>
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {current.name} · {roleLabel(current.role)}
          </p>
        </div>
        {canWrite ? (
          <Link href="/app/deals/new" className={buttonVariants({ size: "lg" })}>
            <Plus aria-hidden />
            Create deal
          </Link>
        ) : null}
      </div>

      <DashboardCards dashboard={dashboard} />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <StageChart groups={dashboard.dealsByStage} />
        <RevenueChart months={dashboard.revenueByMonth} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <RecentDeals deals={dashboard.recentDeals} canCreate={canWrite} />
        <DueSoonTasks
          tasks={dashboard.tasksDueSoon}
          canCreate={canCreateTask(membership?.capabilities ?? [])}
        />
      </div>
    </main>
  );
}
