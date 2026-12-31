import { countLabel } from "@checkstack/common";
import type { AssistantDetails } from "@checkstack/voice-common";

/** A labeled line of a turn's details; `text` blocks are model or error text. */
export interface DetailRow {
  label: string;
  value: string;
}

const PROBLEM_LABELS: Record<
  NonNullable<AssistantDetails["problem"]>["kind"],
  string
> = {
  request: "AI request failed",
  connection: "AI connection failed",
  timeout: "AI request timed out",
  "spend-cap": "Spend cap reached",
  "tool-budget": "Tool budget used up",
  setup: "Assistant could not start",
  "time-limit": "Time limit reached",
};

export function seconds({ ms }: { ms: number }): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

function status({ value }: { value: number | undefined }): string {
  return value === undefined ? "" : `HTTP ${value}: `;
}

function requestRows({
  request,
  number,
}: {
  request: AssistantDetails["requests"][number];
  number: number;
}): DetailRow[] {
  const facts = [
    request.running
      ? `still running after ${seconds(request)}`
      : seconds(request),
    request.finishReason && `finished: ${request.finishReason}`,
    request.inputTokens !== undefined && `${request.inputTokens} tokens in`,
    request.outputTokens !== undefined && `${request.outputTokens} tokens out`,
    request.reasoningTokens !== undefined &&
      `${request.reasoningTokens} of them hidden reasoning`,
  ].filter(Boolean);
  const label = `Request ${number}`;
  return [
    { label, value: facts.join(", ") },
    ...(request.error
      ? [
          {
            label: `${label} error`,
            value: `${status({ value: request.error.status })}${request.error.message}`,
          },
        ]
      : []),
    ...(request.text
      ? [{ label: `${label}: the model wrote`, value: request.text }]
      : []),
    ...(request.answer
      ? [{ label: `${label}: the model answered with`, value: request.answer }]
      : []),
  ];
}

/** Everything known about a turn, in the order an engineer reads it. */
export function detailRows({
  details,
}: {
  details: AssistantDetails;
}): DetailRow[] {
  const { connection, problem, requests, tools, dropped } = details;
  return [
    ...(problem
      ? [
          {
            label: PROBLEM_LABELS[problem.kind],
            value: `${status({ value: problem.status })}${problem.message}`,
          },
        ]
      : []),
    ...dropped.map((drop) => ({
      label: "Not spoken",
      value: drop.match ? `${drop.rule} ("${drop.match}")` : drop.rule,
    })),
    ...(connection
      ? [{ label: "Model", value: `${connection.model} (${connection.name})` }]
      : []),
    {
      label: "Time",
      value: `${seconds({ ms: details.totalMs })}, ${countLabel({ count: requests.length, singular: "model request" })}, ${countLabel({ count: tools.length, singular: "lookup" })}`,
    },
    ...tools.map((tool) => ({
      label: `Lookup ${tool.name}${tool.beforeAnswer ? " (read before the answer)" : ""}`,
      value: `${tool.ok === undefined ? "still running" : tool.ok ? "ok" : "failed"}, ${seconds(tool)}${tool.error ? `: ${tool.error}` : ""}`,
    })),
    ...requests.flatMap((request, index) =>
      requestRows({ request, number: index + 1 }),
    ),
    ...(details.truncated
      ? [{ label: "Note", value: "Some parts were shortened or left out." }]
      : []),
  ];
}

/** The same as plain text, for the copy button. */
export function detailsText({
  details,
}: {
  details: AssistantDetails;
}): string {
  return detailRows({ details })
    .map(({ label, value }) => `${label}: ${value}`)
    .join("\n");
}
