import type { Dashboard } from "@atlas/contracts";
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
    },
    {
      label: "Won revenue",
      value: formatMoney(dashboard.wonRevenue, "USD"),
      hint: "Active deals in won stages",
    },
    {
      label: "Closing this month",
      value: String(dashboard.closingThisMonth),
      hint: "Open deals with a close date this month",
    },
    {
      label: "Overdue tasks",
      value: String(dashboard.overdueTasks),
      hint: "Open tasks past their due date",
    },
  ];
  return (
    <section
      aria-label="Key figures"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {cards.map((card) => (
        <div
          key={card.label}
          className="flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-card p-4 text-card-foreground"
        >
          <p className="text-sm text-muted-foreground">{card.label}</p>
          <p className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
            {card.value}
          </p>
          <p className="text-xs text-muted-foreground">{card.hint}</p>
        </div>
      ))}
      <p className="text-xs text-muted-foreground sm:col-span-2 xl:col-span-4">
        Money totals sum stored amounts as-is across currencies.
      </p>
    </section>
  );
}
