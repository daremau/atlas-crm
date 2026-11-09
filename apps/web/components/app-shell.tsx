"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  Building2,
  FileClock,
  FileUp,
  Handshake,
  LayoutDashboard,
  Menu,
  Search,
  Settings,
  Workflow,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { cn } from "cn";
import { NAV_ITEMS, isNavActive } from "@/features/shell/nav";
import { CommandPalette } from "@/features/search/command-palette";

const ICONS: Record<string, typeof Building2> = {
  Dashboard: LayoutDashboard,
  Companies: Building2,
  Contacts: Users,
  Deals: Handshake,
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
                  "flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
                  active ? "bg-muted text-foreground" : "text-muted-foreground",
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
  /** Server-rendered sign-out form. */
  signOut: ReactNode;
  children: ReactNode;
}

function Account({ email, signOut }: { email: string; signOut: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{email}</p>
      {signOut}
    </div>
  );
}

/**
 * Persistent frame of `/app/*`: a sidebar from 1024px up, a top bar with a navigation sheet below
 * that. The sheet traps focus, closes on Escape and returns focus to the menu button. The `⌘K`
 * command palette is mounted once here; its triggers live in the sidebar and the top bar.
 */
export function AppShell({
  orgSwitcher,
  canManageAutomations,
  orgId,
  userEmail,
  signOut,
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
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-6 border-r border-border bg-sidebar p-4 lg:flex">
        <Link href="/app" className="text-lg font-semibold tracking-tight">
          Atlas CRM
        </Link>
        {orgSwitcher}
        <NavLinks canManageAutomations={canManageAutomations} />
        <button
          type="button"
          onClick={() => {
            setPaletteOpen(true);
          }}
          className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Search aria-hidden className="size-4" />
          <span className="flex-1 text-left">Search…</span>
          <kbd className="rounded border border-border px-1.5 text-xs">⌘K</kbd>
        </button>
        <div className="mt-auto">
          <Account email={userEmail} signOut={signOut} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-border px-4 py-2 lg:hidden">
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger
              aria-label="Open menu"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-background outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <Menu aria-hidden className="size-5" />
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40" />
              <Dialog.Popup className="fixed inset-y-0 left-0 z-50 flex w-[min(18rem,calc(100vw-3rem))] flex-col gap-6 border-r border-border bg-popover p-4 text-popover-foreground shadow-lg outline-none">
                <div className="flex items-center justify-between gap-2">
                  <Dialog.Title className="text-lg font-semibold tracking-tight">
                    Atlas CRM
                  </Dialog.Title>
                  <Dialog.Close
                    aria-label="Close menu"
                    className="inline-flex size-11 items-center justify-center rounded-lg outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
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
                  <Account email={userEmail} signOut={signOut} />
                </div>
              </Dialog.Popup>
            </Dialog.Portal>
          </Dialog.Root>
          <div className="min-w-0 flex-1">{orgSwitcher}</div>
          <button
            type="button"
            aria-label="Search records"
            title="Search records (⌘K)"
            onClick={() => {
              setPaletteOpen(true);
            }}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-background outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Search aria-hidden className="size-5" />
          </button>
        </header>
        {children}
        <CommandPalette orgId={orgId} open={paletteOpen} onOpenChange={setPaletteOpen} />
      </div>
    </div>
  );
}
