import { format, parseISO } from "date-fns";
import type { Deal, StageType } from "@atlas/contracts";

/** A deal plus the owner's display name, resolved by the server so the table stays dumb. */
export type DealRow = Deal & { ownerName: string };

/** Human label of a stage type, for the status filter and badges' accessible text. */
export const STAGE_TYPE_LABELS: Record<StageType, string> = {
  OPEN: "Open",
  WON: "Won",
  LOST: "Lost",
};

/** `"2027-01-31"` -> `"31 Jan 2027"`. The date has no time zone, so it is read as a calendar date. */
export function formatCloseDate(date: string): string {
  return format(parseISO(date), "d MMM yyyy");
}
