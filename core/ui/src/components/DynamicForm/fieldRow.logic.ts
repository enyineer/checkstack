import type { FieldHelpContent } from "../FieldHelp";
import type { JsonSchema, JsonSchemaProperty } from "./types";
import { isFieldRequired } from "./utils";

/** What a generated field hands to its `FormRow`: the label line, the help and the error. */
export interface FieldRow {
  label: string;
  required?: boolean;
  optional?: boolean;
  hint?: string;
  more?: FieldHelpContent;
  error?: string;
  /** DOM id of the error; set only while there is one. */
  errorId?: string;
}

/**
 * Whether a field says "Optional": it may stay empty (not required, no
 * default to fall back on) and stands next to fields that may not. A form
 * without required fields would only repeat the word on every line, and a
 * switch or a "More options" field is optional by its nature. A field that only
 * some choices show is usually needed there (the API key of "Sign in with: API
 * key"), which its schema cannot say, so it makes no claim.
 */
export function isMarkedOptional({
  key,
  schema,
}: {
  key: string;
  /** The object the field belongs to. */
  schema: Pick<JsonSchema, "properties" | "required">;
}): boolean {
  const properties = schema.properties ?? {};
  const own: JsonSchemaProperty | undefined = properties[key];
  if (!own || own.type === "boolean" || own.default !== undefined || own.const !== undefined) return false;
  if (own["x-advanced"] || own["x-hidden-when"] || schema.required?.includes(key)) return false;
  return Object.entries(properties).some(
    ([name, propSchema]) =>
      name !== key &&
      propSchema.const === undefined &&
      !propSchema["x-hidden"] &&
      isFieldRequired({ key: name, required: schema.required, propSchema }),
  );
}

/**
 * The one help text under a label: the description, then the allowed range,
 * unless the description names both bounds already.
 */
export function fieldHint({
  description,
  range,
}: {
  description: string | undefined;
  range?: string;
}): string | undefined {
  if (!range) return description;
  if (!description) return range;
  const numbers = range.match(/[\d,]+/g) ?? [];
  const plain = description.replaceAll(",", "");
  if (numbers.every((bound) => plain.includes(bound.replaceAll(",", "")))) return description;
  return `${/[.!?]$/.test(description) ? description : `${description}.`} ${range}`;
}
