import {
  clipText,
  MAX_DETAIL_DROPS,
  MAX_DETAIL_ERROR_CHARS,
  MAX_DETAIL_REQUESTS,
  MAX_DETAIL_TEXT_CHARS,
  MAX_DETAIL_TOOLS,
  type AssistantDetails,
} from "@checkstack/voice-common";

/**
 * What an assistant engine needs to report a turn: it depends on this package
 * only. The shapes are those of `AssistantDetails` in `voice-common`.
 */
export type CallTurnDetails = AssistantDetails;
export type CallTurnRequest = AssistantDetails["requests"][number];
export type CallTurnTool = AssistantDetails["tools"][number];
export type CallTurnDrop = AssistantDetails["dropped"][number];
export type CallTurnProblem = NonNullable<AssistantDetails["problem"]>;

/** How much of a turn's details is kept. */
export const CALL_DETAIL_LIMITS = {
  textChars: MAX_DETAIL_TEXT_CHARS,
  errorChars: MAX_DETAIL_ERROR_CHARS,
  requests: MAX_DETAIL_REQUESTS,
  tools: MAX_DETAIL_TOOLS,
  drops: MAX_DETAIL_DROPS,
} as const;

/** Cut a detail string to its limit. */
export function clipDetailText({
  text,
  max,
}: {
  text: string;
  max: number;
}): string {
  return clipText({ text, max });
}
