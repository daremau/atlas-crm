"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import type { ReactNode } from "react";

/**
 * One TanStack Query client for the signed-in app (D-049). It serves client-interactive reads
 * only, such as the company combobox; page data still comes from Server Components. Query keys
 * always start with `["org", orgId, ...]`.
 */
export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // Each caller shows its own error state; silent retries would hide it for seconds.
          queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
