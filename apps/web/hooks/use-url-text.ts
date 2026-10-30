"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A text input whose committed value lives in the URL. Typing is debounced (`commit` runs ~300ms
 * after the last keystroke, or immediately via `flush`), and the draft follows the URL when it
 * changes from outside (back/forward, "Clear filters") without clobbering what the user is typing.
 */
export function useUrlText(urlValue: string, commit: (value: string) => void, delayMs = 300) {
  const [draft, setDraft] = useState(urlValue);
  // Last URL value reacted to, and the last value this hook committed itself.
  const [seen, setSeen] = useState(urlValue);
  const [committed, setCommitted] = useState(urlValue);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  if (urlValue !== seen) {
    setSeen(urlValue);
    // A change we did not cause: show it.
    if (urlValue !== committed) setDraft(urlValue);
    setCommitted(urlValue);
  }

  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );

  function run(value: string) {
    clearTimeout(timer.current);
    const trimmed = value.trim();
    setCommitted(trimmed);
    commit(trimmed);
  }

  return {
    draft,
    onChange(value: string) {
      setDraft(value);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        run(value);
      }, delayMs);
    },
    flush() {
      run(draft);
    },
    /**
     * Commits `value` synchronously (no debounce): for inputs that only deliver complete values,
     * such as date pickers. Unlike `flush`, it takes the value explicitly, so calling it right
     * after `onChange` in the same handler cannot commit a stale draft.
     */
    commitNow(value: string) {
      setDraft(value);
      run(value);
    },
  };
}
