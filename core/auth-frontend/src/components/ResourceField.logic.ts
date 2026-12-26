import { foreignResourceType, type FieldResourceHint } from "@checkstack/common";

/** The `x-resource` hint of a field's JSON Schema node, if well-formed. */
export function resourceHintOf(
  schema: Readonly<Record<string, unknown>>,
): FieldResourceHint | undefined {
  const hint = schema["x-resource"];
  if (typeof hint !== "object" || hint === null) return undefined;
  const candidate = hint as Record<string, unknown>;
  if (typeof candidate.type !== "string" || candidate.type === "") return undefined;
  const action = candidate.action === "manage" ? "manage" : "read";
  return {
    type: foreignResourceType({ qualified: candidate.type }),
    action,
    ...(candidate.multiple === true ? { multiple: true } : {}),
    ...(typeof candidate.within === "string" && candidate.within !== ""
      ? { within: candidate.within }
      : {}),
  };
}

/**
 * The parent ids a `within` field searches under, read from the sibling
 * field: `undefined` when the field does not search within a parent, `[]`
 * (offer nothing) while the parent is not picked yet.
 */
export function withinParentIdsOf({
  hint,
  formValues,
}: {
  hint: FieldResourceHint;
  formValues: Readonly<Record<string, unknown>>;
}): string[] | undefined {
  if (hint.within === undefined) return undefined;
  const parent = formValues[hint.within];
  if (typeof parent === "string") return parent === "" ? [] : [parent];
  if (Array.isArray(parent)) {
    return parent.filter((id): id is string => typeof id === "string" && id !== "");
  }
  return [];
}

/**
 * The lowercase noun a resource picker says ("Search systems"), from the type's
 * display name (`resourceType` namespace). A type id is never parsed for a noun:
 * until the name resolves (or when none is declared) the noun is "resource".
 */
export function resourceNoun({ label }: { label: string | undefined }): string {
  return label ? label.toLowerCase() : "resource";
}

/** Whether a templatable single pick shows the picker or the template input. */
export function resourceFieldMode({
  templatable,
  value,
  chosenTemplate,
}: {
  templatable: boolean;
  value: string;
  chosenTemplate: boolean | undefined;
}): "pick" | "template" {
  if (!templatable) return "pick";
  if (chosenTemplate !== undefined) return chosenTemplate ? "template" : "pick";
  return value.includes("{{") ? "template" : "pick";
}
