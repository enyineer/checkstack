import { describe, expect, it } from "bun:test";
import type { SpeechToTextEngine } from "@checkstack/voice-backend-api";
import {
  createGate,
  createSpeechService,
  NO_SPEECH_ENGINE_REASON,
} from "./speech-service";

const AUDIO = new Uint8Array(1600);
const args = { audio: AUDIO, format: "pcm_s16le_8k" as const, locale: "en" };

function engine(
  overrides: Partial<SpeechToTextEngine> & { id: string },
): SpeechToTextEngine {
  return {
    label: overrides.id,
    checkAvailable: async () => ({ available: true }),
    transcribe: async () => ({ text: "yes", confidence: 0.9 }),
    ...overrides,
  };
}

describe("createSpeechService", () => {
  it("reports no engine as a configuration state, not an error", async () => {
    const service = createSpeechService({ engines: () => [] });
    expect(await service.status()).toEqual({
      available: false,
      engineId: null,
      reason: NO_SPEECH_ENGINE_REASON,
    });
    expect(await service.available()).toBe(false);
    expect(await service.transcribe(args)).toBeUndefined();
  });

  it("reports why the only engine is unavailable (missing binary or model)", async () => {
    const service = createSpeechService({
      engines: () => [
        engine({
          id: "w",
          checkAvailable: async () => ({
            available: false,
            reason: "model missing",
          }),
        }),
      ],
    });
    expect(await service.status()).toEqual({
      available: false,
      engineId: "w",
      reason: "model missing",
    });
    expect(await service.transcribe(args)).toBeUndefined();
  });

  it("uses the highest-precedence available engine and passes the hints", async () => {
    let seenHints: readonly string[] | undefined;
    const service = createSpeechService({
      engines: () => [
        engine({
          id: "low",
          precedence: 0,
          transcribe: async () => ({ text: "low", confidence: 1 }),
        }),
        engine({
          id: "high",
          precedence: 5,
          transcribe: async (a) => {
            seenHints = a.hints;
            return { text: "high", confidence: 1 };
          },
        }),
        engine({
          id: "down",
          precedence: 9,
          checkAvailable: async () => ({ available: false, reason: "x" }),
        }),
      ],
    });
    expect(await service.transcribe({ ...args, hints: ["yes", "no"] })).toEqual(
      { text: "high", confidence: 1 },
    );
    expect(seenHints).toEqual(["yes", "no"]);
  });

  it("never throws: an engine error or a timeout means the answer was not heard", async () => {
    const warnings: string[] = [];
    const failing = createSpeechService({
      warn: (m) => warnings.push(m),
      engines: () => [
        engine({
          id: "f",
          transcribe: async () => Promise.reject(new Error("whisper crashed")),
        }),
      ],
    });
    expect(await failing.transcribe(args)).toBeUndefined();
    expect(warnings[0]).toContain("whisper crashed");

    const slow = createSpeechService({
      timeoutMs: 30,
      engines: () => [
        engine({ id: "s", transcribe: () => new Promise(() => {}) }),
      ],
    });
    expect(await slow.transcribe(args)).toBeUndefined();
  });

  it("honors the step's own time budget, never beyond the ceiling", async () => {
    // A step asking for 40 ms gives up long before the default budget.
    const started = Date.now();
    const service = createSpeechService({
      engines: () => [
        engine({ id: "s", transcribe: () => new Promise(() => {}) }),
      ],
    });
    expect(
      await service.transcribe({ ...args, timeoutMs: 40 }),
    ).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(2000);
    // A fast answer inside a generous budget is returned.
    expect(
      await createSpeechService({
        engines: () => [engine({ id: "f" })],
      }).transcribe({ ...args, timeoutMs: 5000 }),
    ).toEqual({ text: "yes", confidence: 0.9 });
  });

  it("bounds concurrency and refuses work beyond the queue", async () => {
    let running = 0;
    let peak = 0;
    const releases: Array<() => void> = [];
    const service = createSpeechService({
      maxConcurrent: 2,
      maxQueued: 1,
      engines: () => [
        engine({
          id: "c",
          transcribe: async () => {
            running += 1;
            peak = Math.max(peak, running);
            await new Promise<void>((resolve) => releases.push(resolve));
            running -= 1;
            return { text: "ok", confidence: 1 };
          },
        }),
      ],
    });
    const calls = [1, 2, 3, 4].map(() => service.transcribe(args));
    await Bun.sleep(30);
    expect(peak).toBe(2);
    // The fourth call found two running and one queued: refused at once.
    expect(await calls[3]).toBeUndefined();
    while (releases.length > 0 || running > 0) {
      releases.shift()?.();
      await Bun.sleep(5);
    }
    expect(await calls[0]).toEqual({ text: "ok", confidence: 1 });
    expect(await calls[2]).toEqual({ text: "ok", confidence: 1 });
    expect(peak).toBe(2);
  });
});

