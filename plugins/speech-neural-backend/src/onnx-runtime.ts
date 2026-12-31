import { effectiveCpuCount } from "@checkstack/voice-backend-api";
import type { FromModel, ToModel } from "./onnx-protocol";

/**
 * The slice of onnxruntime-web the TTS engines use, behind a seam so tests run
 * with a tiny fake model. Production runs the WebAssembly build: the native
 * `onnxruntime-node` binary does not load on musl (the Alpine image).
 */
export interface TtsSession {
  /** Run the model: token ids and style vector in, mono float audio out. */
  run(args: {
    ids: readonly number[];
    style: Float32Array;
    speed: number;
  }): Promise<Float32Array>;
  /** True once the model is gone (its thread died): load it again. */
  hasEnded?(): boolean;
  /** Free the model. The session cannot run afterwards. */
  release?(): Promise<void>;
}

export interface OnnxRuntime {
  createSession(args: {
    modelPath: string;
    threads: number;
  }): Promise<TtsSession>;
}

/** Threads the model may use: `CHECKSTACK_VOICE_TTS_THREADS`, else min(4, CPUs this pod may use). */
export function ttsThreads({
  env = process.env,
}: { env?: Record<string, string | undefined> } = {}): number {
  const configured = Number(env.CHECKSTACK_VOICE_TTS_THREADS);
  if (Number.isInteger(configured) && configured >= 1 && configured <= 64)
    return configured;
  return Math.max(1, Math.min(4, effectiveCpuCount()));
}

/** Bun's workers can be told whether they keep the process alive; the DOM type does not know. */
function keepsProcess({ worker, busy }: { worker: Worker; busy: boolean }) {
  if (busy && "ref" in worker && typeof worker.ref === "function") worker.ref();
  if (!busy && "unref" in worker && typeof worker.unref === "function")
    worker.unref();
}

/**
 * A runtime whose models each run on a thread of their own, so synthesis never
 * blocks the server. Releasing a session ends its thread, which also gives its
 * memory back to the system.
 */
export function createWorkerRuntime({
  entry = new URL("onnx-worker.ts", import.meta.url).href,
}: { entry?: string } = {}): OnnxRuntime {
  return {
    async createSession({ modelPath, threads }) {
      const worker = new Worker(entry, { type: "module" });
      const waiting = new Map<
        number,
        PromiseWithResolvers<Float32Array | undefined>
      >();
      let requests = 0;
      let broken: Error | undefined;
      const fail = (error: Error) => {
        broken = error;
        for (const request of waiting.values()) request.reject(error);
        waiting.clear();
        keepsProcess({ worker, busy: false });
      };
      worker.addEventListener("message", (event: MessageEvent<FromModel>) => {
        const message = event.data;
        const request = waiting.get(message.id);
        waiting.delete(message.id);
        // An idle model never keeps the process from ending.
        if (waiting.size === 0) keepsProcess({ worker, busy: false });
        if (message.type === "done") request?.resolve(message.wave);
        else request?.reject(new Error(message.message));
      });
      worker.addEventListener("error", (event) => {
        event.preventDefault();
        fail(new Error(`The speech model thread failed: ${event.message}`));
      });
      worker.addEventListener("close", () =>
        fail(new Error("The speech model thread ended")),
      );
      const ask = (message: ToModel) => {
        if (broken) return Promise.reject(broken);
        const request = Promise.withResolvers<Float32Array | undefined>();
        waiting.set(message.id, request);
        keepsProcess({ worker, busy: true });
        worker.postMessage(message);
        return request.promise;
      };
      try {
        await ask({ type: "load", id: ++requests, modelPath, threads });
      } catch (error) {
        worker.terminate();
        throw error;
      }
      return {
        async run({ ids, style, speed }) {
          const wave = await ask({
            type: "run",
            id: ++requests,
            ids,
            style,
            speed,
          });
          if (!wave) throw new Error("The speech model returned no audio");
          return wave;
        },
        hasEnded: () => broken !== undefined,
        async release() {
          worker.terminate();
        },
      };
    },
  };
}
