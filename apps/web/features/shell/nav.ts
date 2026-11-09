/** Primary navigation of the signed-in app. `match` is the path prefix that marks a link active. */
export interface NavItem {
  label: string;
  href: string;
  match: string;
  /** Only an exact path match counts (for `/app` itself, which prefixes everything). */
  exact?: boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { label: "Dashboard", href: "/app", match: "/app", exact: true },
  { label: "Companies", href: "/app/companies", match: "/app/companies" },
  { label: "Contacts", href: "/app/contacts", match: "/app/contacts" },
  { label: "Deals", href: "/app/deals", match: "/app/deals" },
  { label: "Tasks", href: "/app/tasks", match: "/app/tasks" },
  { label: "Imports", href: "/app/imports", match: "/app/imports" },
  { label: "Automations", href: "/app/automations", match: "/app/automations" },
  { label: "Audit log", href: "/app/audit", match: "/app/audit" },
  { label: "Settings", href: "/app/settings/members", match: "/app/settings" },
];

/** A link is active on its own path and below it (`/app/companies/123`), never on a look-alike. */
export function isNavActive(pathname: string, item: NavItem): boolean {
  if (item.exact === true) return pathname === item.match;
  return pathname === item.match || pathname.startsWith(`${item.match}/`);
}
