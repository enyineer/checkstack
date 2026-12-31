import { describe, expect, it } from "bun:test";
import type {
  CallConversationEngine,
  CallConversationPrepareArgs,
} from "@checkstack/voice-backend-api";
import { readAheadForCall } from "./read-ahead";

const engine = (
  prepared: CallConversationPrepareArgs[],
  prepare?: CallConversationEngine["prepare"],
): CallConversationEngine => ({
  id: "fake",
  label: "Fake",
  isAvailable: async () => true,
  listConnections: async () => [],
  compose: async () => ({ text: "" }),
  respond: async () => ({ kind: "none" }),
  prepare:
    prepare ??
    (async (args) => {
      prepared.push(args);
    }),
});

const listen = (mode: "assistant" | "keywords") => ({
  id: "ask",
  type: "voice.listen",
  routes: {},
  prompt: "Will you take it?",
  timeoutSeconds: 8,
  maxSeconds: 8,
  mode,
  keys: [],
  speech: [],
  maxRetries: 1,
});

const call = {
  callId: "c1",
  userId: "alice",
  variables: { "system.name": "Webshop" },
  context: { facts: { system: "sys-1" } },
};

describe("readAheadForCall", () => {
  const run = async ({
    mode = "assistant",
    connectionId = "conn",
    prepare,
  }: {
    mode?: "assistant" | "keywords";
    connectionId?: string | null;
    prepare?: CallConversationEngine["prepare"];
  } = {}) => {
    const prepared: CallConversationPrepareArgs[] = [];
    const logged: string[] = [];
    await readAheadForCall({
      call: {
        ...call,
        compiledFlow: { nodes: [listen(mode)] },
      },
      engine: engine(prepared, prepare),
      connectionId: async () => connectionId ?? undefined,
      log: (message) => logged.push(message),
    });
    return { prepared, logged };
  };

  it("reads for the person on the call, with what the call knows", async () => {
    const { prepared } = await run();
    expect(prepared).toHaveLength(1);
    expect(prepared[0]).toMatchObject({
      callId: "c1",
      calleeUserId: "alice",
      facts: { system: "sys-1" },
      variables: { "system.name": "Webshop" },
    });
  });

  it("reads nothing when nothing will be asked of the assistant", async () => {
    expect((await run({ mode: "keywords" })).prepared).toEqual([]);
    expect((await run({ connectionId: null })).prepared).toEqual([]);
  });

  it("never fails the call", async () => {
    const { logged } = await run({
      prepare: async () => {
        throw new Error("down");
      },
    });
    expect(logged.join()).toContain("down");
  });
});
