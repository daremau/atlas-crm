import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { listRelatedDeals } from "./api";
import { formatMoney } from "./money";
import { StageBadge } from "./stage-badge";

/** How many deals the company and contact pages list before pointing at the full list. */
export const RELATED_DEALS_LIMIT = 10;

/**
 * The deals of one company or contact, on their detail pages. A failed fetch renders an inline
 * message inside this section only, so the rest of the page still shows.
 */
export async function RelatedDealsSection({
  orgId,
  owner,
  canWrite,
}: {
  orgId: string;
  owner: { kind: "company" | "contact"; id: string };
  canWrite: boolean;
}) {
  let items: Awaited<ReturnType<typeof listRelatedDeals>>["items"] | null = null;
  let requestId: string | undefined;
  const filter = owner.kind === "company" ? { companyId: owner.id } : { contactId: owner.id };
  try {
    items = (await listRelatedDeals(orgId, filter, RELATED_DEALS_LIMIT)).items;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    requestId = error.requestId;
  }

  const param = `${owner.kind}Id=${encodeURIComponent(owner.id)}`;
  const listHref = `/app/deals?${param}`;
  const newHref = `/app/deals/new?${param}`;
  const headingId = `${owner.kind}-deals-heading`;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="text-lg font-semibold">
          Deals
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          {items !== null && items.length > 0 ? (
            <Link
              href={listHref}
              className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
            >
              View all
            </Link>
          ) : null}
          {canWrite ? (
            <Link href={newHref} className={buttonVariants({ variant: "outline", size: "lg" })}>
              Add deal
            </Link>
          ) : null}
        </div>
      </div>

      {items === null ? (
        <p role="alert" className="rounded-xl border border-border p-4 text-sm text-destructive">
          We could not load the deals for this {owner.kind}. Reload the page to try again.
          {requestId === undefined ? "" : ` (Reference: ${requestId})`}
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
          No deals for this {owner.kind} yet.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {items.map((deal) => (
            <li key={deal.id} className="flex flex-col gap-1 p-4 text-sm">
              <Link
                href={`/app/deals/${deal.id}`}
                className="w-fit font-medium underline-offset-4 hover:underline [overflow-wrap:anywhere]"
              >
                {deal.name}
              </Link>
              <span className="flex flex-wrap items-center gap-2">
                <StageBadge name={deal.stage.name} type={deal.stage.type} />
                <span className="tabular-nums [overflow-wrap:anywhere]">
                  {formatMoney(deal.value, deal.currency)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
