import { readFile } from "node:fs/promises";
import { describe, expect, it } from "bun:test";
import {
  pcm16ToBytes,
  type SpeechProgram,
} from "@checkstack/voice-backend-api";
import {
  createFliteEngine,
  FLITE_MISSING_REASON,
  type FliteRuntime,
} from "./flite-engine";

function wavOf({
  seconds,
  rate,
}: {
  seconds: number;
  rate: number;
}): Uint8Array {
  const data = pcm16ToBytes({
    samples: new Int16Array(Math.floor(seconds * rate)).fill(500),
  });
  const out = new Uint8Array(44 + data.length);
  const view = new DataView(out.buffer);
  const write = (offset: number, text: string) =>
    [...text].forEach((c, i) => (out[offset + i] = c.codePointAt(0)!));
  write(0, "RIFF");
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, data.length, true);
  out.set(data, 44);
  return out;
}

const PROGRAM: SpeechProgram = {
  command: "/lib/flite/usr/bin/flite",
  env: { LD_LIBRARY_PATH: "/lib/flite/usr/lib" },
};

type Call = { command: string; args: string[]; env: Record<string, string> };

/** A runtime whose "flite" writes a WAV to the path after `-o`. */
function runtime({
  exitCode = 0,
  stderr = "",
}: { exitCode?: number; stderr?: string } = {}): FliteRuntime & {
  calls: Call[];
} {
  const calls: Call[] = [];
  return {
    calls,
    run: async ({ command, args, env }) => {
      calls.push({ command, args, env });
      await Bun.write(
        args[args.indexOf("-o") + 1]!,
        wavOf({ seconds: 1, rate: 16_000 }),
      );
      return { stdout: new Uint8Array(), stderr, exitCode };
    },
  };
}

describe("flite engine", () => {
  it("is part of the library entry, English only, with the old precedence", () => {
    const engine = createFliteEngine({ program: async () => PROGRAM });
    expect(engine).toMatchObject({
      id: "flite",
      label: "Flite",
      precedence: 5,
      libraryEntryId: "flite",
      locales: ["en"],
    });
  });

  it("is unavailable with the install hint while the program is not installed", async () => {
    const engine = createFliteEngine({
      program: async () => undefined,
      runtime: runtime(),
    });
    expect(await engine.checkAvailable()).toEqual({
      available: false,
      reason: FLITE_MISSING_REASON,
    });
    await expect(
      engine.synthesize({ text: "hi", locale: "en" }),
    ).rejects.toThrow("Flite is not installed");
  });

  it("is available once the program resolves", async () => {
    expect(
      await createFliteEngine({
        program: async () => PROGRAM,
      }).checkAvailable(),
    ).toEqual({ available: true });
  });

  it("runs the program with its own env, text after -t (a leading dash is text) and returns 8 kHz PCM", async () => {
    const rt = runtime();
    const result = await createFliteEngine({
      program: async () => PROGRAM,
      runtime: rt,
    }).synthesize({ text: "-rf Hello", locale: "en-US" });
    const call = rt.calls[0]!;
    expect(call.command).toBe(PROGRAM.command);
    expect(call.env).toEqual(PROGRAM.env);
    expect(call.args.slice(0, 4)).toEqual([
      "-voice",
      "kal16",
      "-t",
      "-rf Hello",
    ]);
    expect(call.args[4]).toBe("-o");
    expect(result.format).toBe("pcm_s16le_8k");
    expect(result.durationMs).toBe(1000);
    expect(result.audio.byteLength).toBe(8000 * 2);
  });

  it("removes its temporary directory", async () => {
    const rt = runtime();
    await createFliteEngine({
      program: async () => PROGRAM,
      runtime: rt,
    }).synthesize({ text: "hi", locale: "en" });
    await expect(readFile(rt.calls[0]!.args[5]!)).rejects.toThrow();
  });

  it("refuses a non-English locale without running anything", async () => {
    const rt = runtime();
    await expect(
      createFliteEngine({
        program: async () => PROGRAM,
        runtime: rt,
      }).synthesize({ text: "hi", locale: "de" }),
    ).rejects.toThrow("English only");
    expect(rt.calls).toHaveLength(0);
  });

  it("fails with the process message when flite exits non-zero", async () => {
    const engine = createFliteEngine({
      program: async () => PROGRAM,
      runtime: runtime({ exitCode: 2, stderr: "no voice" }),
    });
    await expect(
      engine.synthesize({ text: "hi", locale: "en" }),
    ).rejects.toThrow("no voice");
  });
});

describe("flite speed", () => {
  it("stretches the duration by the inverse of the speed, only when it is not normal", async () => {
    const rt = runtime();
    const engine = createFliteEngine({
      program: async () => PROGRAM,
      runtime: rt,
    });
    expect(engine.speedRange).toEqual({ min: 0.7, max: 1.3 });
    await engine.synthesize({ text: "hi", locale: "en" });
    await engine.synthesize({ text: "hi", locale: "en", speed: 0.8 });
    expect(rt.calls[0]!.args).not.toContain("--setf");
    const slow = rt.calls[1]!.args;
    expect(slow[slow.indexOf("--setf") + 1]).toBe("duration_stretch=1.25");
  });
});
