import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => undefined;

/**
 * `false` while rendering on the server and during hydration, `true` afterwards (D-066): a switch
 * from UTC to the browser's time zone is a normal re-render, never a hydration mismatch.
 */
export function useIsBrowser(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}
