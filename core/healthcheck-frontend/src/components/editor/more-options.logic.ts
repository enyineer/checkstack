import { describeFormPart, type JsonSchema } from "@checkstack/ui";

/** One form whose non-essential fields go under the editor's "More options". */
export interface MoreOptionsForm {
  schema: JsonSchema | undefined;
  values: Record<string, unknown>;
  keepExistingSecretFields?: string[];
}

export interface MoreOptionsState {
  /** Whether any form has a field to show there (else the disclosure is hidden). */
  visible: boolean;
  /** Labels of values changed from their defaults, named while collapsed. */
  changed: string[];
}

/**
 * What the editor's ONE "More options" holds: the strategy's and every check
 * item's non-essential fields (everything but required fields without a
 * default). It opens by itself for a non-default value. A client-side
 * error is always an empty required field without a default, so it is
 * never in here: what blocks Save stays in view.
 */
export function moreOptionsState({ forms }: { forms: ReadonlyArray<MoreOptionsForm> }): MoreOptionsState {
  let fieldCount = 0;
  const changed: string[] = [];
  for (const { schema, values, keepExistingSecretFields } of forms) {
    if (!schema?.properties) continue;
    const part = describeFormPart({
      schema,
      values,
      part: "rest",
      ...(keepExistingSecretFields ? { keepExistingSecretFields } : {}),
    });
    fieldCount += part.fieldCount;
    for (const label of part.changed) if (!changed.includes(label)) changed.push(label);
  }
  return { visible: fieldCount > 0, changed };
}
