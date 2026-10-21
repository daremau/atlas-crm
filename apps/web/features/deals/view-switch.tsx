import Link from "next/link";
import { cn } from "cn";

const BASE =
  "inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/** "List | Board": two links, the current one marked with `aria-current="page"`. */
export function ViewSwitch({
  active,
  listHref,
  boardHref,
}: {
  active: "list" | "board";
  listHref: string;
  boardHref: string;
}) {
  const link = (view: "list" | "board", href: string, label: string) => (
    <Link
      href={href}
      aria-current={active === view ? "page" : undefined}
      className={cn(
        BASE,
        active === view
          ? "bg-background text-foreground shadow-sm"
          : "text-foreground hover:bg-background/60",
      )}
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label="Deals view" className="inline-flex gap-1 rounded-lg bg-muted p-1">
      {link("list", listHref, "List")}
      {link("board", boardHref, "Board")}
    </nav>
  );
}
