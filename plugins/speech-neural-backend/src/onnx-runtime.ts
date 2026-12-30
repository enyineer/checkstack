import path from "node:path";
import { effectiveCpuCount } from "@checkstack/voice-backend-api";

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
}

export interface PiperSession {
  /** Run a Piper (VITS) model: phoneme ids and [noise, length, noise width] in, mono float audio out. */
  run(args: {
    ids: readonly number[];
    scales: readonly [number, number, number];
  }): Promise<Float32Array>;
}

export interface PiperRuntime {
  createSession(args: {
    modelPath: string;
    threads: number;
  }): Promise<PiperSession>;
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

let configuredThreads: number | undefined;

async function openSession({
  modelPath,
  threads,
}: {
  modelPath: string;
  threads: number;
}) {
  const ort = await import("onnxruntime-web");
  // The thread count is process-global in onnxruntime-web: the first session fixes it.
  if (configuredThreads === undefined) {
    configuredThreads = threads;
    ort.env.wasm.numThreads = threads;
    ort.env.wasm.simd = true;
    const dist = path.join(
      path.dirname(
        Bun.resolveSync("onnxruntime-web/package.json", import.meta.dir),
      ),
      "dist",
    );
    ort.env.wasm.wasmPaths = {
      mjs: Bun.pathToFileURL(path.join(dist, "ort-wasm-simd-threaded.mjs"))
        .href,
      wasm: Bun.pathToFileURL(path.join(dist, "ort-wasm-simd-threaded.wasm"))
        .href,
    };
  }
  const session = await ort.InferenceSession.create(
    new Uint8Array(await Bun.file(modelPath).arrayBuffer()),
    {
      executionProviders: ["wasm"],
      enableCpuMemArena: false,
      enableMemPattern: false,
      graphOptimizationLevel: "all",
    },
  );
  return { ort, session };
}

function waveformOf({ output }: { output: Record<string, { data: unknown }> }) {
  const waveform = output.waveform ?? Object.values(output)[0];
  if (!waveform) throw new Error("The speech model returned no audio");
  return Float32Array.from(waveform.data as Float32Array);
}

export const onnxWebRuntime: OnnxRuntime = {
  async createSession(args) {
    const { ort, session } = await openSession(args);
    return {
      async run({ ids, style, speed }) {
        const output = await session.run({
          input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [
            1,
            ids.length,
          ]),
          style: new ort.Tensor("float32", style, [1, style.length]),
          speed: new ort.Tensor("float32", new Float32Array([speed]), [1]),
        });
        return waveformOf({ output });
      },
    };
  },
};

export const piperWebRuntime: PiperRuntime = {
  async createSession(args) {
    const { ort, session } = await openSession(args);
    return {
      async run({ ids, scales }) {
        const output = await session.run({
          input: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [
            1,
            ids.length,
          ]),
          input_lengths: new ort.Tensor(
            "int64",
            BigInt64Array.from([BigInt(ids.length)]),
            [1],
          ),
          scales: new ort.Tensor("float32", Float32Array.from(scales), [3]),
        });
        return waveformOf({ output });
      },
    };
  },
};
