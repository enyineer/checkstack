/**
 * What an engineer sees after a turn: the real cause of every kind of failure,
 * through the real tool loop of the AI SDK against a fake model. No real model
 * is involved.
 */
import { describe, expect, it } from "bun:test";
import { APICallError, generateText } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { z } from "zod";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import type { OpenAiCompatibleConnection } from "@checkstack/ai-common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import {
  CALL_DETAIL_LIMITS,
  type CallTurnDetails,
} from "@checkstack/voice-backend-api";
import { createMockRpcClient } from "@checkstack/test-utils-backend";
import { createAiToolRegistry } from "../tool-registry";
import { createAiToolResolver } from "../resolver";
import { SpendCapExceededError } from "../rate-limit/spend-ledger";
import { ToolBudgetExceededError } from "../rate-limit/tool-budget";
import {
  ANSWER_TOOL_NAME,
  createCallAssistant,
  type CallAssistantDeps,
} from "./call-assistant";

type ModelResult = Awaited<ReturnType<MockLanguageModelV3["doGenerate"]>>;
type Script = Array<ModelResult | (() => ModelResult | Promise<ModelResult>)>;

const KEY = "sk-live-0123456789abcdef";

function reply({
  text,
  answer,
  lookup,
  finish,
}: {
  text?: string;
  answer?: unknown;
  lookup?: { name: string; input?: string };
  finish?: ModelResult["finishReason"]["unified"];
}): ModelResult {
  const calls = [
    ...(lookup ? [{ name: lookup.name, input: lookup.input ?? "{}" }] : []),
    ...(answer === undefined
      ? []
      : [{ name: ANSWER_TOOL_NAME, input: JSON.stringify(answer) }]),
  ];
  return {
    content: [
      ...(text === undefined ? [] : [{ type: "text" as const, text }]),
      ...calls.map((call, index) => ({
        type: "tool-call" as const,
        toolCallId: `c${index}-${call.name}`,
        toolName: call.name,
        input: call.input,
      })),
    ],
    finishReason: {
      unified: finish ?? (calls.length > 0 ? "tool-calls" : "stop"),
      raw: undefined,
    },
    usage: {
      inputTokens: {
        total: 100,
        noCache: 100,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: 20, text: 20, reasoning: undefined },
    },
    warnings: [],
  };
}

const apiError = ({
  status,
  message,
}: {
  status?: number;
  message: string;
}) =>
  new APICallError({
    message,
    url: "https://user:hunter2@ai.example.test/v1/chat/completions",
    requestBodyValues: {},
    statusCode: status,
    responseBody: JSON.stringify({ error: { message } }),
  });

const callee: AuthUser = {
  type: "user",
  id: "alice",
  name: "Alice",
  accessRules: ["*"],
  teamIds: [],
};

function setup({
  script,
  limits = {},
  toolRun = async () => ({ problems: [] }),
  extra,
}: {
  extra?: Pick<RegisteredAiTool, "id" | "core" | "callAssistantFirst">;
  script: Script;
  limits?: Partial<
    Pick<CallAssistantDeps, "enforceSpendCap" | "enforceToolBudget">
  >;
  toolRun?: () => Promise<unknown>;
}) {
  let request = 0;
  const model = new MockLanguageModelV3({
    doGenerate: async () => {
      const next = script[Math.min(request++, script.length - 1)]!;
      return typeof next === "function" ? next() : next;
    },
  });
  const registry = createAiToolRegistry();
  registry.register({
    id: "problems_listProblems",
    label: "Problems",
    description: "List problems",
    effect: "read",
    callAssistant: true,
    core: true,
    input: z.object({ limit: z.number().optional() }),
    requiredAccessRules: [],
    execute: toolRun,
  } as RegisteredAiTool);
  if (extra) {
    registry.register({
      label: "Systems",
      description: "List systems",
      effect: "read",
      callAssistant: true,
      input: z.object({}),
      requiredAccessRules: [],
      execute: toolRun,
      ...extra,
    } as RegisteredAiTool);
  }
  const engine = createCallAssistant({
    resolver: createAiToolResolver({ registry }),
    listConnections: async () => [{ id: "c", label: "Office model" }],
    resolveConnection: async () =>
      ({
        baseUrl: "https://example.test/v1",
        apiKey: KEY,
        defaultModel: "small-model",
      }) as OpenAiCompatibleConnection,
    enforceSpendCap: async () => {},
    recordSpend: async () => {},
    enforceToolBudget: async () => {},
    ...limits,
    principalOf: async () => callee,
    rpcClientAsUser: async () => createMockRpcClient() as RpcClient,
    modelFns: {
      buildLanguageModel: () => model,
      generateText: ((args: Parameters<typeof generateText>[0]) =>
        generateText({
          ...args,
          maxRetries: 0,
        } as Parameters<typeof generateText>[0])) as typeof generateText,
    },
  });
  let read: (() => CallTurnDetails) | undefined;
  const respond = (signal = new AbortController().signal) =>
    engine.respond({
      connectionId: "c",
      transcript: "Was ist das Problem?",
      variables: {},
      history: [],
      locale: "de",
      allowedActions: ["acknowledge"],
      prompt: "Übernehmen Sie?",
      maxWords: 45,
      calleeUserId: "alice",
      signal,
      observe: (reader) => {
        read = reader;
      },
    });
  /** Run to the end, whatever happens, and hand back what was reported. */
  const run = async () => {
    await respond().catch(() => {});
    return read!();
  };
  return { respond, run, details: () => read!(), model };
}

