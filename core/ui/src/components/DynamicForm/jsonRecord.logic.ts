import { compileJsonSchema } from "./schemaValidation.logic";
import { withKeptSecretsOptional } from "./storedSecrets.logic";
import { problemLine, schemaProblems } from "./structuredField.logic";
import type { JsonSchema, JsonSchemaProperty } from "./types";

export const NOT_JSON = "This is not valid JSON. Check the brackets, commas and quotes.";

/** Whether a field is edited as JSON text (`JsonField`): a record without an editor of its own. */
export function isJsonRecord(propSchema: JsonSchemaProperty): boolean {
  const entry = propSchema.additionalProperties;
  return (
    propSchema.type === "object" &&
    Boolean(entry) &&
    !propSchema["x-key-value"] &&
    !propSchema["x-secret-env"] &&
    propSchema["x-field-kind"] === undefined &&
    propSchema["x-resource"] === undefined &&
    !(typeof entry === "object" && entry["x-secret"] === true)
  );
}

/**
 * What is wrong with the value of a JSON record, or undefined. The field shows
 * it and the form counts it, so a form never saves a value the field marks as
 * wrong. A string is text that did not parse. The shape is known only once the
 * validator has loaded (`useAjvReady`).
 */
export function jsonRecordProblem({
  propSchema,
  label,
  value,
  storedSecretPaths = [],
}: {
  propSchema: JsonSchemaProperty;
  label: string;
  value: unknown;
  /** Stored secrets below this field, relative to it: they may be left out. */
  storedSecretPaths?: readonly string[];
}): string | undefined {
  if (typeof value === "string") return NOT_JSON;
  const validate = compileJsonSchema(
    withKeptSecretsOptional({ schema: propSchema as JsonSchema, stored: storedSecretPaths }),
  );
  if (!validate || validate(value)) return undefined;
  const lines = schemaProblems({ errors: validate.errors, propSchema, label }).map((problem) =>
    problemLine({ problem, propSchema, label }),
  );
  return lines.length === 0 ? undefined : [...new Set(lines)].join(" ");
}

/** The stored secret paths below `path`, relative to it. */
export function storedPathsBelow({
  path,
  stored,
}: {
  path: string;
  stored: Iterable<string>;
}): string[] {
  return [...stored]
    .filter((entry) => entry.startsWith(`${path}.`))
    .map((entry) => entry.slice(path.length + 1));
}
