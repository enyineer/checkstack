import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { findExampleLabel, type VariableNode } from "./VariablePicker";

describe("findExampleLabel", () => {
  it("finds the first label anywhere in the tree", () => {
    const nodes: VariableNode[] = [
      {
        path: "trigger",
        type: "object",
        children: [
          { path: "trigger.payload.a", type: "string", example: '"x"', exampleLabel: "from last run at 10:00" },
        ],
      },
    ];
    expect(findExampleLabel(nodes)).toBe("from last run at 10:00");
    expect(findExampleLabel([{ path: "a", type: "string" }])).toBeUndefined();
  });
});
