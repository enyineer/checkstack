import { PROBLEM_REFERENCE_KIND } from "@checkstack/problems-common";
import {
  CallFactsSchema,
  SAMPLE_VARIABLES,
  extractVariables,
  type FlowGraph,
  describeSince,
} from "@checkstack/voice-common";
import type { CallFacts } from "@checkstack/common";

export { describeSince } from "@checkstack/voice-common";

/** The part of a notification the call variables are derived from. */
export interface CallNotificationInput {
  title: string;
  importance: "info" | "warning" | "critical";
  timestamp?: string;
  subjects?: Array<{ kind: string; name: string; id?: string }>;
  references?: Array<{ kind: string; id: string }>;
  fields?: Array<{ name: string; value: string }>;
}

function fieldValue({
  fields,
  names,
}: {
  fields: CallNotificationInput["fields"];
  names: string[];
}): string | undefined {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  return fields?.find((field) => wanted.has(field.name.toLowerCase()))?.value;
}

/**
 * The call variables of a notification. Everything is untrusted text; the
 * template renderer sanitizes each value before it is spoken.
 */
export function buildCallVariables({
  notification,
  instanceName,
  now = new Date(),
}: {
  notification: CallNotificationInput;
  instanceName: string;
  now?: Date;
}): Record<string, string> {
  const system =
    notification.subjects?.find((subject) =>
      subject.kind.endsWith(".system"),
    ) ?? notification.subjects?.[0];
  return {
    "system.name": system?.name ?? "",
    "problem.title": notification.title,
    "problem.severity": notification.importance,
    since: describeSince({ timestamp: notification.timestamp, now }),
    "escalation.level":
      fieldValue({
        fields: notification.fields,
        names: ["escalation level", "level"],
      }) ?? "1",
    "team.name":
      fieldValue({ fields: notification.fields, names: ["team"] }) ?? "",
    "instance.name": instanceName,
  };
}

/**
 * What the call is about, as far as the notification says it: the ids the
 * assistant may look things up with. Undefined when it says nothing.
 */
export function buildCallFacts({
  notification,
}: {
  notification: Pick<CallNotificationInput, "subjects" | "references">;
}): CallFacts | undefined {
  const system = notification.subjects?.find((subject) =>
    subject.kind.endsWith(".system"),
  )?.id;
  const problem = notification.references?.find(
    (reference) => reference.kind === PROBLEM_REFERENCE_KIND,
  )?.id;
  const parsed = CallFactsSchema.safeParse({ system, problem });
  return parsed.success && (parsed.data.system || parsed.data.problem)
    ? parsed.data
    : undefined;
}

/**
 * The variables of a test call: sample values for those the flow's own texts
 * use, with the instance name real. The others are left out: the assistant
 * would otherwise talk about a sample system the call never mentioned.
 */
export function buildTestVariables({
  instanceName,
  graph,
}: {
  instanceName: string;
  graph: FlowGraph;
}): Record<string, string> {
  const used = new Set(extractVariables({ template: JSON.stringify(graph) }));
  return {
    ...Object.fromEntries(
      Object.entries(SAMPLE_VARIABLES).filter(([name]) => used.has(name)),
    ),
    "instance.name": instanceName,
  };
}

const E164 = /^\+[1-9]\d{6,14}$/;
const SIP_URI = /^sips?:[^\s@;]+@[^\s;]+$/i;

/** True for a number in E.164 form or a `sip:`/`sips:` URI: what a call may dial. */
export function isDialable({ address }: { address: string }): boolean {
  return E164.test(address) || SIP_URI.test(address);
}

/** Normalize what a person typed ("+49 151 234-567") to E.164, or leave a SIP URI. */
export function normalizeAddress({ address }: { address: string }): string {
  const trimmed = address.trim();
  if (/^sips?:/i.test(trimmed)) return trimmed;
  return trimmed.replaceAll(/[\s().-]/g, "");
}
