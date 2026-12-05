import { replaceAiToolPlaceholders } from "@checkstack/common";

/** `{{tool:a.b}}` -> `a_b`, the name chat and MCP clients call. */
export function renderToolNames(text: string): string {
  return replaceAiToolPlaceholders({
    text,
    replace: ({ name }) => name.replaceAll(".", "_"),
  });
}
