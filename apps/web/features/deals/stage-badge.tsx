import type { StageType } from "@atlas/contracts";
import { Badge } from "@/components/ui/badge";
import { cn } from "cn";
import { STAGE_TYPE_LABELS } from "./deal-row";

const STYLES: Record<StageType, string> = {
  OPEN: "bg-secondary text-secondary-foreground",
  WON: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  LOST: "bg-destructive/10 text-destructive dark:bg-destructive/20",
};

/**
 * A deal's stage as a badge. The stage type is also in the text ("Won"), not only in the colour,
 * so it never relies on colour alone.
 */
export function StageBadge({ name, type }: { name: string; type: StageType }) {
  return (
    <Badge
      variant="secondary"
      className={cn("h-auto min-h-5 whitespace-normal md:whitespace-nowrap", STYLES[type])}
    >
      <span className="[overflow-wrap:anywhere] md:[overflow-wrap:normal]">{name}</span>
      {type === "OPEN" ? null : <span className="sr-only"> ({STAGE_TYPE_LABELS[type]})</span>}
    </Badge>
  );
}
