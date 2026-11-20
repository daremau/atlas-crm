"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import {
  Building2,
  CheckSquare,
  ChevronsUpDown,
  FileClock,
  FileUp,
  Handshake,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  Workflow,
  Users,
  UserRound,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { cn } from "cn";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme";
import { NAV_ITEMS, isNavActive } from "@/features/shell/nav";
import { CommandPalette } from "@/features/search/command-palette";

const ICONS: Record<string, typeof Building2> = {
  Dashboard: LayoutDashboard,
  Companies: Building2,
  Contacts: Users,
  Deals: Handshake,
  Tasks: CheckSquare,
  Imports: FileUp,
  Automations: Workflow,
  "Audit log": FileClock,
  Settings,
};

function NavLinks({
  onNavigate,
  canManageAutomations,
}: {
  onNavigate?: () => void;
  canManageAutomations: boolean;
}) {
  const pathname = usePathname();
  const items = NAV_ITEMS.filter((item) => item.label !== "Automations" || canManageAutomations);
  return (
    <nav aria-label="Main">
      <ul className="flex flex-col gap-1">
        {items.map((item) => {
          const active = isNavActive(pathname, item);
          const Icon = ICONS[item.label] ?? Building2;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                {...(onNavigate === undefined ? {} : { onClick: onNavigate })}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                  active ? "bg-sidebar-accent text-sidebar-primary" : "text-sidebar-foreground/80",
                )}
              >
                <Icon aria-hidden className="size-4" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

interface AppShellProps {
  /** Server-rendered org switcher; shown in the sidebar and in the top bar. */
  orgSwitcher: ReactNode;
  /** Owners/admins only; the Automations link is hidden for everyone else (CRM-050). */
  canManageAutomations: boolean;
  /** The current organization id, for the command palette's scoped search. */
  orgId: string;
  userEmail: string;
  /** Server action that signs the user out. Rendered as the menu's Sign out item. */
  signOutAction: () => Promise<void>;
  children: ReactNode;
}

const menuItemClass =
  "flex min-h-9 w-full cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-muted data-[highlighted]:text-foreground";

/**
 * The user menu (CRM-080): the account button shows the signed-in email; opening it
 * reveals who is signed in and the Sign out item. Focus trap, arrows, Escape and
 * focus return come with the Base UI primitive — pinned by e2e like the members dialog.
 */
function Account({ email, signOutAction }: { email: string; signOutAction: () => Promise<void> }) {
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger
        aria-label={`Account menu for ${email}`}
        className="inline-flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-lg border border-sidebar-border px-2.5 text-sm font-medium text-sidebar-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:min-h-9 lg:border-border lg:text-foreground lg:hover:bg-muted lg:focus-visible:ring-ring"
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-md bg-sidebar-accent text-sidebar-primary lg:size-6 lg:bg-accent lg:text-accent-foreground">
          <UserRound aria-hidden className="size-4" />
        </span>
        <span className="min-w-0 flex-1 truncate text-left [overflow-wrap:anywhere]" title={email}>
          {email}
        </span>
        <ChevronsUpDown
          aria-hidden
          className="size-4 shrink-0 text-sidebar-foreground/70 lg:text-muted-foreground"
        />
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner align="end" sideOffset={6}>
          <BaseMenu.Popup className="z-50 min-w-60 max-w-[min(20rem,calc(100vw-2rem))] rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none">
            <BaseMenu.Group>
              <BaseMenu.GroupLabel className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                Signed in as
                <span className="block truncate text-sm text-foreground [overflow-wrap:anywhere]">
                  {email}
                </span>
              </BaseMenu.GroupLabel>
            </BaseMenu.Group>
            <BaseMenu.Separator className="my-1 h-px bg-border" />
            {/*
              A real form (not `formAction` on a detached button: a submit button with no
              associated form does nothing per HTML): the menu item renders the submit button.
            */}
            <form action={signOutAction}>
              <BaseMenu.Item
                nativeButton
                render={<button type="submit" className={menuItemClass} />}
              >
                <LogOut aria-hidden className="size-4 shrink-0" />
                Sign out
              </BaseMenu.Item>
            </form>
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

/**
 * Persistent frame of `/app/*`: a sidebar from 1024px up, a top bar with a navigation sheet below
 * that. The sheet traps focus, closes on Escape and returns focus to the menu button. The `⌘K`
 * command palette is mounted once here, with a trigger in the top bar at every width.
 */
export function AppShell({
  orgSwitcher,
  canManageAutomations,
  orgId,
  userEmail,
  signOutAction,
  children,
}: AppShellProps) {
  const [open, setOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen(true);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <div className="flex min-w-0 flex-1">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-5 overflow-y-auto bg-sidebar px-4 pt-5 pb-4 text-sidebar-foreground lg:flex">
        <Link
          href="/app"
          className="w-fit rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <Brand />
        </Link>
        {orgSwitcher}
        <NavLinks canManageAutomations={canManageAutomations} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-2 border-b border-border bg-card px-4 py-2 sm:px-6 lg:min-h-16 lg:px-8">
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger
              aria-label="Open menu"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-card outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 lg:hidden"
            >
              <Menu aria-hidden className="size-5" />
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40" />
              <Dialog.Popup className="fixed inset-y-0 left-0 z-50 flex w-[min(18rem,calc(100vw-3rem))] flex-col gap-5 overflow-y-auto bg-sidebar p-4 text-sidebar-foreground shadow-lg outline-none">
                <div className="flex items-center justify-between gap-2">
                  <Dialog.Title>
                    <Brand />
                  </Dialog.Title>
                  <Dialog.Close
                    aria-label="Close menu"
                    className="inline-flex size-11 items-center justify-center rounded-lg outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                  >
                    <X aria-hidden className="size-5" />
                  </Dialog.Close>
                </div>
                <NavLinks
                  canManageAutomations={canManageAutomations}
                  onNavigate={() => {
                    setOpen(false);
                  }}
                />
                <div className="mt-auto">
                  <Account email={userEmail} signOutAction={signOutAction} />
                </div>
              </Dialog.Popup>
            </Dialog.Portal>
          </Dialog.Root>
          <div className="min-w-0 flex-1 lg:hidden">{orgSwitcher}</div>
          <button
            type="button"
            aria-keyshortcuts="Control+K Meta+K"
            onClick={() => {
              setPaletteOpen(true);
            }}
            className="inline-flex size-11 shrink-0 items-center justify-center gap-2.5 rounded-lg border border-border bg-card text-muted-foreground outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 lg:h-9 lg:w-60 lg:px-3"
          >
            <Search aria-hidden className="size-5 shrink-0 lg:size-4" />
            <span className="sr-only flex-1 text-left text-sm lg:not-sr-only">Search records</span>
            <kbd
              aria-hidden
              className="hidden rounded border border-border bg-background px-1.5 py-0.5 text-xs lg:inline"
            >
              ⌘K
            </kbd>
          </button>
          <div className="flex min-w-0 shrink-0 items-center gap-2">
            <ThemeToggle className="size-11 lg:size-9" />
            <div className="hidden min-w-0 max-w-64 lg:block">
              <Account email={userEmail} signOutAction={signOutAction} />
            </div>
          </div>
        </header>
        {children}
        <CommandPalette orgId={orgId} open={paletteOpen} onOpenChange={setPaletteOpen} />
      </div>
    </div>
  );
}
