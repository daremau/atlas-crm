import type { Activity } from "@atlas/contracts";

export const FORMER_MEMBER = "A former member";

/** The actor's display name, or "A former member" for a null or unknown author. */
export function actorName(actorId: string | null, names: ReadonlyMap<string, string>): string {
  if (actorId === null) return FORMER_MEMBER;
  return names.get(actorId) ?? FORMER_MEMBER;
}

const VERBS = {
  NOTE: "added a note",
  CALL: "logged a call",
  MEETING: "logged a meeting",
  EMAIL: "logged an email",
} as const;

/**
 * "Alice added a note", "Alice moved the deal from Qualified to Proposal",
 * "Alice completed the task "Send proposal"".
 */
export function describeActivity(activity: Activity, actor: string): string {
  if (activity.type === "SYSTEM") {
    const metadata = activity.metadata;
    if (metadata === null) return `${actor} updated the deal`;
    switch (metadata.kind) {
      case "deal.stage_changed":
        return `${actor} moved the deal from ${metadata.fromStageName} to ${metadata.toStageName}`;
      case "task.completed":
        return `${actor} completed the task “${metadata.title}”`;
    }
  }
  return `${actor} ${VERBS[activity.type]}`;
}
