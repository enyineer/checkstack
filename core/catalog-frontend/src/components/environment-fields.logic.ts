/**
 * DOM-free helpers for the environment custom-fields editor.
 *
 * The editor renders free-form key/value rows. These helpers convert
 * between the stored `metadata` record and the editable row list, and
 * collapse the rows back into a record on save. Kept pure so they can be
 * unit-tested without a DOM (CI runs `bun test` from the repo root without
 * happy-dom).
 */

/**
 * One editable custom-field row: the shape of the shared key-value editor
 * (`KeyValueEditor` from `@checkstack/ui`, the renderer of `field.keyValue`).
 */
export interface CustomFieldRow {
  key: string;
  value: string;
}

/**
 * Expand a stored `metadata` record into editable rows. Non-string values
 * are stringified so the free-form editor can round-trip them as text
 * (v1 custom fields are free-form, string-ish values).
 */
export function metadataToRows(
  metadata: Record<string, unknown> | null | undefined,
): CustomFieldRow[] {
  if (!metadata) return [];
  return Object.entries(metadata).map(([key, value]) => ({
    key,
    value: stringifyValue(value),
  }));
}

function stringifyValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

/**
 * Collapse editable rows back into a metadata record. Rows with a blank
 * (after-trim) key are dropped. On duplicate keys, the LAST row wins
 * (consistent with how a JS object literal resolves duplicate keys).
 *
 * A row whose text still reads like the `stored` value of its key keeps that
 * value and its type: a number stays a number, an object an object. An edited
 * row is text. Keys are trimmed.
 */
export function rowsToMetadata(
  rows: ReadonlyArray<CustomFieldRow>,
  stored?: Record<string, unknown> | null,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (key === "") continue;
    const unchanged =
      stored !== null &&
      stored !== undefined &&
      Object.hasOwn(stored, key) &&
      stringifyValue(stored[key]) === row.value;
    out[key] = unchanged ? stored[key] : row.value;
  }
  return out;
}

/** True when any row has a non-blank key that duplicates another row's key. */
export function hasDuplicateKeys(
  rows: ReadonlyArray<CustomFieldRow>,
): boolean {
  const seen = new Set<string>();
  for (const row of rows) {
    const key = row.key.trim();
    if (key === "") continue;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}
