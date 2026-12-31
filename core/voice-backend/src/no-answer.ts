import { countLabel } from "@checkstack/common";
import type { CallConversationDiagnostics } from "@checkstack/voice-backend-api";
import {
  ASSISTANT_NONE_REASONS,
  type AssistantNoneReason,
} from "@checkstack/voice-common";

/**
 * Why an assistant gave nothing a call can use, in words for people: the
 * call's timeline and the builder's preview say the same.
 */
export const ASSISTANT_NONE_WORDS: Record<
  AssistantNoneReason | "nothing-usable",
  string
> = {
  "nothing-usable": "it gave no answer the call can use",
  "not-understood": "it did not understand what was said",
  empty: "it gave an empty answer",
  unusable: "its reply was not in a form the call can use",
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

/** The log line of a run that gave nothing: codes and counts, never what the model wrote. */
export function noAnswerLog({
  reason,
  diagnostics,
}: {
  reason: string;
  diagnostics: CallConversationDiagnostics | undefined;
}): string {
  if (!diagnostics) return `code ${reason}`;
  const { finishReason, steps, tools } = diagnostics;
  return [
    `code ${reason}`,
    `finish reason ${finishReason ?? "unknown"}`,
    countLabel({ count: steps, singular: "model step" }),
    `tools: ${tools.length > 0 ? tools.join(", ") : "none"}`,
  ].join("; ");
}
