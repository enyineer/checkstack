import type { DurationStorageUnit, FieldEnumLabel } from "@checkstack/common";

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

/** Key suffixes that name the unit a time span is stored in. */
const TIME_KEY_UNITS: ReadonlyArray<readonly [RegExp, DurationStorageUnit]> = [
  [/(?:Ms|Millis)$/, "ms"],
  [/(?:Seconds|Secs)$/, "s"],
  [/(?:Minutes|Mins)$/, "min"],
  [/Hours$/, "h"],
  [/Days$/, "d"],
];

/** A duration the generic renderer infers for a time-keyed number. */
export interface InferredDuration {
  storedAs: DurationStorageUnit;
  min?: string;
  max?: string;
}

/**
 * A plain number whose key names its time unit (`timeoutMs`,
 * `retentionDays`, `windowMinutes`) is a time span stored in that unit, so
 * the form edits it with the duration input instead of a raw number, keeping
 * the stored value as is. Schemas should say so with `field.duration`; this
 * covers the ones that do not yet. `x-duration: false` opts a field out, and
 * a declared `x-unit` wins (the author named what the number is).
 */
export function inferredDuration({
  key,
  propSchema,
}: {
  key: string | undefined;
  propSchema: JsonSchemaProperty;
}): InferredDuration | undefined {
  if (key === undefined) return undefined;
  if (propSchema.type !== "number" && propSchema.type !== "integer") return undefined;
  if (propSchema["x-duration"] !== undefined || propSchema["x-unit"] !== undefined) {
    return undefined;
  }
  const storedAs = TIME_KEY_UNITS.find(([pattern]) => pattern.test(key))?.[1];
  if (!storedAs) return undefined;
  const { minimum, maximum } = propSchema;
  return {
    storedAs,
    ...(minimum !== undefined && minimum > 0 ? { min: `${minimum}${storedAs}` } : {}),
    ...(maximum !== undefined && maximum >= 0 ? { max: `${maximum}${storedAs}` } : {}),
  };
}

function formatBound(n: number): string {
  return n.toLocaleString("en-US");
}

/**
 * The allowed range of a number field in words ("Between 1 and 365."),
 * shown under the input. The bounds are enforced by the schema and reported
 * as an inline error, so the input carries no native `min` / `max` that a
 * browser would enforce with its own, second error message.
 */
export function numberRangeHint({
  propSchema,
}: {
  propSchema: JsonSchemaProperty;
}): string | undefined {
  // zod adds the implicit safe-integer bounds to every `z.number().int()`;
  // they are not a limit the operator chose, so never print them.
  const explicit = (n: number | undefined): number | undefined =>
    n === undefined || Math.abs(n) >= Number.MAX_SAFE_INTEGER ? undefined : n;
  const minimum = explicit(propSchema.minimum);
  const maximum = explicit(propSchema.maximum);
  if (minimum !== undefined && maximum !== undefined) {
    return `Between ${formatBound(minimum)} and ${formatBound(maximum)}.`;
  }
  if (minimum !== undefined) return `At least ${formatBound(minimum)}.`;
  if (maximum !== undefined) return `At most ${formatBound(maximum)}.`;
  return undefined;
}

export type SuggestionKind = "time-zone" | "language-tag";

const TIME_ZONE_KEY = /^(time_?zone|tz)$/i;
const LANGUAGE_KEY = /^(locale|language|lang)$/i;

/**
 * Which list of known values a free-text string field should offer: explicit
 * `x-suggest`, else inferred from the key (`timeZone`, `locale`). Pure.
 */
export function suggestionKind({
  fieldKey,
  propSchema,
}: {
  fieldKey?: string;
  propSchema: { "x-suggest"?: SuggestionKind };
}): SuggestionKind | undefined {
  const explicit = propSchema["x-suggest"];
  if (explicit) return explicit;
  if (fieldKey === undefined) return undefined;
  if (TIME_ZONE_KEY.test(fieldKey)) return "time-zone";
  if (LANGUAGE_KEY.test(fieldKey)) return "language-tag";
  return undefined;
}

const COMMON_LANGUAGE_TAGS = [
  "en-US", "en-GB", "de-DE", "de-AT", "de-CH", "fr-FR", "fr-CA", "es-ES", "es-MX",
  "it-IT", "pt-PT", "pt-BR", "nl-NL", "sv-SE", "nb-NO", "da-DK", "fi-FI", "pl-PL",
  "cs-CZ", "tr-TR", "ru-RU", "uk-UA", "ja-JP", "ko-KR", "zh-CN", "zh-TW", "ar-SA",
  "he-IL", "hi-IN",
];

/** The values offered for a kind: the runtime's IANA zones, or common BCP 47 tags. */
export function suggestionValues({ kind }: { kind: SuggestionKind }): string[] {
  if (kind === "language-tag") return COMMON_LANGUAGE_TAGS;
  const supported = (
    Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
  ).supportedValuesOf;
  const zones = supported ? supported("timeZone") : [];
  return zones.includes("UTC") ? zones : ["UTC", ...zones];
}
