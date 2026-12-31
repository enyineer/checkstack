/**
 * The onnxruntime-web session itself. It runs inside `onnx-worker.ts`: a run
 * is one long synchronous block of WebAssembly, which on the main thread stops
 * the whole server (calls in progress included) for as long as a sentence takes.
 */
import path from "node:path";
import type { OnnxRuntime } from "./onnx-runtime";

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
      release: () => session.release(),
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
