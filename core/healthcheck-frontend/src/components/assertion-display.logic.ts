/**
 * Pure display logic for assertion identities (chart tiles, historical
 * series). Operator wording comes from the ONE table in `@checkstack/common`
 * (`OPERATOR_LABELS`), the same one the rule editor and the ResultViewer use,
 * so authoring and analysis always agree (see `assertion-display.logic.test.ts`).
 */

import { OPERATOR_LABELS, RuleOperatorSchema } from "@checkstack/common";
import {
  parseAssertionKey,
  type AssertionKeyParts,
} from "@checkstack/healthcheck-common";

/** Sentence-case operator for inline labels ("statusCode is 200"). */
export function operatorSentence({ operator }: { operator: string }): string {
  const parsed = RuleOperatorSchema.safeParse(operator);
  return parsed.success ? OPERATOR_LABELS[parsed.data] : operator;
}

/**
 * One-line human identity of an assertion, e.g. `statusCode is 200` or
 * `body.$ $.status is ok`. Used as tile labels and row headings.
 */
export function formatAssertionLabel({
  parts,
}: {
  parts: Pick<AssertionKeyParts, "field" | "jsonPath" | "operator" | "value">;
}): string {
  const segments = [
    parts.field,
    ...(parts.jsonPath === undefined ? [] : [parts.jsonPath]),
    operatorSentence({ operator: parts.operator }),
    ...(parts.value === undefined ? [] : [parts.value]),
  ];
  return segments.join(" ");
}

/** Label an assertion series by its canonical key (historical series too). */
export function labelForAssertionKey({ key }: { key: string }): string {
  const parts = parseAssertionKey({ key });
  return parts === undefined ? key : formatAssertionLabel({ parts });
}
