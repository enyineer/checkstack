import { describe, expect, it } from "bun:test";
import {
  defaultCallFlowGraph,
  fillerTexts,
  type FlowGraph,
} from "@checkstack/voice-common";
import { createBuiltInFlowNodeTypeRegistry } from "../flow-nodes";
import { builtInTexts, fixedTextsOf } from "./prerender";

const nodes = createBuiltInFlowNodeTypeRegistry();

describe("fixedTextsOf", () => {
  it("collects every text a call can speak, in every locale", async () => {
    const graph = {
      nodes: [
        {
          id: "a",
          type: "voice.say",
          source: "fixed",
          text: { en: "Hello.", de: "Hallo." },
        },
        {
          id: "b",
          type: "voice.say",
          source: "assistant",
          text: {},
          instruction: { en: "Summarize" },
          fallback: { en: "Fallback text." },
        },
        {
          id: "c",
          type: "voice.keypress",
          prompt: { en: "Press 1." },
          keys: ["1"],
          timeoutSeconds: 10,
          maxRetries: 1,
        },
        {
          id: "d",
          type: "voice.listen",
          prompt: { en: "Say yes." },
          timeoutSeconds: 10,
          maxSeconds: 5,
          mode: "keywords",
          keys: [],
          intents: [],
          maxRetries: 1,
        },
        {
          id: "e",
          type: "voice.action",
          action: "acknowledge",
          confirm: { en: "Acknowledged." },
        },
        { id: "f", type: "voice.hangup", text: { en: "Goodbye." } },
        { id: "g", type: "voice.pause", seconds: 2 },
      ],
      edges: [],
    } as unknown as FlowGraph;
    const texts = await fixedTextsOf({ graph, nodes });
    expect(texts.map((entry) => entry.text).toSorted()).toEqual(
      [
        "Acknowledged.",
        "Fallback text.",
        "Goodbye.",
        "Hallo.",
        "Hello.",
        "Press 1.",
        "Say yes.",
      ].toSorted(),
    );
    expect(texts.find((entry) => entry.text === "Hallo.")?.locale).toBe("de");
    // The instruction of an assistant node is a prompt for the AI, never spoken.
    expect(texts.map((entry) => entry.text)).not.toContain("Summarize");
  });

  it("includes the default alert flow, with its variables left for the call", async () => {
    const texts = await fixedTextsOf({ graph: defaultCallFlowGraph(), nodes });
    expect(texts.length).toBeGreaterThan(0);
    expect(
      texts.some((entry) => entry.text.includes("{{problem.title}}")),
    ).toBe(true);
  });

  it("includes the short phrases of every call language", () => {
    expect(builtInTexts()).toEqual(
      expect.arrayContaining(fillerTexts()),
    );
    expect(fillerTexts().map((entry) => entry.locale)).toContain("de");
  });

  it("includes the interpreter's own messages", () => {
    expect(builtInTexts().map((entry) => entry.text)).toEqual(
      expect.arrayContaining([
        "Sorry, that key is not valid.",
        "Sorry, I didn't catch that.",
      ]),
    );
  });
});
