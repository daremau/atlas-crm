"use client";

import { Menu } from "@base-ui/react/menu";
import { Building2, Check, ChevronsUpDown, Plus } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import type { Organization } from "@atlas/contracts";
import { selectOrganization } from "./actions";
import { roleLabel } from "./roles";

const itemClass =
  "flex min-h-9 cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-muted data-[highlighted]:text-foreground";

/** Lists the caller's organizations, marks the current one and links to "Create organization". */
export function OrgSwitcher({ orgs, currentId }: { orgs: Organization[]; currentId: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const current = orgs.find((org) => org.id === currentId);

  function choose(orgId: string) {
    if (orgId === currentId) return;
    setError(undefined);
    startTransition(async () => {
      const result = await selectOrganization(orgId);
      if (!result.ok) setError(result.error ?? "Could not switch organization.");
    });
  }

  return (
    <div className="flex min-w-0 max-w-full flex-col">
      <Menu.Root>
        <Menu.Trigger
          aria-label={`${current?.name ?? "Select organization"} (switch organization)`}
          disabled={pending}
          className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg border border-border bg-card px-2.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 lg:border-sidebar-border lg:bg-sidebar-accent lg:text-sidebar-foreground lg:hover:border-sidebar-ring lg:hover:bg-sidebar-accent lg:focus-visible:ring-sidebar-ring"
        >
          <Building2 aria-hidden className="size-4 shrink-0 text-primary lg:text-sidebar-primary" />
          <span className="flex-1 truncate text-left" title={current?.name}>
            {current?.name ?? "Select organization"}
          </span>
          <ChevronsUpDown
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground lg:text-sidebar-foreground/70"
          />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="start" sideOffset={6}>
            <Menu.Popup className="z-50 min-w-60 max-w-[min(20rem,calc(100vw-2rem))] rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none">
              <Menu.Group>
                <Menu.GroupLabel className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                  Organizations
                </Menu.GroupLabel>
                {orgs.map((org) => (
                  <Menu.Item
                    key={org.id}
                    className={itemClass}
                    aria-current={org.id === currentId ? "true" : undefined}
                    onClick={() => {
                      choose(org.id);
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate" title={org.name}>
                      {org.name}
                    </span>
                    <span className="text-xs text-muted-foreground">{roleLabel(org.role)}</span>
                    {org.id === currentId ? (
                      <Check aria-label="Current organization" className="size-4 shrink-0" />
                    ) : (
                      <span aria-hidden className="size-4 shrink-0" />
                    )}
                  </Menu.Item>
                ))}
              </Menu.Group>
              <Menu.Separator className="my-1 h-px bg-border" />
              <Menu.LinkItem render={<Link href="/onboarding" />} className={itemClass}>
                <Plus aria-hidden className="size-4" />
                Create organization
              </Menu.LinkItem>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {error ? (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
