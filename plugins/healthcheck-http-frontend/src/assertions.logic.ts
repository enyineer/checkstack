/**
 * A step's assertions in the shared rule editor. A stored step assertion is a
 * flat rule (`{ field, jsonPath?, operator, value?, ... }`), so it is handed to
 * the editor as is, with an id per rule so rows keep their identity; the editor
 * runs in "flat" mode (no groups). See `assertions.logic.test.ts`.
 */
import type { AssertableFieldDto } from "@checkstack/common";
import type { HostAssertionItem } from "@checkstack/healthcheck-common";
import {
  stepAssertionSchema,
  type StepAssertion,
} from "@checkstack/healthcheck-http-common";

/** What a step assertion can read, in the vocabulary of the rule editor. */
export const STEP_ASSERTABLE: readonly AssertableFieldDto[] = [
  { field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" },
  { field: "responseTimeMs", label: "Response time", symptom: "had an unexpected value", kind: "duration", unit: "ms" },
  { field: "ok", label: "Answered 2xx or 3xx", symptom: "had an unexpected value", kind: "boolean" },
  { field: "bodyLength", label: "Body size", symptom: "had an unexpected value", kind: "bytes", unit: "bytes" },
  {
    field: "body",
    label: "Body", symptom: "had an unexpected value",
    kind: "json",
    description: "The body text, or a value in a JSON body with a JSONPath such as $.name.",
  },
  {
    field: "headers",
    label: "Response headers", symptom: "had an unexpected value",
    kind: "json",
    description: 'A header with a JSONPath such as $["content-type"].',
  },
];

/** The rules the editor shows for a step's stored assertions (every rule gets an id). */
export function assertionsToRules({
  assertions,
}: {
  assertions: readonly StepAssertion[];
}): HostAssertionItem[] {
  const used = new Set(assertions.flatMap((assertion) => (assertion.id ? [assertion.id] : [])));
  let next = 1;
  return assertions.map((assertion) => {
    if (assertion.id) return assertion;
    while (used.has(`rule-${next}`)) next += 1;
    const id = `rule-${next}`;
    used.add(id);
    return { ...assertion, id };
  });
}

/**
 * The stored assertions for what the editor returned. A group (the editor is
 * flat, so only a stored value from elsewhere could hold one) and a rule that
 * is not a valid step assertion are dropped.
 */
export function rulesToAssertions({
  rules,
}: {
  rules: readonly HostAssertionItem[];
}): StepAssertion[] {
  return rules.flatMap((rule) => {
    if ("kind" in rule && rule.kind === "group") return [];
    const parsed = stepAssertionSchema.safeParse(rule);
    return parsed.success ? [parsed.data] : [];
  });
}
