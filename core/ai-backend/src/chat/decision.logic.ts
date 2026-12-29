/**
 * Pure helpers for the post-confirm-card "decision acknowledgment" turn.
 *
 * When the operator applies or declines a confirm card, the actual apply runs
 * through the unchanged `applyTool` propose/apply path. This turn is purely the
 * MODEL's reaction: it is told the operator's decision and streams a short
 * acknowledgment so the conversation does not dead-end on "waiting for your
 * confirmation". The note is built SERVER-SIDE from the stored proposal (tool
 * name + the summary captured at propose time) and the call's own result - no
 * client-supplied text ever reaches the model - and is EPHEMERAL: it is appended to the model-call history
 * for this turn only, never persisted. The assistant's reply carries the
 * outcome forward into the persisted transcript.
 */
import { wrapUntrustedData } from "../untrusted-data";

/** A human decision on a proposed mutate/destructive tool's confirm card. */
export type DecisionKind = "apply" | "decline";

/**
 * Build the ephemeral note that informs the model of the operator's decision.
 * `summary` is the proposal's stored one-line summary (e.g. "Create health
 * check ..."); when absent we fall back to the tool name so the note is still
 * meaningful.
 *
 * `result` is what the applied call returned, already shaped for a model. A
 * test or a probe is only worth approving when the model sees the outcome, so
 * it is handed over as untrusted data. "Applied" says that the call ran, not
 * that what it tested works.
 */
export function buildDecisionNote({
  decision,
  toolName,
  summary,
  result,
}: {
  decision: DecisionKind;
  toolName: string;
  summary?: string;
  result?: unknown;
}): string {
  const what =
    summary && summary.trim().length > 0
      ? summary.trim()
      : `the proposed "${toolName}" action`;

  if (decision === "apply") {
    const note = [
      "[system note] The operator approved your previous proposal and it has",
      "been carried out:",
      `${what}.`,
      "Tell the operator in one or two short sentences what is now in effect,",
      "or what the call found when it only tested or looked something up, then",
      "continue with what they asked for or suggest a sensible next step. Do not",
      "propose the same call again.",
    ].join(" ");
    return result === undefined || result === null
      ? note
      : `${note}\n\nThe call returned:\n${wrapUntrustedData({ source: toolName, data: result })}`;
  }

  return [
    "[system note] The operator declined your previous proposal",
    `(${what}). Nothing was changed.`,
    "Acknowledge briefly and ask what they would like to adjust.",
    "Do not re-propose it unless the operator asks.",
  ].join(" ");
}
