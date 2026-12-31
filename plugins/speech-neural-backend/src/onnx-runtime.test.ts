/** The models run on threads of their own: synthesis never blocks the server. */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createWorkerRuntime } from "./onnx-runtime";

const entry = new URL(
  "test-support/blocking-model-worker.ts",
  import.meta.url,
).href;

describe("the worker runtime", () => {
  it("returns the audio while the calling thread stays free", async () => {
    const session = await createWorkerRuntime({ entry }).createSession({
      modelPath: "model.onnx",
      threads: 1,
    });
    let ticks = 0;
    const ticker = setInterval(() => ticks++, 10);
    const wave = await session.run({
      ids: [1, 2, 3],
      style: new Float32Array(1),
      speed: 0.4,
    });
    clearInterval(ticker);
    expect([...wave]).toEqual([1, 2, 3]);
    // A run on this thread would have let none through.
    expect(ticks).toBeGreaterThan(10);
    await session.release?.();
    await expect(
      session.run({ ids: [1], style: new Float32Array(1), speed: 0 }),
    ).rejects.toThrow("ended");
  });

  it("does not keep a finished program running, and is waited for while it speaks", async () => {
    const program = `
      const { createWorkerRuntime } = await import(${JSON.stringify(path.join(import.meta.dir, "onnx-runtime.ts"))});
      const session = await createWorkerRuntime({ entry: ${JSON.stringify(entry)} })
        .createSession({ modelPath: "model.onnx", threads: 1 });
      session.run({ ids: [1, 2], style: new Float32Array(1), speed: 0.2 })
        .then((wave) => console.log("spoken", wave.length));
    `;
    const child = Bun.spawn([process.execPath, "-e", program], {
      stdout: "pipe",
      timeout: 4000,
    });
    expect(await new Response(child.stdout).text()).toBe("spoken 2\n");
    expect(await child.exited).toBe(0);
  });

  it("fails the load with the thread's reason", async () => {
    await expect(
      createWorkerRuntime({ entry }).createSession({
        modelPath: "missing",
        threads: 1,
      }),
    ).rejects.toThrow("no such model");
  });

  it("loads onnxruntime only on the model thread", () => {
    const sources = [...new Glob("*.ts").scanSync({ cwd: import.meta.dir })]
      .filter((file) => !file.endsWith(".test.ts"))
      .map((file) => ({
        file,
        text: readFileSync(path.join(import.meta.dir, file), "utf8"),
      }));
    const importers = (specifier: RegExp) =>
      sources.filter(({ text }) => specifier.test(text)).map((s) => s.file);
    expect(importers(/import\(\s*"onnxruntime-web"/)).toEqual([
      "onnx-session.ts",
    ]);
    expect(importers(/from "\.\/onnx-session"/)).toEqual(["onnx-worker.ts"]);
  });
});
