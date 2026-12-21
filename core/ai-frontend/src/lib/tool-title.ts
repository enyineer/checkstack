/**
 * The label of a tool call in the chat status line.
 *
 * Tool titles are owned by the plugin that defines the tool and arrive through
 * the `getToolTitles` read. The platform never guesses a name from the tool id,
 * so a tool the registry no longer knows (a removed tool in an old stored
 * conversation) is labelled neutrally, never with its raw id.
 */

import type { ChatMessage } from "./chat-state";

/** Label of a tool the registry does not know. */
export const UNKNOWN_TOOL_LABEL = "Unknown tool";

/** Label while the titles are still being fetched. */
export const LOADING_TOOL_LABEL = "Working";

/**
 * The distinct tool names of the rendered tool calls and proposal cards, sorted
 * for a stable query key.
 */
export function collectToolNames({
  messages,
}: {
  messages: readonly Pick<ChatMessage, "parts">[];
}): string[] {
  const names = new Set<string>();
  for (const message of messages) {
    for (const part of message.parts) {
      if (part.kind === "tool") names.add(part.toolName);
      else if (part.kind === "confirm" || part.kind === "applied") {
        names.add(part.card.toolName);
      }
    }
  }
  return [...names].filter(Boolean).toSorted();
}

/**
 * The label for one tool call. `titles` is the resolved name -> title map, or
 * `undefined` while it is loading.
 */
export function toolLabel({
  toolName,
  titles,
}: {
  toolName: string;
  titles: Readonly<Record<string, string>> | undefined;
}): string {
  if (titles === undefined) return LOADING_TOOL_LABEL;
  return titles[toolName] ?? UNKNOWN_TOOL_LABEL;
}
