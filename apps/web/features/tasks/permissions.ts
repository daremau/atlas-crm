import { canWriteOwned } from "@atlas/contracts";
import type { Capability } from "@atlas/contracts";

/** Own vs all (D-069), the same pair the API's service decides with. */
const TASK_WRITE = { all: "tasks.write.all", own: "tasks.write.own" } as const;

/** May the caller edit, complete or archive this task? Managers any task, a rep only their own. */
export function canEditTask(
  capabilities: readonly Capability[],
  assignedTo: string | null,
  userId: string,
): boolean {
  return canWriteOwned(capabilities, TASK_WRITE, assignedTo, userId);
}

/** May the caller create a task at all, with any assignee? A rep creates their own only. */
export function canCreateTask(capabilities: readonly Capability[]): boolean {
  return capabilities.includes("tasks.write.all") || capabilities.includes("tasks.write.own");
}

/** Only `tasks.write.all` may assign a task to someone else (or to nobody). */
export function canChooseAssignee(capabilities: readonly Capability[]): boolean {
  return capabilities.includes("tasks.write.all");
}
