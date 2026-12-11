import type { FieldEnumLabel } from "@checkstack/common";

import type { KeyValuePair } from "./KeyValueEditor";
import type { JsonSchemaProperty } from "./types";

/** The label of an enum value: its declared label, else the raw value. */
export function enumOptionLabel({
  value,
  labels,
}: {
  value: string;
  labels: Record<string, FieldEnumLabel> | undefined;
}): string {
  return labels?.[value]?.label ?? value;
}

/**
 * The text inside an empty input: the declared placeholder, else the first
 * example (`e.g. ...`), else the default (`Default: ...`).
 */
export function fieldPlaceholder({
  propSchema,
}: {
  propSchema: JsonSchemaProperty;
}): string {
  if (propSchema["x-placeholder"]) return propSchema["x-placeholder"];
  const example = propSchema.examples?.[0];
  if (typeof example === "string" || typeof example === "number") {
    return `e.g. ${String(example)}`;
  }
  if (propSchema.default !== undefined && propSchema.default !== "") {
    return `Default: ${String(propSchema.default)}`;
  }
  return "";
}

/** A string record as editable pairs (insertion order). */
export function recordToPairs(value: unknown): KeyValuePair[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>).map(([key, entry]) => ({
    key,
    value: typeof entry === "string" ? entry : String(entry ?? ""),
  }));
}

/** Pairs back to a record; blank keys are dropped, an empty record clears the field. */
export function pairsToRecord(pairs: readonly KeyValuePair[]): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const pair of pairs) {
    const key = pair.key.trim();
    if (key !== "") out[key] = pair.value;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

const SECRET_REFERENCE = /^\$\{\{\s*secrets\.([A-Za-z0-9_.-]+)\s*\}\}$/;

/** The stored secret a value references (`${{ secrets.NAME }}`), if it is one. */
export function secretReferenceName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return SECRET_REFERENCE.exec(value.trim())?.[1];
}

/** The reference value for a stored secret name. */
export function secretReference(name: string): string {
  return `\${{ secrets.${name} }}`;
}
