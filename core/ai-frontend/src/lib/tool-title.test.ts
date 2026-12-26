import { describe, expect, test } from "bun:test";
import type { AssistantPart } from "./chat-state";
import {
  collectToolNames,
  LOADING_TOOL_LABEL,
  toolLabel,
  UNKNOWN_TOOL_LABEL,
} from "./tool-title";

describe("toolLabel", () => {
  const titles = { catalog_listSystems: "List systems" };

  test("uses the plugin-supplied title of a known tool", () => {
    expect(toolLabel({ toolName: "catalog_listSystems", titles })).toBe(
      "List systems",
    );
  });

  test("labels an unknown tool neutrally and never shows its id", () => {
    const label = toolLabel({ toolName: "removed_oldTool", titles });
    expect(label).toBe(UNKNOWN_TOOL_LABEL);
    expect(label).not.toContain("removed");
    expect(label).not.toContain("oldTool");
  });

  test("shows a neutral label while the titles load", () => {
    expect(toolLabel({ toolName: "catalog_listSystems", titles: undefined })).toBe(
      LOADING_TOOL_LABEL,
    );
  });
});

function tool(toolName: string): AssistantPart {
  return { kind: "tool", toolCallId: toolName, toolName, status: "done" };
}

function confirm(toolName: string): AssistantPart {
  return {
    kind: "confirm",
    toolCallId: toolName,
    card: {
      toolName,
      effect: "mutate",
      summary: "s",
      token: "t",
      payload: {},
      expiresAt: "2030-01-01T00:00:00Z",
    },
  };
}

describe("collectToolNames", () => {
  test("collects the distinct tool names of every message, sorted", () => {
    expect(
      collectToolNames({
        messages: [
          { parts: [{ kind: "text", text: "hi" }, tool("b_two")] },
          { parts: [tool("a_one")] },
          { parts: [tool("b_two")] },
          { parts: [confirm("c_three")] },
          { parts: [] },
        ],
      }),
    ).toEqual(["a_one", "b_two", "c_three"]);
  });
});
