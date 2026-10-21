import { canWriteOwned } from "@atlas/contracts";
import type { Capability } from "@atlas/contracts";

/** Own vs all (D-054), the same pair the API's service decides with. */
const DEAL_WRITE = { all: "deals.write.all", own: "deals.write.own" } as const;

/** May the caller edit or archive this deal? Managers any deal, a rep only their own. */
export function canEditDeal(
  capabilities: readonly Capability[],
  ownerId: string | null,
  userId: string,
): boolean {
  return canWriteOwned(capabilities, DEAL_WRITE, ownerId, userId);
}

/** May the caller create a deal at all, with any owner? A rep creates their own only. */
export function canCreateDeal(capabilities: readonly Capability[]): boolean {
  return capabilities.includes("deals.write.all") || capabilities.includes("deals.write.own");
}

/** Only `deals.write.all` may assign a deal to someone else (or to nobody). */
export function canChooseDealOwner(capabilities: readonly Capability[]): boolean {
  return capabilities.includes("deals.write.all");
}
