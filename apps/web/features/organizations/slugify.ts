const MAX_SLUG_LENGTH = 48;

/**
 * Derives a slug suggestion from an organization name: lowercase ASCII words joined by single
 * hyphens, at most 48 characters. The result may still be too short (< 3) to be valid; the form
 * validates it with the contract schema.
 */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // strip accents: "Café" -> "Cafe"
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, "");
}
