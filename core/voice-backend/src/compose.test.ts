import { describe, expect, it } from "bun:test";
import {
  compileCallFlow,
  type CallConversationEngine,
} from "@checkstack/voice-backend-api";
import type { FlowGraph } from "@checkstack/voice-common";
import {
  composeAssistantTexts,
  previewComposedText,
  sanitizeComposedText,
} from "./compose";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();

const graph: FlowGraph = {
  entryNodeId: "what",
  edges: [{ from: { nodeId: "what", port: "next" }, to: "fixed" }],
  nodes: [
    {
      id: "what",
      type: "voice.say",
      source: "assistant",
      text: {},
      instruction: { en: "Describe it." },
      maxWords: 8,
      fallback: { en: "A problem occurred." },
    },
    {
      id: "fixed",
      type: "voice.say",
      source: "fixed",
      text: { en: "Hello" },
    },
  ],
};
const flow = await compileCallFlow({
  flow: { id: "f", graph },
  locale: "en",
  variables: {},
  nodes,
});

const engine = (
  compose: CallConversationEngine["compose"],
): CallConversationEngine => ({
  id: "test", displayName: "Test displayName",
  isAvailable: async () => true,
  listConnections: async () => [{ id: "conn-1", label: "Connection one" }],
  compose,
  respond: async () => ({ kind: "none" }),
});
const base = {
  flow,
  variables: {},
  locale: "en",
  calleeUserId: "alice",
  connectionId: "conn-1",
};

describe("composeAssistantTexts", () => {
  it("composes only assistant-written steps, passing the callee and limits", async () => {
    let seen: Parameters<CallConversationEngine["compose"]>[0] | undefined;
    const result = await composeAssistantTexts({
      ...base,
      engine: engine(async (args) => {
        seen = args;
        return { text: "Checkout errors rose to twelve percent." };
      }),
    });
    expect(result).toEqual({ what: "Checkout errors rose to twelve percent." });
    expect(seen).toMatchObject({
      connectionId: "conn-1",
      instruction: "Describe it.",
      maxWords: 8,
      calleeUserId: "alice",
    });
  });

  it("does nothing without an engine", async () => {
    expect(await composeAssistantTexts({ ...base, engine: undefined })).toEqual(
      {},
    );
  });

  it("leaves the step out (fallback is spoken) when the engine fails", async () => {
    const result = await composeAssistantTexts({
      ...base,
      engine: engine(async () => {
        throw new Error("model down");
      }),
    });
    expect(result).toEqual({});
  });

  it("does nothing, and asks no one, while no AI connection is chosen", async () => {
    let called = false;
    const result = await composeAssistantTexts({
      ...base,
      connectionId: undefined,
      engine: engine(async () => {
        called = true;
        return { text: "x" };
      }),
    });
    expect(result).toEqual({});
    expect(called).toBe(false);
  });

  it("leaves the step out when the step's own time budget is exceeded", async () => {
    const started = Date.now();
    const result = await composeAssistantTexts({
      ...base,
      engine: engine(() => new Promise(() => {})),
    });
    expect(result).toEqual({});
    // The default budget is 4 s: the step is given up on at that mark, not before.
    expect(Date.now() - started).toBeGreaterThanOrEqual(3900);
  }, 10_000);

  it("gives each step the budget it asked for", async () => {
    const quick = await compileCallFlow({
      flow: {
        id: "f",
        graph: { ...graph, nodes: [{ ...graph.nodes[0]!, budgetSeconds: 1 }] },
      },
      locale: "en",
      variables: {},
      nodes,
    });
    const started = Date.now();
    const result = await composeAssistantTexts({
      ...base,
      flow: quick,
      engine: engine(() => new Promise(() => {})),
    });
    expect(result).toEqual({});
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("leaves the step out when the text is empty after cleaning", async () => {
    const result = await composeAssistantTexts({
      ...base,
      engine: engine(async () => ({ text: " ** \n " })),
    });
    expect(result).toEqual({});
  });
});

describe("sanitizeComposedText", () => {
  it("keeps plain speech, drops markup and links, and cuts to maxWords", () => {
    expect(
      sanitizeComposedText({
        text: "**Errors** are up, see https://x.example/a?b=1 now\nplease",
        maxWords: 5,
      }),
    ).toBe("Errors are up, see now");
    expect(
      sanitizeComposedText({ text: "one two three four", maxWords: 2 }),
    ).toBe("one two");
    expect(
      sanitizeComposedText({ text: "<script>x</script>", maxWords: 9 }),
    ).toBe("script x /script");
  });
});

describe("composeAssistantTexts: availability", () => {
  it("skips composing when the engine says it cannot run (no AI connection)", async () => {
    let called = false;
    const unavailable: CallConversationEngine = {
      ...engine(async () => {
        called = true;
        return { text: "x" };
      }),
      isAvailable: async () => false,
    };
    expect(
      await composeAssistantTexts({ ...base, engine: unavailable }),
    ).toEqual({});
    expect(called).toBe(false);
  });
});

describe("previewComposedText", () => {
  const args = {
    connectionId: "conn-1" as string | undefined,
    instruction: "Describe it.",
    fallback: "A problem occurred.",
    maxWords: 8,
    variables: { "problem.title": "Disk full" },
    locale: "en",
    calleeUserId: "alice",
  };

  it("returns the composed text, sanitized and cut to the word limit", async () => {
    const result = await previewComposedText({
      ...args,
      engine: engine(async () => ({
        text: "**Disk** is full on the database server and writes are failing now",
      })),
    });
    expect(result).toEqual({
      text: "Disk is full on the database server and",
      usedFallback: false,
    });
  });

  it("marks the fallback when no assistant is configured", async () => {
    const result = await previewComposedText({ ...args, engine: undefined });
    expect(result).toMatchObject({
      text: "A problem occurred.",
      usedFallback: true,
    });
    expect(result.reason).toContain("No AI connection");
    const unchosen = await previewComposedText({
      ...args,
      connectionId: undefined,
      engine: engine(async () => ({ text: "never asked" })),
    });
    expect(unchosen).toMatchObject({
      text: "A problem occurred.",
      usedFallback: true,
    });
  });

  it("marks the fallback, with the reason, when the assistant fails or is too slow", async () => {
    const failed = await previewComposedText({
      ...args,
      engine: engine(async () => {
        throw new Error("model down");
      }),
    });
    expect(failed).toEqual({
      text: "A problem occurred.",
      usedFallback: true,
      reason: "model down",
    });
    const slow = await previewComposedText({
      ...args,
      budgetMs: 20,
      engine: engine(() => new Promise(() => {})),
    });
    expect(slow.usedFallback).toBe(true);
  });
});
