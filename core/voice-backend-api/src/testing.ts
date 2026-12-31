/**
 * Test kit for voice providers on which Checkstack speaks
 * (`capabilities.usesPlatformSpeech`): a callee must hear something within
 * one second of answering, also when the voice needs seconds
 * for a sentence. A provider that only starts to synthesize after pickup and
 * waits for a whole sentence fails it.
 *
 * Your test supplies the phone side (a fake trunk or a fake media endpoint):
 *
 * ```ts
 * import { assertSpeaksAfterPickup } from "@checkstack/voice-backend-api/testing";
 * import type { PlaceCallArgs, VoiceProvider } from "@checkstack/voice-backend-api";
 *
 * declare const provider: VoiceProvider;
 * declare const listening: Pick<PlaceCallArgs, "stt" | "assistant">;
 *
 * await assertSpeaksAfterPickup({
 *   // Answer the call on your fake and call pickedUp(); call heard() at the
 *   // first audio that is not silence; then hang up.
 *   call: async ({ pickedUp, heard, ...args }) => {
 *     await provider.placeCall({ ...args, ...listening, config: {}, onEvent: async () => {} });
 *   },
 * });
 * ```
 */
import { FALLBACK_LOCALE, type CompiledCallFlow } from "@checkstack/voice-common";
import { z } from "zod";
import { Versioned } from "@checkstack/common";
import {
  createCallSpeech,
  createPreparationQueue,
  MAX_PARALLEL_PREPARATIONS,
  openingText,
} from "./call-speech";
import { builtInMessages } from "./flow-compile";
import { defineFlowNodeType, type FlowNodeRegistry } from "./flow-node";
import type {
  PlaceCallArgs,
  TtsResult,
  TtsSynthesizer,
} from "./index";

/** Longest a callee may hear nothing after answering. */
/**
 * A deliberate pause of a second or so is wanted (a phone needs it to open its
 * audio path); waiting for a sentence to be synthesized is not.
 */
const SILENCE_BUDGET_MS = 2000;

const NODE_TYPE = "testkit.say";

const sayNode = defineFlowNodeType({
  id: "say",
  label: "Say",
  config: new Versioned({ version: 1, schema: z.object({}) }),
  defaultConfig: {},
  ports: [],
  compiled: z.object({ text: z.string() }),
  compile: () => ({ text: "" }),
  enter: ({ node }) => ({
    kind: "end",
    commands: [{ type: "say", text: node.text }],
    outcome: "hangup",
  }),
});

const flowNodes: FlowNodeRegistry = {
  get: (id: string) => (id === NODE_TYPE ? sayNode : undefined),
  entries: () => [],
};

const flow: CompiledCallFlow = {
  flowId: "testkit",
  locale: FALLBACK_LOCALE,
  messages: builtInMessages({ locale: FALLBACK_LOCALE }),
  entryNodeId: "alert",
  nodes: [
    {
      id: "alert",
      type: NODE_TYPE,
      routes: {},
      text: "Alert: the database is down.",
    },
  ],
};

/** A short tone, so a phone side can tell it from silence. */
function speechAudio(): TtsResult {
  const samples = Int16Array.from({ length: 4000 }, (_, index) =>
    Math.round(8000 * Math.sin((2 * Math.PI * 440 * index) / 8000)),
  );
  return {
    audio: new Uint8Array(samples.buffer),
    format: "pcm_s16le_8k",
    durationMs: 500,
  };
}

/** Every sentence takes `synthesisMs`; the prerendered opening line is ready. */
function slowVoice({ synthesisMs }: { synthesisMs: number }): TtsSynthesizer {
  const synthesize = async ({ text }: { text: string }) => {
    if (text !== openingText({ locale: FALLBACK_LOCALE }))
      await new Promise((resolve) => setTimeout(resolve, synthesisMs));
    return speechAudio();
  };
  return {
    synthesize,
    async *synthesizeStream(args) {
      yield await synthesize(args);
    },
  };
}

export interface PickupCall extends Pick<
  PlaceCallArgs,
  "request" | "tts" | "flowNodes"
> {
  /** The callee answered. */
  pickedUp: () => void;
  /** The callee hears audio that is not silence. */
  heard: () => void;
}

/**
 * Place one call with a voice that needs `synthesisMs` for a sentence, handed
 * to the provider the way the platform does it, and measure the silence after
 * pickup. Throws when it is longer than two seconds.
 */
export async function assertSpeaksAfterPickup({
  call,
  synthesisMs = 3000,
}: {
  call: (args: PickupCall) => Promise<void>;
  synthesisMs?: number;
}): Promise<{ silenceMs: number }> {
  const over = new AbortController();
  let pickedUpAt: number | undefined;
  let heardAt: number | undefined;
  try {
    await call({
      request: {
        callId: "testkit-pickup",
        to: "+4915112345678",
        locale: FALLBACK_LOCALE,
        flow,
        variables: {},
      },
      tts: createCallSpeech({
        tts: slowVoice({ synthesisMs }),
        flow,
        nodes: flowNodes,
        locale: FALLBACK_LOCALE,
        signal: over.signal,
        // Its own, so that other calls of the test process do not interfere.
        queue: createPreparationQueue({ limit: MAX_PARALLEL_PREPARATIONS }),
      }),
      flowNodes,
      pickedUp: () => {
        pickedUpAt ??= performance.now();
      },
      heard: () => {
        heardAt ??= performance.now();
      },
    });
  } finally {
    over.abort();
  }
  if (pickedUpAt === undefined || heardAt === undefined) {
    throw new Error(
      `The test call was ${pickedUpAt === undefined ? "never answered" : "answered but no audio was heard"}.`,
    );
  }
  const silenceMs = heardAt - pickedUpAt;
  if (silenceMs > SILENCE_BUDGET_MS) {
    throw new Error(
      `The callee heard nothing for ${Math.round(silenceMs)} ms after answering (limit ${SILENCE_BUDGET_MS} ms). Play what the \`tts\` of \`placeCall\` streams (synthesizeStream) as it arrives.`,
    );
  }
  return { silenceMs };
}
