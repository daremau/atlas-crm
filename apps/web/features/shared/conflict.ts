/**
 * Three-way merge for the conflict review (D-060). It works on form values (strings), so money
 * stays a string and no number arithmetic happens.
 *
 * - `base`: what the user opened (the version they started editing).
 * - `latest`: what is saved now (the version that won).
 * - `mine`: what the user has in the form.
 */
export interface MergeResult<F extends string> {
  /** The merged form values: someone else's change where only they changed it, otherwise mine. */
  values: Record<F, string>;
  /** Changed by someone else only; the merge takes their value. */
  theirs: F[];
  /** Changed by both to different values; the merge keeps mine, flagged for review. */
  both: F[];
  /** Changed by me only; the merge keeps mine. */
  mine: F[];
}

export function mergeOnConflict<F extends string>(
  fields: readonly F[],
  base: Readonly<Record<F, string>>,
  latest: Readonly<Record<F, string>>,
  mine: Readonly<Record<F, string>>,
): MergeResult<F> {
  const result: MergeResult<F> = {
    values: { ...latest },
    theirs: [],
    both: [],
    mine: [],
  };
  for (const field of fields) {
    const changedByMe = mine[field] !== base[field];
    const changedByThem = latest[field] !== base[field];
    if (changedByMe && changedByThem) {
      // Both moved to the same value: nothing to decide.
      if (mine[field] === latest[field]) continue;
      result.both.push(field);
      result.values[field] = mine[field];
    } else if (changedByMe) {
      result.mine.push(field);
      result.values[field] = mine[field];
    } else if (changedByThem) {
      result.theirs.push(field);
      result.values[field] = latest[field];
    } else {
      result.values[field] = latest[field];
    }
  }
  return result;
}

export type ConflictKind = "theirs" | "both" | "mine";

export interface ConflictItem<F extends string> {
  field: F;
  kind: ConflictKind;
  label: string;
  /** A full sentence for the field, e.g. `Changed by someone else: now "Acme"`. Never a raw id. */
  text: string;
}

/**
 * The review list: one entry per field that differs, in field order. `format` turns a field's
 * value into display text (money, owner and company names, "Not set"); it receives the whole
 * record the value came from so a value can use its own currency.
 */
export function conflictItems<F extends string>(
  fields: readonly F[],
  merge: MergeResult<F>,
  latest: Readonly<Record<F, string>>,
  mine: Readonly<Record<F, string>>,
  labels: Readonly<Record<F, string>>,
  format: (field: F, values: Readonly<Record<F, string>>) => string,
): ConflictItem<F>[] {
  const items: ConflictItem<F>[] = [];
  for (const field of fields) {
    const label = labels[field];
    if (merge.theirs.includes(field)) {
      items.push({
        field,
        kind: "theirs",
        label,
        text: `Changed by someone else: now ${format(field, latest)}`,
      });
    } else if (merge.both.includes(field)) {
      items.push({
        field,
        kind: "both",
        label,
        text: `Also changed by someone else: theirs ${format(field, latest)}, yours ${format(field, mine)}`,
      });
    } else if (merge.mine.includes(field)) {
      items.push({
        field,
        kind: "mine",
        label,
        text: `Your change: ${format(field, mine)}`,
      });
    }
  }
  return items;
}
