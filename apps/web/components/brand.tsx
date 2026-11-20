import { Layers3 } from "lucide-react";

export function Brand() {
  return (
    <span className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-tight">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
        <Layers3 aria-hidden className="size-4.5" />
      </span>
      Atlas CRM
    </span>
  );
}