describe("createGate", () => {
  it("hands a finished task's slot to the next waiter", async () => {
    const gate = createGate({ limit: 1, queue: 2 });
    const order: number[] = [];
    await Promise.all(
      [1, 2, 3].map((n) =>
        gate.run(async () => {
          await Bun.sleep(5);
          order.push(n);
        }),
      ),
    );
    expect(order).toEqual([1, 2, 3]);
    expect(gate.active).toBe(0);
  });
});

describe("createSpeechService and the language of a call", () => {
  const english = engine({ id: "english", precedence: 20, locales: ["en"] });
  const many = engine({
    id: "many",
    locales: ["en", "de"],
    transcribe: async () => ({ text: "ja", confidence: 0.9 }),
  });

  it("asks only an engine that understands it, whatever its precedence", async () => {
    const service = createSpeechService({ engines: () => [english, many] });
    expect(await service.transcribe({ ...args, locale: "de" })).toMatchObject({
      text: "ja",
    });
    expect(await service.status({ locale: "de" })).toMatchObject({
      available: true,
      engineId: "many",
    });
  });

  it("follows what the installed model understands, not what the engine could", async () => {
    const service = createSpeechService({
      engines: () => [
        engine({
          id: "w",
          locales: ["en", "de"],
          understands: async ({ locale }) => locale === "en",
        }),
      ],
    });
    expect(await service.transcribe({ ...args, locale: "de" })).toBeUndefined();
    const status = await service.status({ locale: "de" });
    expect(status).toMatchObject({ available: false });
    expect(JSON.stringify(status)).toContain("German");
    expect(await service.status({ locale: "en" })).toMatchObject({
      available: true,
    });
  });
});

describe("live recognition", () => {
  const piece = (value: number) => new Uint8Array([value, value]);
  const opened = { format: args.format, locale: "en" };

  /** A streaming engine that records what it got; `fail` breaks it at a step. */
  function streaming({ fail }: { fail?: "open" | "push" | "finish" } = {}) {
    const seen = { pushed: [] as number[], whole: [] as number[], aborted: 0 };
    const stt = engine({
      id: "live",
      transcribe: async ({ audio }) => {
        seen.whole = [...audio];
        return { text: "from the recording", confidence: 1 };
      },
      openStream: async () => {
        if (fail === "open") throw new Error("no process");
        return {
          push: ({ audio }) => {
            if (fail === "push" && seen.pushed.length > 0)
              throw new Error("the process died");
            seen.pushed.push(...audio);
          },
          finish: async () => {
            if (fail === "finish") throw new Error("the process died");
            return { text: "live", confidence: 1 };
          },
          abort: () => void (seen.aborted += 1),
        };
      },
    });
    return { seen, service: createSpeechService({ engines: () => [stt] }) };
  }

  it("streams all audio, also what arrived before the stream was open", async () => {
    const { seen, service } = streaming();
    const stream = service.openStream(opened);
    stream.push({ audio: piece(1) });
    stream.push({ audio: piece(2) });
    expect((await stream.finish())?.text).toBe("live");
    expect(seen.pushed).toEqual([1, 1, 2, 2]);
    expect(seen.whole).toEqual([]);
  });

  for (const fail of ["open", "push", "finish"] as const) {
    it(`falls back to the whole recording when the stream fails at ${fail}`, async () => {
      const { seen, service } = streaming({ fail });
      const stream = service.openStream(opened);
      stream.push({ audio: piece(1) });
      await Bun.sleep(1);
      stream.push({ audio: piece(2) });
      stream.push({ audio: piece(3) });
      expect((await stream.finish())?.text).toBe("from the recording");
      expect(seen.whole).toEqual([1, 1, 2, 2, 3, 3]);
    });
  }

  it("records and transcribes with an engine that cannot stream", async () => {
    let whole = 0;
    const service = createSpeechService({
      engines: () => [
        engine({
          id: "batch",
          transcribe: async ({ audio }) => {
            whole = audio.length;
            return { text: "batch", confidence: 1 };
          },
        }),
      ],
    });
    const stream = service.openStream(opened);
    stream.push({ audio: piece(1) });
    expect((await stream.finish())?.text).toBe("batch");
    expect(whole).toBe(2);
  });

  it("aborting frees the engine's stream and transcribes nothing", async () => {
    const { seen, service } = streaming();
    const stream = service.openStream(opened);
    stream.push({ audio: piece(1) });
    await Bun.sleep(1);
    stream.abort();
    stream.abort();
    expect(seen.aborted).toBe(1);
    expect(await stream.finish()).toBeUndefined();
  });

  it("asks only the engines of the language when one is given, every engine otherwise", async () => {
    const service = createSpeechService({
      engines: () => [engine({ id: "german", locales: ["de"] })],
    });
    expect(await service.available()).toBe(true);
    expect(await service.available({ locale: "de" })).toBe(true);
    expect(await service.available({ locale: "en" })).toBe(false);
  });
});
