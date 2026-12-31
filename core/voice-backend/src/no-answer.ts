import { countLabel } from "@checkstack/common";
import type { CallConversationDiagnostics } from "@checkstack/voice-backend-api";
import {
  ASSISTANT_NONE_REASONS,
  clipText,
  type AssistantDetails,
  type AssistantNoneReason,
  type AssistantProblem,
  type UnansweredReason,
} from "@checkstack/voice-common";

/**
 * The plain words for a reason, used when a turn carries no details (an
 * assistant plugin that reports none, an older call record).
 */
export const ASSISTANT_NONE_WORDS: Record<
  AssistantNoneReason | "nothing-usable",
  string
> = {
  "nothing-usable": "it gave no answer the call can use",
  "not-understood": "it did not understand what was said",
  empty: "it gave an empty answer",
  unusable: "its reply could not be said on a call",
  "claimed-change":
    "it claimed to have changed something, which it cannot do, so this was not said",
  refused: "it refused to answer",
  "action-not-offered": "it chose an answer this step does not offer",
  "cut-off": "its reply was cut off at the length limit",
};

/** The reason an engine gave, as the platform stores it: one it does not know says nothing more. */
export function noneReason({
  reason,
}: {
  reason?: string;
}): AssistantNoneReason | "nothing-usable" {
  return (
    ASSISTANT_NONE_REASONS.find((known) => known === reason) ?? "nothing-usable"
  );
}

const tokens = (count: number | undefined) => count ?? "unknown";

function problemWords(problem: AssistantProblem): string {
  const { kind, message, status } = problem;
  switch (kind) {
    case "request": {
      return `the AI request failed with HTTP ${status ?? "?"}: ${message}`;
    }
    case "connection": {
      return `the AI server could not be reached: ${message}`;
    }
    case "timeout": {
      return `the AI request timed out: ${message}`;
    }
    case "time-limit": {
      return `${message.charAt(0).toLowerCase()}${message.slice(1)}`;
    }
    default: {
      return message;
    }
  }
}

/**
 * What really happened, in one line: the failure, else the reply that was
 * dropped and why, else how the last request ended.
 */
export function unansweredSummary({
  reason,
  details,
  seconds,
}: {
  reason: UnansweredReason;
  details: AssistantDetails | undefined;
  /** The step's time limit. */
  seconds: number;
}): string {
  if (details?.problem) return problemWords(details.problem);
  if (reason === "budget")
    return `it took longer than the ${countLabel({ count: seconds, singular: "second" })} it has`;
  if (reason === "connection") return "the AI connection could not be used";
  const drop = details?.dropped.at(-1);
  if (reason === "not-understood")
    return "it did not understand what was said";
  if (drop && reason !== "cut-off") {
    const match = drop.match
      ? ` ("${clipText({ text: drop.match, max: 120 })}")`
      : "";
    return `its reply was not said: ${drop.rule}${match}`;
  }
  const failed = details?.requests.findLast((request) => request.error)?.error;
  if (failed)
    return problemWords({
      kind: failed.status === undefined ? "connection" : "request",
      ...failed,
    });
  const last = details?.requests.at(-1);
  if (reason === "cut-off" && last)
    return `its reply was cut off at the length limit (${tokens(last.outputTokens)} output tokens)`;
  return ASSISTANT_NONE_WORDS[reason];
}

/**
 * The log line of a run that gave nothing: codes, counts and the provider's own
 * error (already redacted). Never what was said or what the model wrote.
 */
export function noAnswerLog({
  reason,
  diagnostics,
  details,
}: {
  reason: string;
  diagnostics?: CallConversationDiagnostics | undefined;
  details?: AssistantDetails | undefined;
}): string {
  const parts = [`code ${reason}`];
  if (diagnostics) {
    const { finishReason, steps, tools } = diagnostics;
    parts.push(
      `finish reason ${finishReason ?? "unknown"}`,
      countLabel({ count: steps, singular: "model step" }),
      `tools: ${tools.length > 0 ? tools.join(", ") : "none"}`,
    );
  }
  const failed = details?.requests.findLast((request) => request.error)?.error;
  const problem =
    details?.problem ??
    (failed && { kind: "request" as const, ...failed });
  if (problem) {
    parts.push(
      `${problem.kind}${problem.status === undefined ? "" : ` ${problem.status}`}: ${problem.message}`,
    );
  }
  return parts.join("; ");
}
