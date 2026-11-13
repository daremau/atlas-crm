"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";

export interface Crumb {
  /** Omitted for the current record: rendered as text with `aria-current="page"`. */
  href?: string;
  label: string;
}

/**
 * Breadcrumb trail (CRM-080). The single `nav[aria-label="Breadcrumb"]` landmark per page:
 * ancestor crumbs link back (the parent replaces the old "Back to X" link), the current
 * record is truncated text, never a link. Keyboard support is native links; Base UI is
 * not needed for a static trail.
 */
export function Breadcrumbs({ trail }: { trail: [Crumb, ...Crumb[]] }) {
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
        {trail.map((crumb, index) => {
          const last = index === trail.length - 1;
          return (
            <Fragment key={crumb.label}>
              {index > 0 ? (
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              ) : null}
              <li className="flex min-w-0 items-center gap-1">
                {last || crumb.href === undefined ? (
                  <span
                    aria-current={last ? "page" : undefined}
                    className="max-w-56 truncate font-medium"
                    title={crumb.label}
                  >
                    {crumb.label}
                  </span>
                ) : (
                  <Link
                    href={crumb.href}
                    className="max-w-56 truncate text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {crumb.label}
                  </Link>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
