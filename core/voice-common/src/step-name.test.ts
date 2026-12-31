import { describe, expect, it } from "bun:test";
import { defaultCallFlowGraph } from "./default-flow";
import { flowNodeText, flowStepName } from "./step-name";
import {
  builtInCatalog,
  graphOf,
  hangup,
  keypress,
  listen,
  say,
  validateBuiltIn,
} from "./test-fixtures";

const catalog = builtInCatalog();

describe("flowStepName", () => {
  it("is the title when no other step shares it", () => {
    const { nodes } = defaultCallFlowGraph();
    expect(nodes.map((node) => flowStepName({ nodes, node, catalog }))).toEqual(
      ["Ask for a key", "Acknowledge", "Escalate", "Hang up"],
    );
  });

  it("quotes what a step says when titles repeat, without template syntax", () => {
    const nodes = [say("a", "{{problem.title}} is open."), say("b", "Bye.")];
    expect(flowStepName({ nodes, node: nodes[0]!, catalog })).toBe(
      'Say "[problem title] is open."',
    );
    expect(flowStepName({ nodes, node: nodes[1]!, catalog })).toBe(
      'Say "Bye."',
    );
  });

  it("numbers steps that still look alike, and never prints a type id", () => {
    const nodes = [hangup("h1"), hangup("h2"), { id: "x", type: "gone.node" }];
    expect(nodes.map((node) => flowStepName({ nodes, node, catalog }))).toEqual(
      ["Hang up 1", "Hang up 2", "Unknown step"],
    );
  });

  it("reads the English text when the locale has none", () => {
    expect(
      flowNodeText({ node: say("a", "Hello."), locale: "de", catalog }),
    ).toBe("Hello.");
  });
});

describe("the messages of the validator", () => {
  /** Graphs that together reach every kind of message. */
  const broken: unknown[] = [
    undefined,
    { nodes: [], edges: [], entryNodeId: "zz-entry" },
    graphOf({
      entry: "zz-missing",
      nodes: [
        keypress({ id: "zz-ask", keys: ["12"], timeoutSeconds: 0 }),
        keypress({ id: "zz-ask" }),
        listen({ id: "zz-hear", maxSeconds: 900 }),
        say("zz-say", ""),
        say("zz-var", "{{secret}} and {{problem.title"),
        { id: "zz-gone", type: "gone.zz-type" },
      ],
      edges: [
        ["zz-ask", "7", "zz-say"],
        ["zz-ask", "1", "zz-nowhere"],
        ["zz-nowhere", "next", "zz-say"],
        ["zz-say", "next", "zz-say"],
      ],
    }),
    graphOf({ nodes: [say("zz-a", "A"), say("zz-b", "B"), hangup("zz-h")] }),
    graphOf({
      nodes: [say("zz-a", "A"), say("zz-b", "B")],
      edges: [
        ["zz-a", "next", "zz-b"],
        ["zz-b", "next", "zz-a"],
      ],
    }),
  ];

  it("name steps and answers, never ids, paths, braces or the word node", () => {
    const messages = broken.flatMap((graph) =>
      validateBuiltIn({ graph }).errors.map((issue) => issue.message),
    );
    expect(messages.length).toBeGreaterThan(12);
    for (const message of messages)
      expect(message).not.toMatch(/zz-|\{\{|\}\}|nodes\.|edges\.|\bnodes?\b/i);
  });
});
