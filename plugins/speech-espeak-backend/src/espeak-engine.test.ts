import { describe, expect, it } from "bun:test";
import {
  pcm16ToBytes,
  type SpeechProgram,
} from "@checkstack/voice-backend-api";
import {
  createEspeakEngine,
  espeakVoiceFor,
  ESPEAK_MISSING_REASON,
  type EspeakRuntime,
} from "./espeak-engine";

function wavOf({
  seconds,
  rate,
}: {
  seconds: number;
  rate: number;
}): Uint8Array {
  const samples = new Int16Array(Math.floor(seconds * rate)).fill(500);
  const data = pcm16ToBytes({ samples });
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

const INSTALLED: SpeechProgram = {
  command: "/lib/espeak/usr/bin/espeak-ng",
  env: {
    LD_LIBRARY_PATH: "/lib/espeak/usr/lib",
    ESPEAK_DATA_PATH: "/lib/espeak/usr/share/espeak-ng-data",
  },
};

type Call = {
  command: string;
  args: string[];
  env: Record<string, string> | undefined;
};

function runtime(
  overrides: Partial<EspeakRuntime> = {},
): EspeakRuntime & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    run: async ({ command, args, env }) => {
      calls.push({ command, args, env });
      return {
        stdout: wavOf({ seconds: 1, rate: 22_050 }),
        stderr: "",
        exitCode: 0,
      };
    },
    ...overrides,
  };
}

function engineOf({
  installed = true,
  system,
  rt = runtime(),
}: { installed?: boolean; system?: string; rt?: EspeakRuntime } = {}) {
  return createEspeakEngine({
    program: async () => (installed ? INSTALLED : undefined),
    systemBinary: () => system,
    runtime: rt,
  });
}

describe("espeak engine", () => {
  it("belongs to the espeak-ng library entry", () => {
    expect(engineOf()).toMatchObject({
      id: "espeak-ng",
      label: "eSpeak NG",
      precedence: 0,
      libraryEntryId: "espeak-ng",
    });
  });

  it("reports a clear configuration error instead of crashing when nothing is installed or on the system", async () => {
    const engine = engineOf({ installed: false });
    expect(await engine.checkAvailable()).toEqual({
      available: false,
      reason: ESPEAK_MISSING_REASON,
    });
    await expect(
      engine.synthesize({ text: "hi", locale: "en" }),
    ).rejects.toThrow("eSpeak NG is not installed");
  });

  it("is available when the library program is installed or a system binary exists", async () => {
    expect(await engineOf().checkAvailable()).toEqual({ available: true });
    expect(
      await engineOf({
        installed: false,
        system: "/usr/bin/espeak-ng",
      }).checkAvailable(),
    ).toEqual({ available: true });
  });

  it("runs the installed program with its own environment, without a shell, text after --, and returns 8 kHz PCM", async () => {
    const rt = runtime();
    const result = await engineOf({ rt }).synthesize({
      text: "-rf Hello",
      locale: "en",
    });
    expect(rt.calls[0]).toEqual({
      command: INSTALLED.command,
      args: ["-v", "en-us", "-s", "150", "--stdout", "--", "-rf Hello"],
      env: INSTALLED.env,
    });
    expect(result.format).toBe("pcm_s16le_8k");
    expect(result.durationMs).toBe(1000);
    expect(result.audio.byteLength).toBe(8000 * 2);
  });

  it("prefers the installed program over a system binary", async () => {
    const rt = runtime();
    await engineOf({ rt, system: "/usr/bin/espeak-ng" }).synthesize({
      text: "hi",
      locale: "en",
    });
    expect(rt.calls[0]!.command).toBe(INSTALLED.command);
  });

  it("runs a system binary with the default environment (no env of the library program)", async () => {
    const rt = runtime();
    await engineOf({
      installed: false,
      system: "/usr/bin/espeak-ng",
      rt,
    }).synthesize({ text: "hi", locale: "de-AT" });
    expect(rt.calls[0]).toEqual({
      command: "/usr/bin/espeak-ng",
      args: ["-v", "de-at", "-s", "150", "--stdout", "--", "hi"],
      env: undefined,
    });
  });

  it("fails with the engine's message when espeak-ng exits non-zero", async () => {
    const rt = runtime({
      run: async () => ({
        stdout: new Uint8Array(),
        stderr: "bad voice",
        exitCode: 1,
      }),
    });
    await expect(
      engineOf({ rt }).synthesize({ text: "hi", locale: "en" }),
    ).rejects.toThrow("bad voice");
  });

  it("rejects text with nothing to say before running anything", async () => {
    const rt = runtime();
    await expect(
      engineOf({ rt }).synthesize({ text: " \n ", locale: "en" }),
    ).rejects.toThrow("nothing to say");
    expect(rt.calls).toHaveLength(0);
  });

  it("maps locales to voices and rejects ones that could carry flags", () => {
    expect(espeakVoiceFor({ locale: "en" })).toBe("en-us");
    expect(espeakVoiceFor({ locale: "de-AT" })).toBe("de-at");
    expect(espeakVoiceFor({ locale: "en", voice: "en+f3" })).toBe("en+f3");
    expect(() => espeakVoiceFor({ locale: "--stdout" })).toThrow(
      "Invalid locale",
    );
    expect(() => espeakVoiceFor({ locale: "en", voice: "a b" })).toThrow(
      "Invalid voice",
    );
  });
});

describe("espeak speed", () => {
  it("sets the words per minute, 150 at the normal speed", async () => {
    const rt = runtime();
    const engine = engineOf({ rt });
    expect(engine.speedRange).toEqual({ min: 0.7, max: 1.3 });
    await engine.synthesize({ text: "hi", locale: "en" });
    await engine.synthesize({ text: "hi", locale: "en", speed: 0.8 });
    expect(rt.calls.map(({ args }) => args[args.indexOf("-s") + 1])).toEqual([
      "150",
      "120",
    ]);
  });
});
