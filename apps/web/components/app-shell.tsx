"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Building2, Handshake, Menu, Settings, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { ReactNode } from "react";
import { cn } from "cn";
import { NAV_ITEMS, isNavActive } from "@/features/shell/nav";

const ICONS: Record<string, typeof Building2> = {
  Companies: Building2,
  Contacts: Users,
  Deals: Handshake,
  Settings,
};

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main">
      <ul className="flex flex-col gap-1">
        {NAV_ITEMS.map((item) => {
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
 * that. The sheet traps focus, closes on Escape and returns focus to the menu button.
 */
export function AppShell({ orgSwitcher, userEmail, signOut, children }: AppShellProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex min-w-0 flex-1">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-6 border-r border-border bg-sidebar p-4 lg:flex">
        <Link href="/app" className="text-lg font-semibold tracking-tight">
          Atlas CRM
        </Link>
        {orgSwitcher}
        <NavLinks />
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
        </header>
        {children}
      </div>
    </div>
  );
}
