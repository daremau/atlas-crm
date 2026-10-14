/**
 * Validates the post-sign-in `next` redirect target. Only same-origin relative paths under
 * `/app` are allowed; anything else returns null (prevents open redirects).
 */
export function safeNext(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  // Reject control characters and backslashes anywhere, which browsers may normalize to "/".
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code <= 0x1f || code === 0x7f || char === "\\") return null;
  }

  let url: URL;
  try {
    url = new URL(value, "http://placeholder.invalid");
  } catch {
    return null;
  }
  if (url.origin !== "http://placeholder.invalid") return null;
  if (url.pathname !== "/app" && !url.pathname.startsWith("/app/")) return null;

  return url.pathname + url.search;
}
