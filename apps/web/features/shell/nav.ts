/** Primary navigation of the signed-in app. `match` is the path prefix that marks a link active. */
export interface NavItem {
  label: string;
  href: string;
  match: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { label: "Companies", href: "/app/companies", match: "/app/companies" },
  { label: "Contacts", href: "/app/contacts", match: "/app/contacts" },
  { label: "Deals", href: "/app/deals", match: "/app/deals" },
  { label: "Tasks", href: "/app/tasks", match: "/app/tasks" },
  { label: "Settings", href: "/app/settings/members", match: "/app/settings" },
];

/** A link is active on its own path and below it (`/app/companies/123`), never on a look-alike. */
export function isNavActive(pathname: string, item: NavItem): boolean {
  return pathname === item.match || pathname.startsWith(`${item.match}/`);
}
