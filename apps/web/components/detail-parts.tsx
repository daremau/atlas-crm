import { format } from "date-fns";
import { cn } from "cn";
import type { ReactNode } from "react";

/** One label/value pair inside a `<dl>` on a detail page. */
export function DetailField({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-0.5", className)}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** Absolute time; the server and the browser may be in different time zones. */
export function DetailTime({ value }: { value: string }) {
  return (
    <time dateTime={value} suppressHydrationWarning>
      {format(new Date(value), "d MMM yyyy, HH:mm")}
    </time>
  );
}
