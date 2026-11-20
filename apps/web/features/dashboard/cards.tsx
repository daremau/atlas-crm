import type { Dashboard } from "@atlas/contracts";
import { CalendarDays, CircleAlert, TrendingUp, Wallet } from "lucide-react";
import { formatMoney } from "@/features/deals/money";

/**
 * The four headline cards (server-rendered). Totals sum stored amounts as-is across currencies;
 * the subtitle says so. Values never reach logs; they only render here.
 */
export function DashboardCards({ dashboard }: { dashboard: Dashboard }) {
  const cards = [
    {
      label: "Open pipeline value",
      value: formatMoney(dashboard.openValue, "USD"),
      hint: "Active deals in open stages",
      icon: Wallet,
      tone: "bg-accent text-accent-foreground",
    },
    {
      label: "Won revenue",
      value: formatMoney(dashboard.wonRevenue, "USD"),
      hint: "Active deals in won stages",
      icon: TrendingUp,
      tone: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    },
    {
      label: "Closing this month",
      value: String(dashboard.closingThisMonth),
      hint: "Open deals with a close date this month",
      icon: CalendarDays,
      tone: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
    },
    {
      label: "Overdue tasks",
      value: String(dashboard.overdueTasks),
      hint: "Open tasks past their due date",
      icon: CircleAlert,
      tone: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
    },
  ];
  return (
    <section
      aria-label="Key figures"
      className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {cards.map(({ icon: Icon, tone, label, value, hint }) => (
        <div key={label} className="surface flex min-w-0 flex-col gap-1 px-4 py-4 2xl:px-5">
          <div className="mb-2 flex items-center gap-2.5">
            <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${tone}`}>
              <Icon aria-hidden className="size-4" />
            </span>
            <p className="text-sm font-medium text-muted-foreground">{label}</p>
          </div>
          <p className="text-[1.75rem] leading-tight font-semibold tracking-tight [overflow-wrap:anywhere] tabular-nums">
            {value}
          </p>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </div>
      ))}
      <p className="text-xs text-muted-foreground sm:col-span-2 xl:col-span-4">
        Money totals sum stored amounts as-is across currencies.
      </p>
    </section>
  );
}
