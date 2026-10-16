import type { Metadata } from "next";

// The URL carries a single-use token: never leak it through the Referer header (D-036). The same
// policy is sent as a response header from next.config.ts.
export const metadata: Metadata = { referrer: "no-referrer", robots: { index: false } };

export default function InviteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
