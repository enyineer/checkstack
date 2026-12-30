import { z } from "zod";
import { Versioned } from "@checkstack/common";
import {
  interpretCall,
  type FlowNodeRegistry,
  type VoiceProvider,
} from "@checkstack/voice-backend-api";
import {
  initialInterpreterState,
  type CallEvent,
  type PlaceCallRequest,
} from "@checkstack/voice-common";

/** What the fake did, for tests and the dev UI. */
export interface FakeCall {
  callId: string;
  to: string;
  /** Everything the platform would have spoken or asked, in order. */
  commands: string[];
}

const configSchema = z.object({
  /**
   * The keys the "callee" presses, one per prompt, comma separated ("9,1" =
   * press 9, then 1). Empty: nobody presses anything (the prompt times out).
   */
  script: z
    .string()
    .max(200)
    .default("1")
    .describe("Keys pressed, one per prompt, comma separated"),
  /** Answer the call. Off: the call is not answered. */
  answer: z.boolean().default(true).describe("Answer the call"),
});

export type FakeProviderConfig = z.infer<typeof configSchema>;

const fakeConfig = new Versioned({ version: 1, schema: configSchema });

/**
 * Whether this instance offers the fake provider: only in development and in
 * tests. Every image sets `NODE_ENV=production`, so an installation never sees
 * it, and a pointer to it that was copied from a development database counts
 * as "no provider".
 */
export function offersFakeProvider({
  env = process.env,
}: { env?: NodeJS.ProcessEnv } = {}): boolean {
  return env.NODE_ENV !== "production";
}

/**
 * A phone provider that places no call: it "answers", then plays the scripted
 * key presses against the real interpreter and reports the same events a real
 * provider would. For tests and local development; registered only outside
 * production.
 */
export function createFakeVoiceProvider({
  now = () => new Date(),
}: { now?: () => Date } = {}): VoiceProvider & { calls: FakeCall[] } {
  const calls: FakeCall[] = [];
  return {
    id: "fake",
    label: "Fake (tests and development)",
    config: fakeConfig,
    capabilities: { dtmf: true },
    calls,
    async placeCall({ config, request, onEvent, flowNodes }) {
      const settings = configSchema.parse(config ?? {});
      const record: FakeCall = {
        callId: request.callId,
        to: request.to,
        commands: [],
      };
      calls.push(record);
      const emit = (
        event: Omit<CallEvent, "callId" | "at"> & Record<string, unknown>,
      ) =>
        onEvent({
          callId: request.callId,
          at: now().toISOString(),
          ...event,
        } as CallEvent);

      await emit({ type: "ringing" });
      if (!settings.answer) {
        await emit({ type: "no_answer" });
        return;
      }
      await emit({ type: "answered" });
      await drive({
        request,
        keys: settings.script.split(",").map((key) => key.trim()),
        record,
        emit,
        nodes: flowNodes,
      });
      await emit({ type: "completed" });
    },
    async testConnection() {
      return {
        ok: true,
        checked: "call",
        message: "The fake provider is always available.",
      };
    },
  };
}

async function drive({
  request,
  keys,
  record,
  emit,
  nodes,
}: {
  nodes: FlowNodeRegistry;
  request: PlaceCallRequest;
  keys: string[];
  record: FakeCall;
  emit: (
    event: Omit<CallEvent, "callId" | "at"> & Record<string, unknown>,
  ) => Promise<void>;
}): Promise<void> {
  let state = initialInterpreterState();
  let pending: Array<ReturnType<typeof interpretCall>["commands"][number]> = [];
  const feed = (event: Parameters<typeof interpretCall>[0]["event"]) => {
    const result = interpretCall({ flow: request.flow, state, event, nodes });
    state = result.state;
    pending = result.commands;
  };
  feed({ type: "start" });
  let next = 0;
  for (let guard = 0; guard < 50 && state.status !== "done"; guard++) {
    for (const command of pending)
      record.commands.push(JSON.stringify(command));
    const wait = pending.find(
      (command) => command.type === "gather" || command.type === "listen",
    );
    if (!wait || (wait.type !== "gather" && wait.type !== "listen")) break;
    const key = keys[next++];
    if (key === undefined || key === "") {
      await emit({ type: "timeout", stepId: wait.stepId });
      feed({ type: "timeout", stepId: wait.stepId });
    } else {
      await emit({ type: "digits", stepId: wait.stepId, digits: key });
      feed({ type: "digits", stepId: wait.stepId, digits: key });
    }
  }
  for (const command of pending) record.commands.push(JSON.stringify(command));
}
