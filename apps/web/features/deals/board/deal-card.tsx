import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";
import { formatCloseDate } from "../deal-row";
import { formatMoney } from "../money";
import type { BoardCard } from "./board-model";

/** The deal facts on a card. Pure display: the handle and the menu arrive as slots. */
export function DealCardView({
  card,
  handle,
  menu,
  className,
  asPreview = false,
  moving = false,
}: {
  card: BoardCard;
  handle?: ReactNode;
  menu?: ReactNode;
  className?: string;
  /** The lifted copy in the drag overlay: no link, nothing focusable. */
  asPreview?: boolean;
  /** A move is in flight: say so in text (dimming would fail colour contrast). */
  moving?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-1 rounded-lg border border-border bg-card p-1 text-sm text-card-foreground shadow-xs",
        className,
      )}
    >
      {handle}
      <div className={cn("min-w-0 flex-1 py-2", handle === undefined && "pl-2")}>
        {asPreview ? (
          <p className="font-semibold [overflow-wrap:anywhere]">{card.name}</p>
        ) : (
          <Link
            href={`/app/deals/${card.id}`}
            className="font-semibold underline-offset-4 outline-none [overflow-wrap:anywhere] hover:text-primary hover:underline focus-visible:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {card.name}
          </Link>
        )}
        <dl className="mt-1.5 flex flex-col gap-1 text-xs text-muted-foreground">
          <div className="flex gap-1">
            <dt className="sr-only">Value</dt>
            <dd className="text-sm font-medium text-primary tabular-nums">
              {formatMoney(card.value, card.currency)}
            </dd>
          </div>
          {card.companyName === null ? null : (
            <div className="flex gap-1">
              <dt className="sr-only">Company</dt>
              <dd className="[overflow-wrap:anywhere]">{card.companyName}</dd>
            </div>
          )}
          <div className="flex gap-1">
            <dt className="sr-only">Owner</dt>
            <dd className="[overflow-wrap:anywhere]">{card.ownerName}</dd>
          </div>
          {card.expectedCloseDate === null ? null : (
            <div className="flex gap-1">
              <dt>Closes</dt>
              <dd>{formatCloseDate(card.expectedCloseDate)}</dd>
            </div>
          )}
        </dl>
        {moving ? <p className="mt-1 text-sm font-medium text-foreground">Moving…</p> : null}
      </div>
      {menu}
    </div>
  );
}
