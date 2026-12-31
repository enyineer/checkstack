/**
 * REAL speech recognition in a Linux container: build `checkstack-tinyasr` from
 * the Dockerfile, install the real `en-ru-uk` and `fr-de` packs through the
 * library's reconciler, speak phrases with the Kokoro voices and recognize them live
 * and as whole recordings.
 *
 * Opt-in (downloads about 600 MB (the natural voices included) and compiles the program the first time):
 * CHECKSTACK_IT=1 CHECKSTACK_E2E_NETWORK=1 bun test scripts/speech-tinyasr.it.test.ts
 *
 * Environment: CHECKSTACK_ROUNDTRIP_PLATFORM, `linux/arm64` (default on Apple
 * silicon) or `linux/amd64` (emulated, slower).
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

describe.skipIf(!enabled)(`TinyASR on real speech (${PLATFORM})`, () => {
  it("installs two packs and understands English and German, live and whole", async () => {
    const work = mkdtempSync(path.join(tmpdir(), "speech-tinyasr-"));
    const tag = `checkstack-tinyasr-build:${PLATFORM.replace("/", "-")}`;
    const build = await sh({
      cmd: [
        "docker",
        "build",
        "--platform",
        PLATFORM,
        "--target",
        "tinyasr-build",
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
    const copied = await sh({
      cmd: [
        "docker",
        "cp",
        `${created}:/tinyasr/bin/checkstack-tinyasr`,
        path.join(work, "checkstack-tinyasr"),
      ],
    });
    await sh({ cmd: ["docker", "rm", created] });
    expect(copied.code, copied.err).toBe(0);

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
        `${work}:/opt/tinyasr:ro`,
        "-e",
        "TINYASR_PATH=/opt/tinyasr/checkstack-tinyasr",
        "-w",
        "/app",
        "oven/bun:1.5.0-alpine",
        "bun",
        "run",
        "scripts/speech-tinyasr-inner.ts",
      ],
    });
    expect(run.code, run.err.slice(-800) + run.out.slice(-400)).toBe(0);
    const line = run.out
      .trim()
      .split("\n")
      .findLast((candidate) => candidate.startsWith("{"))!;
    console.log(`TinyASR on ${PLATFORM}: ${line}`);
    const report = JSON.parse(line) as {
      codes: Record<string, boolean>;
      results: Array<{
        said: string;
        live: string;
        liveMatched: boolean;
        whole: string;
        wholeMatched: boolean;
        liveMs: number;
      }>;
    };
    expect(report.codes).toEqual({ "en-ru-uk": true, "fr-de": true });
    for (const row of report.results) {
      expect({ ...row }).toMatchObject({
        liveMatched: true,
        wholeMatched: true,
      });
    }
  }, 900_000);
});
