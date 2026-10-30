import { z } from "zod";
import { moneyAmountResponseSchema } from "./money.js";

/**
 * Dashboard (CRM-032, D-075): one `GET /organizations/:orgId/dashboard` answered by
 * `public.get_dashboard`. Money travels as exact two-decimal strings (D-053); months are
 * `YYYY-MM` UTC buckets; datetimes are ISO 8601. Windows are fixed: revenue covers the last six
 * calendar months including the current one, lists hold five rows, tasks due soon spans seven
 * days. Totals sum stored amounts as-is (currencies are not converted).
 */
export const dashboardStageSchema = z.object({
  stageId: z.uuid(),
  stageName: z.string(),
  count: z.number().int().min(0),
});

export type DashboardStage = z.infer<typeof dashboardStageSchema>;

export const dashboardRevenueMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Expected YYYY-MM"),
  revenue: moneyAmountResponseSchema,
});

export type DashboardRevenueMonth = z.infer<typeof dashboardRevenueMonthSchema>;

export const dashboardDealSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  value: moneyAmountResponseSchema,
  currency: z.string(),
  stageName: z.string(),
  updatedAt: z.iso.datetime({ offset: true }),
});

export type DashboardDeal = z.infer<typeof dashboardDealSchema>;

export const dashboardTaskSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  dueAt: z.iso.datetime({ offset: true }),
  assigneeName: z.string().nullable(),
});

export type DashboardTask = z.infer<typeof dashboardTaskSchema>;

export const dashboardSchema = z.object({
  openValue: moneyAmountResponseSchema,
  wonRevenue: moneyAmountResponseSchema,
  closingThisMonth: z.number().int().min(0),
  overdueTasks: z.number().int().min(0),
  dealsByStage: z.array(dashboardStageSchema),
  revenueByMonth: z.array(dashboardRevenueMonthSchema),
  recentDeals: z.array(dashboardDealSchema),
  tasksDueSoon: z.array(dashboardTaskSchema),
});

export type Dashboard = z.infer<typeof dashboardSchema>;
