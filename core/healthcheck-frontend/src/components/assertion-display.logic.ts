/**
 * Pure display logic for assertion identities (chart tiles, historical
 * series). Operator wording comes from the ONE table in `@checkstack/common`
 * (`OPERATOR_LABELS`), the same one the rule editor and the ResultViewer use,
 * so authoring and analysis always agree (see `assertion-display.logic.test.ts`).
 */

import { RuleOperatorSchema, ruleSentence, type AssertableFieldDto } from "@checkstack/common";
import {
  parseAssertionKey,
  resultFieldName,
  type AssertionKeyParts,
} from "@checkstack/healthcheck-common";

/** One-line human identity of an assertion: "Status code is 200". */
export function formatAssertionLabel({
  parts,
  fields = [],
}: {
  parts: Pick<AssertionKeyParts, "field" | "jsonPath" | "operator" | "value">;
  /** The collector's assertable fields, for their labels and units. */
  fields?: ReadonlyArray<Pick<AssertableFieldDto, "field" | "label" | "unit">>;
}): string {
  const field = parts.field.replace(/\.\$$/, "");
  const declared = fields.find((candidate) => candidate.field === field);
  const label = declared?.label ?? resultFieldName(field);
  const operator = RuleOperatorSchema.safeParse(parts.operator);
  if (!operator.success) return `${label} ${parts.operator}${parts.value === undefined ? "" : ` ${parts.value}`}`;
  return ruleSentence({
    label,
    ...(parts.jsonPath === undefined ? {} : { jsonPath: parts.jsonPath }),
    operator: operator.data,
    ...(parts.value === undefined ? {} : { value: parts.value }),
    ...(declared?.unit ? { unit: declared.unit } : {}),
  });
}

/** Label an assertion series by its canonical key (historical series too). */
export function labelForAssertionKey({
  key,
  fields,
}: {
  key: string;
  fields?: ReadonlyArray<Pick<AssertableFieldDto, "field" | "label" | "unit">>;
}): string {
  const parts = parseAssertionKey({ key });
  return parts === undefined ? key : formatAssertionLabel({ parts, ...(fields ? { fields } : {}) });
}
