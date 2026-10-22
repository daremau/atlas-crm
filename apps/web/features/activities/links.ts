import type { CreateActivityRequest } from "@atlas/contracts";

export type ActivityLinks = Pick<CreateActivityRequest, "companyId" | "contactId" | "dealId">;

/** What the timeline lists: exactly one of these (the API refuses anything else). */
export type TimelineTarget = { dealId: string } | { companyId: string } | { contactId: string };

/**
 * D-064: links are set at write time. A deal's note also appears on its current company and primary
 * contact, a contact's on its company, a company's on the company only. Later re-links do not
 * rewrite history.
 */
export type LinkSource =
  | { kind: "deal"; id: string; companyId: string | null; primaryContactId: string | null }
  | { kind: "contact"; id: string; companyId: string | null }
  | { kind: "company"; id: string };

export function activityLinks(source: LinkSource): ActivityLinks {
  switch (source.kind) {
    case "deal":
      return {
        dealId: source.id,
        ...(source.companyId === null ? {} : { companyId: source.companyId }),
        ...(source.primaryContactId === null ? {} : { contactId: source.primaryContactId }),
      };
    case "contact":
      return {
        contactId: source.id,
        ...(source.companyId === null ? {} : { companyId: source.companyId }),
      };
    case "company":
      return { companyId: source.id };
  }
}

export function timelineTarget(source: LinkSource): TimelineTarget {
  switch (source.kind) {
    case "deal":
      return { dealId: source.id };
    case "contact":
      return { contactId: source.id };
    case "company":
      return { companyId: source.id };
  }
}

/** A bounded, non-empty cursor from the page's search params; anything else is ignored. */
export function parseActivityCursor(value: string | string[] | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.length > 0 && value.length <= 512 ? value : undefined;
}
