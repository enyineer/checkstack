import type { RunExplanation } from "@checkstack/automation-common";
import type { AssistantRequest } from "@checkstack/ai-frontend";

/** Plain-text rendering of an explanation, for the assistant's context. */
export function explanationToText({
  explanation,
}: {
  explanation: RunExplanation;
}): string {
  const lines = [explanation.headline];
  for (const item of explanation.items) {
    lines.push(`- [${item.tone}] ${item.title}`);
    if (item.detail) lines.push(`  ${item.detail}`);
    for (const clause of item.clauses ?? []) {
      const indent = "  ".repeat((clause.depth ?? 0) + 1);
      const values = [
        clause.actual === undefined ? undefined : `actual ${clause.actual}`,
        clause.expected === undefined ? undefined : `expected ${clause.expected}`,
      ].filter((v) => v !== undefined);
      lines.push(
        `${indent}${clause.passed === false ? "fails" : clause.passed ? "holds" : "?"}: ${clause.expression}${values.length === 0 ? "" : ` (${values.join(", ")})`}`,
      );
      if (clause.detail) lines.push(`${indent}  ${clause.detail}`);
    }
    if (item.suggestion) lines.push(`  try: ${item.suggestion}`);
  }
  return lines.join("\n");
}

/** Prompt that opens the assistant on one run, with the explanation as context. */
export function buildExplainRunRequest({
  automationId,
  runId,
  explanation,
}: {
  automationId: string;
  runId: string;
  explanation: RunExplanation;
}): AssistantRequest {
  return {
    prompt: `Explain automation run ${runId} (automation ${automationId}) in more detail and tell me how to fix it, using the run tools if you need more data.`,
    context: [
      { label: "What the run page already shows", content: explanationToText({ explanation }) },
    ],
  };
}
