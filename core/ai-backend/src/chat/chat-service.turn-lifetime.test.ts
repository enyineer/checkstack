import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { z } from "zod";
import type { AuthUser } from "@checkstack/backend-api";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { secret } from "@checkstack/common";
import { createActiveChatStreams } from "./active-streams";
import { createChatService } from "./chat-service";

/**
 * A chat turn against the REAL AI SDK and a local stub of a provider's streaming
 * API: what is written down when nobody reads the answer to its end.
 */

const encoder = new TextEncoder();
const frame = (payload: unknown) =>
  encoder.encode(`data: ${JSON.stringify(payload)}\n\n`);
const chunk = (delta: unknown, finish: string | null = null) => ({
  id: "c",
  object: "chat.completion.chunk",
  created: 0,
  model: "m",
  choices: [{ index: 0, delta, finish_reason: finish }],
});
const usageChunk = {
  id: "c",
  object: "chat.completion.chunk",
  created: 0,
  model: "m",
  choices: [],
  usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
};

const toolCallStep = [
  chunk({
    role: "assistant",
    tool_calls: [
      {
        index: 0,
        id: "call-1",
        type: "function",
        function: {
          name: "demo_store",
          arguments: JSON.stringify({ name: "DB", value: "hunter2-prod" }),
        },
      },
    ],
  }),
  chunk({}, "tool_calls"),
  usageChunk,
];
const textStep = [
  chunk({ role: "assistant", content: "All " }),
  chunk({ content: "systems " }),
  chunk({ content: "are up." }),
  chunk({}, "stop"),
  usageChunk,
];

type Step = { frames: unknown[]; hang?: boolean };
let script: Step[] = [];
let server: ReturnType<typeof Bun.serve>;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch() {
      const step = script.shift() ?? { frames: textStep };
      return new Response(
        new ReadableStream<Uint8Array>({
          async start(controller) {
            for (const payload of step.frames) {
              controller.enqueue(frame(payload));
              await Bun.sleep(5);
            }
            if (step.hang) return;
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    },
  });
});
afterAll(async () => {
  await server.stop(true);
});

const principal: AuthUser = { type: "user", id: "u1", accessRules: ["*"] };

const storeTool: RegisteredAiTool = {
  id: "demo_store",
  label: "Store",
  description: "Store a value.",
  effect: "mutate",
  input: z.object({ name: z.string(), value: secret() }),
  requiredAccessRules: [],
  dryRun: async ({ input }) => ({ summary: "Store DB", payload: input }),
  execute: async () => ({ stored: true }),
};

function setup() {
  const appended: Array<{
    role: string;
    content: { text: string };
    modelMessages?: unknown;
  }> = [];
  const spend: Array<Record<string, unknown>> = [];
  const turns = createActiveChatStreams();
  const service = createChatService({
    resolver: {
      resolveTools: () => [storeTool],
      resolveToolsAsync: async () => [storeTool],
    } as never,
    proposeApply: {
      propose: async () => ({
        token: "propose:1.n",
        toolCallId: "1",
        effect: "mutate",
        summary: "Store DB",
        payload: { name: "DB" },
        expiresAt: new Date(),
      }),
    } as never,
    conversations: {
      getConversation: async () => ({
        id: "conv-1",
        userId: "u1",
        title: "t",
        integrationId: "c1",
        model: null,
        permissionMode: "approve",
        activatedTools: ["demo_store"],
        createdAt: new Date(),
        updatedAt: new Date(),
        archivedAt: null,
      }),
      appendMessage: async (message: (typeof appended)[number]) => {
        appended.push(message);
        return {};
      },
      listMessages: async () => [
        {
          id: "m1",
          conversationId: "conv-1",
          role: "user",
          content: { text: "is anything wrong?" },
          toolCalls: null,
          modelMessages: null,
          createdAt: new Date(),
        },
      ],
      updateConversation: async () => undefined,
      setActivatedTools: async () => undefined,
    } as never,
    memoryStore: {
      systemIdsWithMemories: async () => [],
      listAlwaysInject: async () => [],
    } as never,
    systemAccessResolver: { accessibleSystemIds: async () => [] } as never,
    skillResolver: { list: async () => [], resolve: async () => undefined } as never,
    connections: {
      resolve: async () => ({
        baseUrl: `http://localhost:${server.port}/v1`,
        apiKey: "sk-test",
        defaultModel: "m",
        disableTopicalClassifier: true,
      }),
    } as never,
    recordExecuted: async () => {},
    db: {
      insert: () => ({
        values: async (value: Record<string, unknown>) => {
          spend.push(value);
        },
      }),
      select: () => ({
        from: () => ({ where: async () => [{ count: 0, total: 0 }] }),
      }),
    } as never,
    logger: { info() {}, warn() {}, debug() {}, error() {} },
    internalUrl: "http://localhost:3000",
    turns,
  });
  const turn = () =>
    service.streamTurn({
      principal,
      conversationId: "conv-1",
      connectionId: "c1",
      forwardHeaders: {},
      userText: "is anything wrong?",
    });
  const assistant = () => appended.filter((row) => row.role === "assistant");
  return { turn, turns, spend, assistant };
}

async function until(check: () => boolean): Promise<void> {
  for (let tries = 0; tries < 200 && !check(); tries++) await Bun.sleep(10);
}

describe("a turn nobody reads to its end", () => {
  test("is finished, stored and counted when the reader closes the tab", async () => {
    script = [{ frames: textStep }];
    const { turn, spend, assistant } = setup();
    const response = await turn();
    const reader = response.body?.getReader();
    await reader?.read();
    await reader?.cancel();

    await until(() => spend.length > 0);
    expect(assistant()[0]?.content.text).toBe("All systems are up.");
    expect(spend).toEqual([
      expect.objectContaining({ inputTokens: 100, outputTokens: 20 }),
    ]);
  });

  test("keeps the finished steps when the server shuts down in the middle", async () => {
    script = [
      { frames: toolCallStep },
      { frames: textStep.slice(0, 1), hang: true },
    ];
    const { turn, turns, spend, assistant } = setup();
    const response = turns.track(await turn());
    const reading = response.text();
    await until(() => script.length === 0);
    await Bun.sleep(30);
    await turns.endAll();
    await reading;

    expect(assistant()).toHaveLength(1);
    expect(JSON.stringify(assistant()[0]?.modelMessages)).toContain("demo_store");
    expect(spend).toEqual([
      expect.objectContaining({ inputTokens: 100, outputTokens: 20 }),
    ]);
  });
});

describe("a turn that sets a secret", () => {
  test("is stored without the value", async () => {
    script = [{ frames: toolCallStep }, { frames: textStep }];
    const { turn, spend, assistant } = setup();
    await (await turn()).text();
    await until(() => spend.length > 0);
    const stored = JSON.stringify(assistant());
    expect(stored).toContain("demo_store");
    expect(stored).not.toContain("hunter2");
  });
});
