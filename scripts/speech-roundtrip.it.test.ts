/**
 * REAL round trip in a Linux container: install the recommended voice
 * (Kokoro, from the neural voice plugin) and a whisper model through the
 * library's reconciler (real downloads, pinned checksums, no root), speak three
 * phrases through the platform's streaming synthesis, transcribe them back
 * with whisper-cli and assert the transcripts. Prints time to first audio and
 * the real-time factor with 4 and with 2 model threads. Runs the same code
 * path the app uses, on musl (Alpine), the platform of the production image.
 *
 * Opt-in (downloads about 100 MB and builds whisper-cli from source the first
 * time): CHECKSTACK_IT=1 CHECKSTACK_E2E_NETWORK=1 bun test scripts/speech-roundtrip.it.test.ts
 *
 * Environment:
 * - CHECKSTACK_ROUNDTRIP_PLATFORM: `linux/arm64` (default on Apple silicon) or
 *   `linux/amd64` (emulated, slower).
 * - CHECKSTACK_WHISPER_CLI: a prebuilt whisper-cli (inside its folder of libraries) for that platform; otherwise
 *   the Dockerfile's `whisper-build` stage is built (and cached by Docker).
 */
import { describe, expect, it } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const enabled =
  process.env.CHECKSTACK_IT === "1" &&
  process.env.CHECKSTACK_E2E_NETWORK === "1";
const ROOT = path.join(import.meta.dir, "..");
const PLATFORM =
  process.env.CHECKSTACK_ROUNDTRIP_PLATFORM ??
  (process.arch === "arm64" ? "linux/arm64" : "linux/amd64");

async function sh({
  cmd,
}: {
  cmd: string[];
}): Promise<{ code: number; out: string; err: string }> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, out, err };
}

describe.skipIf(!enabled)(`speech round trip (${PLATFORM})`, () => {
  it("installs Flite and a whisper model with the reconciler, speaks and understands the phrase", async () => {
    const work = mkdtempSync(path.join(tmpdir(), "speech-roundtrip-"));
    let cli = process.env.CHECKSTACK_WHISPER_CLI;
    if (!cli) {
      const tag = `checkstack-whisper-build:${PLATFORM.replace("/", "-")}`;
      const build = await sh({
        cmd: [
          "docker",
          "build",
          "--platform",
          PLATFORM,
          "--target",
          "whisper-build",
          "-t",
          tag,
          "-f",
          path.join(ROOT, "Dockerfile"),
          ROOT,
        ],
      });
      expect(build.code, build.err.slice(-500)).toBe(0);
      const created = (
        await sh({ cmd: ["docker", "create", "--platform", PLATFORM, tag] })
      ).out.trim();
      // The program, libwhisper, libggml and the CPU backend libraries live in one folder.
      const copied = await sh({
        cmd: [
          "docker",
          "cp",
          `${created}:/whisper`,
          path.join(work, "whisper"),
        ],
      });
      cli = path.join(work, "whisper", "whisper-cli");
      await sh({ cmd: ["docker", "rm", created] });
      expect(copied.code, copied.err).toBe(0);
    }
    const started = Date.now();
    const run = await sh({
      cmd: [
        "docker",
        "run",
        "--rm",
        "--platform",
        PLATFORM,
        "-v",
        `${ROOT}:/app:ro`,
        "-v",
        `${path.dirname(cli)}:/usr/local/lib/whisper:ro`,
        "-e",
        "WHISPER_CLI_PATH=/usr/local/lib/whisper/whisper-cli",
        "-e",
        "VOICE_DIR=/tmp/data/voice",
        "-w",
        "/app",
        "oven/bun:1.5.0-alpine",
        "sh",
        "-c",
        "THREADS=4 TRANSCRIBE=1 bun run scripts/speech-roundtrip-inner.ts && THREADS=2 bun run scripts/speech-roundtrip-inner.ts",
      ],
    });
    expect(run.code, run.err.slice(-800) + run.out.slice(-400)).toBe(0);
    const lines = run.out
      .trim()
      .split("\n")
      .filter((line) => line.startsWith("{"));
    expect(lines.length).toBe(2);
    type Row = {
      phrase: number;
      ttfaMs: number;
      totalMs: number;
      audioMs: number;
      rtf: number;
      chunks: number;
      transcript?: string;
      matched?: boolean;
    };
    const runs = lines.map(
      (line) =>
        JSON.parse(line) as {
          threads: number;
          results: Row[];
          rssMb: number;
          peakRssMb: number;
          timings: Record<string, number>;
        },
    );
    for (const result of runs)
      console.log(
        `kokoro round trip on ${PLATFORM}, ${result.threads} thread(s): ${JSON.stringify(result)}`,
      );
    console.log(`total ${Date.now() - started} ms`);
    // What was heard (4 threads): every key word of every phrase came back.
    for (const row of runs[0]!.results) {
      expect({
        phrase: row.phrase,
        transcript: row.transcript,
        matched: row.matched,
      }).toMatchObject({ matched: true });
    }
    // The first words start well before the whole prompt is spoken.
    for (const row of runs[0]!.results.filter(
      (candidate) => candidate.chunks > 2,
    )) {
      expect(row.ttfaMs).toBeLessThan(row.totalMs * 0.5);
    }
  }, 900_000);
});
