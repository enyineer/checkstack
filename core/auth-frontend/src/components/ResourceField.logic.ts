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

/** A readable noun for a qualified type: `catalog.system` -> "system". */
export function resourceNoun(resourceType: string): string {
  const noun = resourceType.split(".").at(-1) ?? resourceType;
  return noun.replaceAll(/[-_]/g, " ").replaceAll(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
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
