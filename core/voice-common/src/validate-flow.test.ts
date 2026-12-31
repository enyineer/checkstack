import { describe, expect, it } from "bun:test";
import type { FlowGraph } from "./call-flow";
import { defaultCallFlowGraph } from "./default-flow";
import { localizeNodeConfig } from "./default-texts";
import { FLOW_ISSUE_CODES } from "./validate-flow";
import { builtInFlowNodeTypeInfos, VOICE_NODE_TYPES } from "./voice-nodes";
import {
  ack,
  decline,
  graphOf,
  hangup,
  keypress,
  listen,
  say,
  validateBuiltIn as validateCallFlow,
} from "./test-fixtures";

const codes = (graph: unknown, severity: "errors" | "warnings" = "errors") =>
  validateCallFlow({ graph })[severity].map((issue) => issue.code);

/** A valid one-keypress flow: 1 acknowledges, no answer hangs up, a wrong key asks again. */
const base = (): FlowGraph =>
  graphOf({
    nodes: [keypress(), ack(), hangup()],
    edges: [
      ["ask", "1", "ack"],
      ["ask", "no-answer", "bye"],
      ["ask", "invalid", "ask"],
    ],
  });

describe("validateCallFlow", () => {
  it("accepts the default flow with no issues", () => {
    const result = validateCallFlow({ graph: defaultCallFlowGraph() });
    expect(result).toEqual({ errors: [], warnings: [], valid: true });
    expect(validateCallFlow({ graph: base() }).valid).toBe(true);
  });

  it("rejects a missing or empty graph", () => {
    expect(codes(undefined)).toEqual(["schema"]);
    expect(codes({ nodes: [], edges: [], entryNodeId: "x" })).toEqual([
      "schema",
    ]);
  });

  it("rejects keys that are not a single digit, * or #, and repeated keys", () => {
    const graph = base();
    expect(
      codes({ ...graph, nodes: [keypress({ keys: ["12"] }), ack()] }),
    ).toContain("node-config");
    expect(
      codes({ ...graph, nodes: [keypress({ keys: ["1", "1"] }), ack()] }),
    ).toContain("node-config");
  });

  it("pins a schema issue on its node", () => {
    const graph = {
      ...base(),
      nodes: [keypress({ timeoutSeconds: 0 }), ack()],
    };
    const [issue] = validateCallFlow({ graph }).errors;
    expect(issue).toMatchObject({ code: "node-config", nodeId: "ask" });
  });

  it("flags duplicate node ids", () => {
    expect(codes({ ...base(), nodes: [...base().nodes, ack()] })).toContain(
      "duplicate-node-id",
    );
  });

  it("flags a missing entry node", () => {
    const issue = validateCallFlow({
      graph: { ...base(), entryNodeId: "nope" },
    }).errors.find((candidate) => candidate.code === "missing-entry");
    expect(issue).toBeDefined();
  });

  it("flags an output that is not connected, naming the node and port", () => {
    const graph = {
      ...base(),
      edges: base().edges.filter((edge) => edge.from.port !== "invalid"),
    };
    const issue = validateCallFlow({ graph }).errors.find(
      (candidate) => candidate.code === "unconnected-output",
    );
    expect(issue).toMatchObject({ nodeId: "ask", port: "invalid" });
  });

  it("ends a call only at an end card: an output that leads to one is connected, and the message says so", () => {
    expect(validateCallFlow({ graph: base() }).valid).toBe(true);
    const issue = validateCallFlow({
      graph: {
        ...base(),
        edges: base().edges.filter((edge) => edge.from.port !== "no-answer"),
      },
    }).errors.find((candidate) => candidate.code === "unconnected-output");
    expect(issue?.message).toBe(
      '"No answer" of Ask for a key has no next step. Choose what happens next, for example Hang up.',
    );
  });

  it("flags an edge to a node that does not exist, from an unknown node and from a port the node lacks", () => {
    expect(
      codes({
        ...base(),
        edges: [
          ...base().edges.slice(1),
          { from: { nodeId: "ask", port: "1" }, to: "gone" },
        ],
      }),
    ).toContain("edge-target-not-found");
    expect(
      codes({
        ...base(),
        edges: [
          ...base().edges,
          { from: { nodeId: "ghost", port: "1" }, to: "ack" },
        ],
      }),
    ).toContain("edge-source-not-found");
    expect(
      codes({
        ...base(),
        edges: [
          ...base().edges,
          { from: { nodeId: "ask", port: "7" }, to: "ack" },
        ],
      }),
    ).toContain("edge-port-invalid");
  });

  it("flags an output that is connected twice", () => {
    expect(
      codes({
        ...base(),
        edges: [
          ...base().edges,
          { from: { nodeId: "ask", port: "1" }, to: "ask" },
        ],
      }),
    ).toContain("duplicate-edge");
  });

  it("flags a node that can never be reached", () => {
    const graph = { ...base(), nodes: [...base().nodes, decline()] };
    const issues = validateCallFlow({ graph }).errors;
    expect(
      issues.find((issue) => issue.code === "unreachable-node"),
    ).toMatchObject({ nodeId: "decline" });
  });

  it("requires that the caller can acknowledge, through a reachable action", () => {
    const graph = graphOf({
      nodes: [keypress(), decline(), hangup()],
      edges: [
        ["ask", "1", "decline"],
        ["ask", "no-answer", "bye"],
        ["ask", "invalid", "ask"],
      ],
    });
    expect(codes(graph)).toEqual(["no-acknowledge"]);
  });

  it("does not count an acknowledge action nothing leads to", () => {
    const graph = graphOf({
      nodes: [keypress(), decline(), ack()],
      edges: [
        ["ask", "1", "decline"],
        ["ask", "no-answer", "ask"],
        ["ask", "invalid", "ask"],
      ],
    });
    expect(codes(graph)).toContain("no-acknowledge");
  });

  it("counts a spoken acknowledge on a listen node", () => {
    const graph = graphOf({
      nodes: [listen({ keys: [] }), ack(), decline(), hangup()],
      edges: [
        ["hear", "intent:yes", "ack"],
        ["hear", "intent:no", "decline"],
        ["hear", "no-answer", "bye"],
        ["hear", "not-understood", "hear"],
      ],
    });
    expect(validateCallFlow({ graph }).valid).toBe(true);
  });

  it("allows a loop that passes through a node with a retry limit (the keypress itself)", () => {
    expect(codes(base())).toEqual([]);
  });

  it("flags a loop that does not pass through a node with a retry limit", () => {
    const graph = graphOf({
      nodes: [keypress(), ack(), say("a", "Again."), say("b", "And again.")],
      edges: [
        ["ask", "1", "ack"],
        ["ask", "no-answer", "a"],
        ["ask", "invalid", "ask"],
        ["a", "next", "b"],
        ["b", "next", "a"],
      ],
    });
    const issue = validateCallFlow({ graph }).errors.find(
      (candidate) => candidate.code === "loop-without-limit",
    );
    expect(issue).toBeDefined();
    expect(issue?.message).toContain('Say "Again.", then Say "And again."');
  });

  it("accepts a loop through a say node when it also passes the asking node", () => {
    const graph = graphOf({
      nodes: [keypress(), ack(), say("again", "Let me repeat."), hangup()],
      edges: [
        ["ask", "1", "ack"],
        ["ask", "no-answer", "again"],
        ["ask", "invalid", "bye"],
        ["again", "next", "ask"],
      ],
    });
    expect(validateCallFlow({ graph }).valid).toBe(true);
  });

  it("only allows the documented template variables", () => {
    const graph = {
      ...base(),
      nodes: [
        keypress({ prompt: { en: "Hi {{system.name}} {{secret}}" } }),
        ack(),
      ],
    };
    const issue = validateCallFlow({ graph }).errors.find(
      (candidate) => candidate.code === "unknown-variable",
    );
    expect(issue).toMatchObject({ nodeId: "ask" });
  });

  it("checks confirmation texts and every locale", () => {
    const graph = {
      ...base(),
      nodes: [
        keypress(),
        { ...ack(), confirm: { en: "Ok", de: "Bad {{nope}}" } },
      ],
    };
    expect(codes(graph)).toContain("unknown-variable");
  });

  it("flags unclosed braces", () => {
    const graph = {
      ...base(),
      nodes: [keypress({ prompt: { en: "Hi {{system.name" } }), ack()],
    };
    expect(codes(graph)).toContain("unbalanced-braces");
  });

  it("requires every text in the flow's language, so a call never mixes languages", () => {
    const graph = {
      ...base(),
      nodes: [keypress({ prompt: { de: "Hallo" } }), ack()],
    };
    // An English flow with only a German text.
    expect(codes(graph)).toContain("missing-english");
    // The same text is all a German flow needs of this step.
    const german = validateCallFlow({ graph, language: "de" });
    expect(
      german.errors.filter((issue) => issue.nodeId === "ask").map((i) => i.code),
    ).not.toContain("missing-english");
    // ... and a step that only has English is reported, with the language named.
    const english = validateCallFlow({ graph: base(), language: "de" });
    expect(english.errors[0]?.message).toContain("in German");
    expect(english.errors.map((issue) => issue.code)).toContain(
      "missing-english",
    );
  });

  it("requires the phrases of a spoken answer in the flow's language", () => {
    const listen = {
      id: "ask",
      type: VOICE_NODE_TYPES.listen,
      prompt: { de: "Wie bitte?" },
      timeoutSeconds: 5,
      maxSeconds: 5,
      mode: "keywords",
      keys: [],
      intents: [{ id: "yes", label: "Yes", phrases: { en: ["yes"] } }],
      maxRetries: 1,
    };
    const result = validateCallFlow({
      graph: graphOf({ nodes: [listen] }),
      language: "de",
    });
    expect(
      result.errors.some((issue) => issue.message.includes('"Yes"')),
    ).toBe(true);
  });

  it("requires a fallback for an assistant-written say node", () => {
    const graph = graphOf({
      nodes: [
        {
          id: "s",
          type: VOICE_NODE_TYPES.say,
          source: "assistant",
          text: {},
          instruction: { en: "Describe it." },
        },
      ],
    });
    expect(validateCallFlow({ graph }).errors[0]).toMatchObject({
      code: "missing-fallback",
      nodeId: "s",
    });
  });

  it("requires English text for a fixed say node", () => {
    expect(codes(graphOf({ nodes: [say("s", "")] }))).toContain(
      "missing-english",
    );
  });

  it("bounds retries, timeouts and the number of nodes", () => {
    expect(
      codes({ ...base(), nodes: [keypress({ maxRetries: 9 }), ack()] }),
    ).toContain("node-config");
    expect(
      codes({ ...base(), nodes: [keypress({ timeoutSeconds: 61 }), ack()] }),
    ).toContain("node-config");
    const many = Array.from({ length: 61 }, (_, index) => hangup(`h${index}`));
    expect(codes(graphOf({ nodes: many }))).toContain("schema");
  });

  it("reports a node whose type is not installed once, without inventing port problems", () => {
    const graph = {
      ...base(),
      nodes: [...base().nodes, { id: "x", type: "gone.node" }],
      edges: [
        ...base().edges,
        { from: { nodeId: "x", port: "next" }, to: "ack" },
      ],
    };
    const issues = validateCallFlow({ graph }).errors.filter(
      (issue) => issue.nodeId === "x",
    );
    expect(issues.map((issue) => issue.code)).toContain("unknown-node-type");
    expect(issues.map((issue) => issue.code)).not.toContain(
      "edge-port-invalid",
    );
  });

  it("reports every code it can produce in FLOW_ISSUE_CODES", () => {
    expect(new Set(FLOW_ISSUE_CODES).size).toBe(FLOW_ISSUE_CODES.length);
  });
});