const ANSWER = "Der Webshop ist nicht erreichbar.";

describe("lookups a call starts with", () => {
  it.each([true, false])(
    "offers a non-core tool from the first request only when it is marked callAssistantFirst (%p)",
    async (first) => {
      const { run, model } = setup({
        script: [reply({ answer: { kind: "speak", text: ANSWER } })],
        extra: {
          id: "catalog_listSystems",
          core: false,
          callAssistantFirst: first,
        },
      });
      await run();
      const offered = model.doGenerateCalls[0]!.tools?.map((tool) => tool.name);
      expect(offered?.includes("catalog_listSystems")).toBe(first);
    },
  );
});

describe("what a turn reports", () => {
  it("says which model answered, what it looked up, tokens and time", async () => {
    const { run } = setup({
      script: [
        reply({ lookup: { name: "problems_listProblems" } }),
        reply({ answer: { kind: "speak", text: ANSWER } }),
      ],
    });
    const details = await run();
    expect(details.connection).toEqual({
      name: "Office model",
      model: "small-model",
    });
    expect(details.requests).toHaveLength(2);
    expect(details.requests[0]).toMatchObject({
      finishReason: "tool-calls",
      inputTokens: 100,
      outputTokens: 20,
    });
    expect(details.requests[1]!.answer).toContain(ANSWER);
    expect(details.tools).toEqual([
      { name: "problems_listProblems", ok: true, ms: expect.any(Number) },
    ]);
    expect(details.problem).toBeUndefined();
    expect(details.dropped).toEqual([]);
  });

  it.each([
    [401, "Incorrect API key provided: " + KEY],
    [429, "Rate limit reached for small-model: 30 requests per minute"],
    [500, "The server had an error while processing your request"],
    [404, "The model `small-model` does not exist"],
    [400, "This model's maximum context length is 8192 tokens"],
  ])("keeps the status %s and the provider's own message", async (status, message) => {
    const { run } = setup({
      script: [
        () => {
          throw apiError({ status, message });
        },
      ],
    });
    const details = await run();
    expect(details.problem).toMatchObject({ kind: "request", status });
    expect(details.problem!.message).toContain(message.slice(0, 20));
    expect(details.requests.at(-1)!.error).toMatchObject({ status });
    expect(JSON.stringify(details)).not.toContain(KEY);
  });

  it("names the real cause of a failed connection", async () => {
    const { run } = setup({
      script: [
        () => {
          throw new APICallError({
            message: "Cannot connect to API: connect ECONNREFUSED 10.0.0.9:443",
            url: "https://ai.example.test/v1",
            requestBodyValues: {},
          });
        },
      ],
    });
    expect((await run()).problem).toMatchObject({
      kind: "connection",
      message: expect.stringContaining("ECONNREFUSED"),
    });
  });

  it("shows the request still running when the time is up", async () => {
    const stop = new AbortController();
    const { respond, details } = setup({
      script: [
        () => new Promise<ModelResult>(() => {}),
      ],
    });
    void respond(stop.signal).catch(() => {});
    await Bun.sleep(30);
    const found = details();
    expect(found.requests).toEqual([
      { ms: expect.any(Number), running: true },
    ]);
    expect(found.requests[0]!.ms).toBeGreaterThanOrEqual(20);
    stop.abort();
  });

  it("shows the tool still running when the time is up", async () => {
    const stop = new AbortController();
    const { respond, details } = setup({
      script: [reply({ lookup: { name: "problems_listProblems" } })],
      toolRun: () => new Promise(() => {}),
    });
    void respond(stop.signal).catch(() => {});
    await Bun.sleep(30);
    expect(details().tools).toEqual([
      { name: "problems_listProblems", ms: expect.any(Number) },
    ]);
    stop.abort();
  });

  it("reports a failed tool with its error, and a refused call that never ran", async () => {
    const failed = setup({
      script: [
        reply({ lookup: { name: "problems_listProblems" } }),
        reply({ answer: { kind: "speak", text: ANSWER } }),
      ],
      toolRun: async () => {
        throw new Error(`upstream said Authorization: Bearer ${KEY}`);
      },
    });
    const details = await failed.run();
    expect(details.tools[0]).toMatchObject({ ok: false });
    expect(details.tools[0]!.error).toContain("upstream said");
    expect(JSON.stringify(details)).not.toContain(KEY);

    const refused = setup({
      script: [
        reply({ lookup: { name: "problems_listProblems", input: '{"limit":"x"}' } }),
        reply({ answer: { kind: "speak", text: ANSWER } }),
      ],
    });
    const found = await refused.run();
    expect(found.tools).toHaveLength(1);
    expect(found.tools[0]).toMatchObject({ ok: false });
    expect(found.tools[0]!.error).toBeDefined();
  });

  it("says which rule dropped a claim of a change, and which words matched", async () => {
    const { run } = setup({
      script: [
        reply({
          answer: { kind: "speak", text: "Ich habe den Alarm bestätigt." },
        }),
      ],
    });
    const details = await run();
    expect(details.dropped).toEqual([
      { rule: "claims a change", match: "Ich habe den Alarm bestätigt" },
    ]);
    expect(details.requests[0]!.answer).toContain("bestätigt");
  });

  it("keeps the narration a model wrote instead of answering", async () => {
    const thinking =
      "The person asked what the problem is. I need to answer in German.";
    const { run } = setup({ script: [reply({ text: thinking })] });
    const details = await run();
    expect(details.requests[0]!.text).toBe(thinking);
    expect(details.dropped.at(-1)).toMatchObject({
      rule: "talks about the call instead of answering",
    });
  });

  it("reports a cut off reply with its tokens", async () => {
    const { run } = setup({
      script: [reply({ text: "Der Webshop ist", finish: "length" })],
    });
    const details = await run();
    expect(details.requests[0]).toMatchObject({
      finishReason: "length",
      outputTokens: 20,
    });
    expect(details.dropped).toEqual([{ rule: "cut off at the output limit" }]);
  });

  it("says the numbers of the spend cap and of the tool budget", async () => {
    const capped = setup({
      script: [reply({ answer: { kind: "unclear" } })],
      limits: {
        enforceSpendCap: async () => {
          throw new SpendCapExceededError(120_000, 100_000);
        },
      },
    });
    const spend = await capped.run();
    expect(spend.problem).toMatchObject({ kind: "spend-cap" });
    expect(spend.problem!.message).toContain("120000");
    expect(spend.requests).toEqual([]);

    const budget = setup({
      script: [reply({ answer: { kind: "unclear" } })],
      limits: {
        enforceToolBudget: async () => {
          throw new ToolBudgetExceededError(61, 60);
        },
      },
    });
    const tools = await budget.run();
    expect(tools.problem).toMatchObject({ kind: "tool-budget" });
    expect(tools.problem!.message).toContain("61 calls");
  });

  it("cuts every field and list to its limit", async () => {
    const long = "word ".repeat(2000);
    const many = setup({
      script: [
        {
          ...reply({ text: long }),
          content: [
            { type: "text", text: long },
            ...Array.from({ length: 30 }, (_, index) => ({
              type: "tool-call" as const,
              toolCallId: `t${index}`,
              toolName: "problems_listProblems",
              input: "{}",
            })),
          ],
          finishReason: { unified: "tool-calls", raw: undefined },
        },
        reply({ answer: { kind: "speak", text: long } }),
      ],
      toolRun: async () => {
        throw new Error(long);
      },
    });
    const details = await many.run();
    expect(details.tools).toHaveLength(CALL_DETAIL_LIMITS.tools);
    expect(details.tools[0]!.error!.length).toBe(CALL_DETAIL_LIMITS.errorChars);
    expect(details.requests[0]!.text!.length).toBe(CALL_DETAIL_LIMITS.textChars);
    expect(details.requests[1]!.answer!.length).toBe(CALL_DETAIL_LIMITS.textChars);
  });
});
