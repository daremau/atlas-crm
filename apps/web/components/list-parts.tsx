import { format, formatDistanceToNow } from "date-fns";
import Link from "next/link";

/** Placeholder for an empty cell, announced as "None". */
export function Dash() {
  return (
    <span aria-label="None" className="text-muted-foreground">
      –
    </span>
  );
}

/** Relative time with the absolute time in `title`. Server and browser time zones may differ. */
export function RelativeTime({ value }: { value: string }) {
  const date = new Date(value);
  return (
    <time
      dateTime={value}
      title={format(date, "d MMM yyyy, HH:mm")}
      suppressHydrationWarning
      className="whitespace-nowrap"
    >
      {formatDistanceToNow(date, { addSuffix: true })}
    </time>
  );
}

const PAGE_LINK =
  "inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4";

/** "Back to first page" / "Next page" under a keyset-paginated list. */
export function ListPagination({
  label,
  hint,
  firstHref,
  nextHref,
  onLaterPage,
}: {
  label: string;
  hint: string;
  firstHref: string;
  nextHref: string | null;
  onLaterPage: boolean;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-4">
      {onLaterPage ? (
        <Link href={firstHref} className={PAGE_LINK}>
          Back to first page
        </Link>
      ) : null}
      {nextHref !== null ? (
        <Link href={nextHref} className={PAGE_LINK}>
          Next page
        </Link>
      ) : null}
      <span className="text-sm text-muted-foreground">{hint}</span>
    </nav>
  );
}
