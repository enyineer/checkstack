import { afterEach, describe, expect, it } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import type { OpenAiCompatibleConnection } from "@checkstack/ai-common";
import { createMockRpcClient } from "@checkstack/test-utils-backend";
import type { CallTurnDetails } from "@checkstack/voice-backend-api";
import { createAiToolRegistry } from "../tool-registry";
import { createAiToolResolver } from "../resolver";
import {
  ANSWER_TOOL_NAME,
  createCallAssistant,
  type CallAssistantDeps,
} from "./call-assistant";

/**
 * The real provider against a local stub of the chat-completions API, so what
 * is really sent (`reasoning_effort`, `tool_choice`) is what is asserted.
 */

const ANSWER = "Der Webshop ist nicht erreichbar.";
const callee: AuthUser = {
  type: "user",
  id: "alice",
  name: "Alice",
  accessRules: ["*"],
  teamIds: [],
};

interface Sent {
  reasoning_effort?: string;
  tool_choice?: string;
}

let server: ReturnType<typeof Bun.serve> | undefined;
afterEach(async () => {
  await server?.stop(true);
});

/** A server that answers 400 with the message `rejects` returns. */
function setup({
  rejects,
}: {
  rejects: (sent: Sent) => string | undefined;
}) {
  const sent: Sent[] = [];
  server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const body = (await request.json()) as Sent;
      sent.push({
        reasoning_effort: body.reasoning_effort,
        tool_choice: body.tool_choice,
      });
      const message = rejects(body);
      if (message)
        return Response.json({ error: { message } }, { status: 400 });
      return Response.json({
        id: "r",
        created: 0,
        model: "m",
        choices: [
          {
            index: 0,
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              tool_calls: [
                {
                  id: "a",
                  type: "function",
                  function: {
                    name: ANSWER_TOOL_NAME,
                    arguments: JSON.stringify({ kind: "speak", text: ANSWER }),
                  },
                },
              ],
            },
          },
        ],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 400,
          completion_tokens_details: { reasoning_tokens: 350 },
        },
      });
    },
  });
  const store = new Map<string, unknown>();
  const connection: OpenAiCompatibleConnection = {
    baseUrl: `http://localhost:${server.port}/v1`,
    apiKey: "sk-test",
    defaultModel: "m",
  };
  const deps: CallAssistantDeps = {
    resolver: createAiToolResolver({ registry: createAiToolRegistry() }),
    listConnections: async () => [],
    resolveConnection: async () => connection,
    enforceSpendCap: async () => {},
    recordSpend: async () => {},
    enforceToolBudget: async () => {},
    principalOf: async () => callee,
    rpcClientAsUser: async () => createMockRpcClient() as RpcClient,
    cache: {
      get: async <T>({ key }: { key: string }) =>
        store.get(key) as T | undefined,
      set: async <T>({ key, value }: { key: string; value: T }) => {
        store.set(key, value);
      },
    },
  };
  return { engine: createCallAssistant(deps), sent };
}

const ask = (observe?: (read: () => CallTurnDetails) => void) => ({
  connectionId: "c",
  transcript: "Was ist los?",
  variables: {},
  history: [],
  locale: "de",
  allowedActions: ["acknowledge"],
  prompt: "Übernehmen Sie?",
  maxWords: 30,
  calleeUserId: "alice",
  signal: new AbortController().signal,
  ...(observe ? { observe } : {}),
});

const spoken = { kind: "speak", text: ANSWER } as const;

describe("reasoning on a call", () => {
  it("asks for none and reports the reasoning tokens a server spent anyway", async () => {
    const { engine, sent } = setup({ rejects: () => undefined });
    let read: (() => CallTurnDetails) | undefined;
    expect(await engine.respond(ask((found) => (read = found)))).toEqual(
      spoken,
    );
    expect(sent).toEqual([
      { reasoning_effort: "none", tool_choice: "required" },
    ]);
    expect(read!().requests[0]?.reasoningTokens).toBe(350);
  });

  it("asks for minimal where reasoning is mandatory, and only once", async () => {
    const { engine, sent } = setup({
      rejects: ({ reasoning_effort }) =>
        reasoning_effort === "none"
          ? "Reasoning is mandatory for this endpoint and cannot be disabled."
          : undefined,
    });
    expect(await engine.respond(ask())).toEqual(spoken);
    expect(await engine.respond(ask())).toEqual(spoken);
    expect(sent.map((body) => body.reasoning_effort)).toEqual([
      "none",
      "minimal",
      "minimal",
    ]);
  });

  it("leaves the field out where the server does not know it", async () => {
    const { engine, sent } = setup({
      rejects: ({ reasoning_effort }) =>
        reasoning_effort === undefined
          ? undefined
          : "Unrecognized request argument: reasoning_effort",
    });
    expect(await engine.respond(ask())).toEqual(spoken);
    expect(sent.map((body) => body.reasoning_effort)).toEqual([
      "none",
      "minimal",
      undefined,
    ]);
  });

  it("answers when the server rejects both the effort and a required tool", async () => {
    const { engine, sent } = setup({
      rejects: ({ reasoning_effort, tool_choice }) => {
        if (reasoning_effort !== undefined) return "no reasoning_effort here";
        return tool_choice === "required"
          ? "tool_choice is not supported"
          : undefined;
      },
    });
    expect(await engine.respond(ask())).toEqual(spoken);
    expect(sent).toHaveLength(4);
    expect(sent.at(-1)).toEqual({ tool_choice: "auto" });
    await engine.respond(ask());
    expect(sent).toHaveLength(5);
    expect(sent.at(-1)).toEqual({ tool_choice: "auto" });
  });

  it("keeps the effort when only the required tool is rejected", async () => {
    const { engine, sent } = setup({
      rejects: ({ tool_choice }) =>
        tool_choice === "required"
          ? "tool_choice is not supported"
          : undefined,
    });
    expect(await engine.respond(ask())).toEqual(spoken);
    expect(sent).toEqual([
      { reasoning_effort: "none", tool_choice: "required" },
      { reasoning_effort: "none", tool_choice: "auto" },
    ]);
  });

  it("gives up on a request that is rejected however it is asked", async () => {
    const { engine, sent } = setup({ rejects: () => "the prompt is too long" });
    await expect(engine.respond(ask())).rejects.toThrow("too long");
    expect(sent).toHaveLength(3);
  });
});