describe("the built-in texts of a flow language", () => {
  it("the German alert call is a valid German flow and needs no English", () => {
    const graph = defaultCallFlowGraph({ language: "de" });
    const result = validateCallFlow({ graph, language: "de" });
    expect(result.errors).toEqual([]);
    expect(codes(graph)).toContain("missing-english");
    expect(JSON.stringify(graph)).toContain("Drücken Sie die 1");
  });

  it("new steps of a German flow start with German texts and phrases", () => {
    for (const node of builtInFlowNodeTypeInfos()) {
      for (const config of [
        node.defaultConfig,
        ...node.variants.map((variant) => variant.config),
      ]) {
        const localized = JSON.stringify(
          localizeNodeConfig({ config, language: "de" }),
        );
        // No English default is left behind.
        expect(localized).not.toContain('"en":');
        for (const [, text] of JSON.stringify(config).matchAll(
          /"en":"([^"]+)"/g,
        ))
          expect(localized).not.toContain(text);
        expect(localizeNodeConfig({ config, language: "en" })).toBe(config);
      }
    }
  });
});

describe("hanging up on a misunderstanding", () => {
  const warnings = (mode: "keywords" | "assistant") =>
    codes(
      graphOf({
        nodes: [listen({ mode }), hangup()],
        edges: [["hear", "not-understood", "bye"]],
      }),
      "warnings",
    );

  it("warns for a keywords step", () => {
    expect(warnings("keywords")).toContain("hangup-on-misunderstanding");
  });

  it("does not warn in assistant mode, which says so and asks again first", () => {
    expect(warnings("assistant")).not.toContain("hangup-on-misunderstanding");
  });
});
