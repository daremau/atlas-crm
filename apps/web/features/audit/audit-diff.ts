export interface DiffField {
  field: string;
  before: string | null;
  after: string | null;
}

function renderValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

/**
 * Field-level diff of two audit snapshots (CRM-034). Keys present in both compare by rendered
 * text; keys only on one side are marked added/removed. Key order follows `before`, then new
 * keys from `after`. Both null (e.g. lifecycle-end rows) diffs to nothing.
 */
export function diffSnapshots(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): DiffField[] {
  if (before === null && after === null) return [];
  const fields: DiffField[] = [];
  const seen = new Set<string>();
  for (const field of Object.keys(before ?? {})) {
    seen.add(field);
    const beforeText = renderValue(before?.[field]);
    const afterText = renderValue(after?.[field]);
    if (beforeText !== afterText) fields.push({ field, before: beforeText, after: afterText });
  }
  for (const field of Object.keys(after ?? {})) {
    if (!seen.has(field)) fields.push({ field, before: null, after: renderValue(after?.[field]) });
  }
  return fields;
}
