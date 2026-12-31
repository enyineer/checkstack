import { afterEach, describe, expect, it } from "bun:test";
import type { TtsEngine, TtsResult } from "@checkstack/voice-backend-api";
import type { ClipStore } from "./tts/clip-store";
import { createEngineRegistry } from "./engine-registry";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import {
  concatResults,
  createTtsService,
  NO_ENGINE_REASON,
} from "./tts-service";

function memoryCache() {
  const store = new Map<string, unknown>();
  return {
    store,
    wrap: async <T>({
      key,
      loader,
    }: {
      key: string;
      loader: () => Promise<T>;
    }): Promise<T> => {
      if (store.has(key)) return store.get(key) as T;
      const value = await loader();
      store.set(key, value);
      return value;
    },
  };
}

function engine({
  id,
  precedence = 0,
  available = true,
  ...rest
}: { id: string; precedence?: number; available?: boolean } & Partial<
  Pick<TtsEngine, "locales" | "voices" | "outputFormats">
>) {
  let calls = 0;
  const e: TtsEngine & { calls: () => number } = {
    id,
    libraryEntryId: `entry-${id}`,
    label: id,
    precedence,
    ...rest,
    calls: () => calls,
    checkAvailable: async () =>
      available
        ? { available: true }
        : { available: false, reason: `${id} is missing` },
    synthesize: async ({ text }) => {
      calls++;
      return {
        audio: new Uint8Array([1, 2, text.length]),
        format: "pcm_s16le_8k",
        durationMs: 10,
      };
    },
  };
  return e;
}

describe("tts service", () => {
  it("serves a repeated prompt from the shared cache", async () => {
    const e = engine({ id: "a" });
    const cache = memoryCache();
    const tts = createTtsService({ engines: () => [e], cache });
    const first = await tts.synthesize({ text: "hello", locale: "en" });
    const second = await tts.synthesize({ text: "hello", locale: "en" });
    expect(e.calls()).toBe(1);
    expect([...second.audio]).toEqual([...first.audio]);
    expect(second.format).toBe("pcm_s16le_8k");
  });

  it("keys the cache on text, locale and voice", async () => {
    const e = engine({ id: "a" });
    const tts = createTtsService({ engines: () => [e], cache: memoryCache() });
    await tts.synthesize({ text: "hello", locale: "en" });
    await tts.synthesize({ text: "hello", locale: "de" });
    await tts.synthesize({ text: "hello", locale: "en", voice: "f3" });
    await tts.synthesize({ text: "bye", locale: "en" });
    expect(e.calls()).toBe(4);
  });

  it("prefers the highest-precedence engine that is available", async () => {
    const low = engine({ id: "low", precedence: 0 });
    const high = engine({ id: "high", precedence: 5 });
    const down = engine({ id: "down", precedence: 9, available: false });
    const tts = createTtsService({
      engines: () => [low, down, high],
      cache: memoryCache(),
    });
    await tts.synthesize({ text: "x", locale: "en" });
    expect(high.calls()).toBe(1);
    expect(low.calls()).toBe(0);
    expect(await tts.status()).toEqual({ available: true, engineId: "high" });
  });

  it("prefers the engine of the library entry the administrator chose, among the available ones", async () => {
    const low = engine({ id: "low", precedence: 0 });
    const high = engine({ id: "high", precedence: 5 });
    const tts = createTtsService({
      engines: () => [low, high],
      cache: memoryCache(),
      preferred: async () => "entry-low",
    });
    await tts.synthesize({ text: "x", locale: "en" });
    expect(low.calls()).toBe(1);
    expect(high.calls()).toBe(0);
    expect(await tts.status()).toEqual({ available: true, engineId: "low" });
    // The chosen entry's engine is down: the next available engine speaks.
    const down = engine({ id: "low", available: false });
    const fallback = createTtsService({
      engines: () => [down, high],
      cache: memoryCache(),
      preferred: async () => "entry-low",
    });
    expect(await fallback.status()).toEqual({
      available: true,
      engineId: "high",
    });
  });

  it("ranks an engine that speaks the call's language before one that does not, whatever the precedence", async () => {
    const german = engine({ id: "german", precedence: 0, locales: ["de"] });
    const english = engine({ id: "english", precedence: 9, locales: ["en"] });
    const any = engine({ id: "any", precedence: -1 });
    const tts = createTtsService({
      engines: () => [english, german, any],
      cache: memoryCache(),
    });
    await tts.synthesize({ text: "Hallo", locale: "de-DE" });
    expect(german.calls()).toBe(1);
    expect(english.calls()).toBe(0);
    // No engine declares the language but one is unrestricted: it speaks before the one that excludes it.
    await tts.synthesize({ text: "Bonjour", locale: "fr" });
    expect(any.calls()).toBe(1);
    expect(english.calls()).toBe(0);
    // When nothing speaks the language at all, the engines are still tried (best effort).
    const onlyEnglish = createTtsService({
      engines: () => [english],
      cache: memoryCache(),
    });
    await onlyEnglish.synthesize({ text: "Bonjour", locale: "fr" });
    expect(english.calls()).toBe(1);
  });

  it("refuses a voice an engine that declares its voices does not have, before the engine runs", async () => {
    const declared = engine({
      id: "voiced",
      voices: [{ id: "low", label: "Low" }] as never,
    });
    const tts = createTtsService({
      engines: () => [declared],
      cache: memoryCache(),
    });
    await expect(
      tts.synthesize({ text: "x", locale: "en", voice: "nobody" }),
    ).rejects.toThrow('has no voice "nobody"');
    expect(declared.calls()).toBe(0);
    await tts.synthesize({ text: "x", locale: "en", voice: "low" });
    expect(declared.calls()).toBe(1);
    // An engine that declares no voices accepts whatever it is given.
    const open = engine({ id: "open" });
    await createTtsService({
      engines: () => [open],
      cache: memoryCache(),
    }).synthesize({ text: "x", locale: "en", voice: "any" });
    expect(open.calls()).toBe(1);
  });

  it("refuses audio in a format the engine did not declare", async () => {
    const liar = engine({ id: "liar" });
    liar.synthesize = async () => ({
      audio: new Uint8Array(1),
      format: "mulaw_8k" as never,
      durationMs: 1,
    });
    const tts = createTtsService({
      engines: () => [liar],
      cache: memoryCache(),
    });
    await expect(tts.synthesize({ text: "x", locale: "en" })).rejects.toThrow(
      "does not declare",
    );
    const honest = engine({
      id: "honest",
      outputFormats: ["mulaw_8k" as never],
    });
    honest.synthesize = async () => ({
      audio: new Uint8Array(1),
      format: "mulaw_8k" as never,
      durationMs: 1,
    });
    await expect(
      createTtsService({
        engines: () => [honest],
        cache: memoryCache(),
      }).synthesize({ text: "x", locale: "en" }),
    ).resolves.toMatchObject({ format: "mulaw_8k" });
  });

  it("reports the configuration error when no engine can run", async () => {
    const tts = createTtsService({
      engines: () => [engine({ id: "a", available: false })],
      cache: memoryCache(),
    });
    expect(await tts.status()).toEqual({
      available: false,
      engineId: "a",
      reason: "a is missing",
    });
    await expect(tts.synthesize({ text: "x", locale: "en" })).rejects.toThrow(
      "a is missing",
    );
    const none = createTtsService({ engines: () => [], cache: memoryCache() });
    expect(await none.status()).toEqual({
      available: false,
      engineId: null,
      reason: NO_ENGINE_REASON,
    });
  });
});

/** A model-like engine: each chunk takes `delayMs`; records the order the chunks were requested in. */
function chunkedEngine({
  delayMs = 0,
  id = "model",
}: { delayMs?: number; id?: string } = {}) {
  const requested: Array<{ text: string; voice?: string }> = [];
  const finished: string[] = [];
  const e: TtsEngine & {
    requested: typeof requested;
    finished: typeof finished;
  } = {
    id,
    libraryEntryId: `entry-${id}`,
    label: id,
    precedence: 10,
    chunked: true,
    requested,
    finished,
    checkAvailable: async () => ({ available: true }),
    synthesize: async ({ text, voice }) => {
      requested.push({ text, voice });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      finished.push(text);
      return {
        audio: new Uint8Array([text.length, 7]),
        format: "pcm_s16le_8k",
        durationMs: 100,
      };
    },
  };
  return e;
}

function memoryClips({ ready = true } = {}) {
  const rows = new Map<string, TtsResult>();
  const pins = new Map<string, string[]>();
  const clips: ClipStore = {
    ready: async () => ready,
    get: async ({ key }) => rows.get(key),
    has: async ({ key }) => rows.has(key),
    put: async ({ key, result }) => void rows.set(key, result),
    pin: async ({ owner, keys }) => void pins.set(owner, [...keys]),
    unpin: async ({ owner }) => void pins.delete(owner),
    pinnedOwners: async () => [...pins.keys()],
    sweep: async () => 0,
    referencedSha256: async () => [],
  };
  return { clips, rows, pins };
}

const LONG =
  "Incident summary. Since 14:32 the checkout service in the eu-west cluster returns errors for about 12 percent of requests. The database failover completed at 14:41, but the SLO for latency is still breached. Two engineers are investigating.";

describe("tts service: chunked model engines", () => {
  it("speaks a long prompt as consecutive chunks, in order", async () => {
    const e = chunkedEngine();
    const tts = createTtsService({ engines: () => [e], cache: memoryCache() });
    const pieces: TtsResult[] = [];
    for await (const piece of tts.synthesizeStream({
      text: LONG,
      locale: "en",
    }))
      pieces.push(piece);
    expect(pieces.length).toBeGreaterThan(2);
    expect(e.requested.map((request) => request.text).join(" ")).toContain(
      "fourteen thirty two",
    );
    expect(e.finished).toEqual(e.requested.map((request) => request.text));
  });

  it("computes the next chunk while the consumer plays the current one", async () => {
    const e = chunkedEngine({ delayMs: 30 });
    const tts = createTtsService({ engines: () => [e], cache: memoryCache() });
    const timeline: string[] = [];
    for await (const _piece of tts.synthesizeStream({
      text: LONG,
      locale: "en",
    })) {
      timeline.push(`play@${e.requested.length}`);
      await new Promise((resolve) => setTimeout(resolve, 60)); // playback takes longer than synthesis
    }
    // When the first chunk starts playing, the second was already requested (lookahead).
    expect(Number(timeline[0]!.split("@")[1])).toBeGreaterThanOrEqual(2);
  });

  it("the first audio does not wait for the whole prompt", async () => {
    const e = chunkedEngine({ delayMs: 40 });
    const tts = createTtsService({ engines: () => [e], cache: memoryCache() });
    const started = performance.now();
    let first = 0;
    let total = 0;
    for await (const _piece of tts.synthesizeStream({
      text: LONG,
      locale: "en",
    })) {
      if (first === 0) first = performance.now() - started;
      total = performance.now() - started;
    }
    expect(first).toBeLessThan(total * 0.6);
  });

  it("synthesize returns the whole prompt as one piece of audio", async () => {
    const e = chunkedEngine();
    const tts = createTtsService({ engines: () => [e], cache: memoryCache() });
    const whole = await tts.synthesize({ text: LONG, locale: "en" });
    expect(whole.durationMs).toBe(e.requested.length * 100);
    expect(whole.audio.byteLength).toBe(e.requested.length * 2);
  });

  it("stores each chunk in the shared clip storage: a second prompt with the same words synthesizes nothing", async () => {
    const e = chunkedEngine();
    const { clips, rows } = memoryClips();
    const tts = createTtsService({
      engines: () => [e],
      cache: memoryCache(),
      clips,
    });
    await tts.synthesize({
      text: "Press 1 to acknowledge, press 2 to escalate.",
      locale: "en",
    });
    const first = e.requested.length;
    expect(rows.size).toBe(first);
    // Another pod: a fresh service over the same clip storage.
    const other = createTtsService({
      engines: () => [e],
      cache: memoryCache(),
      clips,
    });
    await other.synthesize({
      text: "Press 1 to acknowledge, press 2 to escalate.",
      locale: "en",
    });
    expect(e.requested.length).toBe(first);
    // A different tail only synthesizes the new chunk.
    await other.synthesize({
      text: "Press 1 to acknowledge, press 9 to repeat.",
      locale: "en",
    });
    expect(e.requested.length).toBe(first + 1);
  });

  it("speaks stored clips again only while the engine still sounds the same", async () => {
    const e = chunkedEngine();
    let model = "a";
    e.soundVersion = async () => model;
    const { clips } = memoryClips();
    const speak = () =>
      createTtsService({
        engines: () => [e],
        cache: memoryCache(),
        clips,
      }).synthesize({ text: "Press 1 to acknowledge.", locale: "en" });
    await speak();
    const first = e.requested.length;
    await speak();
    expect(e.requested.length).toBe(first);
    model = "b";
    await speak();
    expect(e.requested.length).toBe(first * 2);
  });

  it("two calls speaking the same prompt at once synthesize it once on a pod", async () => {
    const e = chunkedEngine({ delayMs: 20 });
    const tts = createTtsService({
      engines: () => [e],
      cache: memoryCache(),
      clips: memoryClips().clips,
    });
    await Promise.all([
      tts.synthesize({ text: "Press 1 to acknowledge.", locale: "en" }),
      tts.synthesize({ text: "Press 1 to acknowledge.", locale: "en" }),
    ]);
    expect(e.requested.length).toBe(1);
  });

  it("without shared clip storage the chunks use the shared cache", async () => {
    const e = chunkedEngine();
    const cache = memoryCache();
    const tts = createTtsService({
      engines: () => [e],
      cache,
      clips: memoryClips({ ready: false }).clips,
    });
    await tts.synthesize({ text: "Press 1 to acknowledge.", locale: "en" });
    await tts.synthesize({ text: "Press 1 to acknowledge.", locale: "en" });
    expect(e.requested.length).toBe(1);
    expect(cache.store.size).toBe(1);
  });

  it("keys a clip on engine, voice and the pronunciations, so a change speaks again", async () => {
    const e = chunkedEngine();
    const { clips } = memoryClips();
    let overrides: Array<{ word: string; kind: "respelling"; value: string }> =
      [];
    let voice: string | undefined = "af_heart";
    const tts = createTtsService({
      engines: () => [e],
      cache: memoryCache(),
      clips,
      pronunciations: async () => overrides,
      voiceFor: async ({ entryId }) =>
        entryId === "entry-model" ? voice : undefined,
    });
    const say = () =>
      tts.synthesize({ text: "Grafana is down.", locale: "en" });
    await say();
    await say();
    expect(e.requested.length).toBe(1);
    voice = "am_michael";
    await say();
    expect(e.requested.length).toBe(2);
    expect(e.requested.at(-1)?.voice).toBe("am_michael");
    overrides = [{ word: "Grafana", kind: "respelling", value: "gra fah na" }];
    await say();
    expect(e.requested.length).toBe(3);
    // An explicit voice wins over the administrator's choice.
    await tts.synthesize({
      text: "Grafana is down.",
      locale: "en",
      voice: "af_bella",
    });
    expect(e.requested.at(-1)?.voice).toBe("af_bella");
  });

  it("a fast engine still speaks a prompt as one piece through the shared cache", async () => {
    const e = engine({ id: "fast" });
    const tts = createTtsService({
      engines: () => [e],
      cache: memoryCache(),
      clips: memoryClips().clips,
    });
    const pieces: TtsResult[] = [];
    for await (const piece of tts.synthesizeStream({
      text: LONG,
      locale: "en",
    }))
      pieces.push(piece);
    expect(pieces.length).toBe(1);
    expect(e.calls()).toBe(1);
  });

  it("speaks with one named engine for a preview, whatever the default is", async () => {
    const a = chunkedEngine({ id: "a" });
    const b = engine({ id: "b", precedence: 99 });
    const tts = createTtsService({
      engines: () => [a, b],
      cache: memoryCache(),
    });
    await tts.synthesizeWith({
      entryId: "entry-a",
      text: "Hello there",
      locale: "en",
      voice: "x",
    });
    expect(a.requested[0]).toEqual({ text: "Hello there", voice: "x" });
    expect(b.calls()).toBe(0);
    await expect(
      tts.synthesizeWith({ entryId: "zz", text: "x", locale: "en" }),
    ).rejects.toThrow("No text-to-speech engine");
  });

  it("names the engine of a library entry", () => {
    const tts = createTtsService({
      engines: () => [engine({ id: "a" })],
      cache: memoryCache(),
    });
    expect(tts.engineIdOfEntry({ entryId: "entry-a" })).toBe("a");
    expect(tts.engineIdOfEntry({ entryId: "nope" })).toBeUndefined();
  });

  it("joins pieces into one result", () => {
    const joined = concatResults({
      pieces: [
        {
          audio: new Uint8Array([1, 2]),
          format: "pcm_s16le_8k",
          durationMs: 1,
        },
        { audio: new Uint8Array([3]), format: "pcm_s16le_8k", durationMs: 2 },
      ],
    });
    expect([...joined.audio]).toEqual([1, 2, 3]);
    expect(joined.durationMs).toBe(3);
  });
});

describe("tts service: prerendering the fixed texts of a flow", () => {
  it("renders the fixed chunks once, pins them to the flow, and leaves {{variable}} chunks to the call", async () => {
    const e = chunkedEngine();
    const { clips, pins, rows } = memoryClips();
    const tts = createTtsService({
      engines: () => [e],
      cache: memoryCache(),
      clips,
    });
    const result = await tts.prerender({
      owner: "flow-1",
      texts: [
        {
          text: "Checkstack alert: {{problem.title}} on {{system.name}}. Press 1 to acknowledge, press 2 to decline.",
          locale: "en",
        },
      ],
    });
    expect(result.skipped).toBe(false);
    expect(result.synthesized).toBe(result.chunks);
    expect(e.requested.every((request) => !request.text.includes("{{"))).toBe(
      true,
    );
    expect(pins.get("flow-1")?.length).toBe(result.chunks);
    expect(rows.size).toBe(result.chunks);
    // The call then synthesizes only what it fills in.
    const before = e.requested.length;
    await tts.synthesize({
      text: "Checkstack alert: Database down on Payments. Press 1 to acknowledge, press 2 to decline.",
      locale: "en",
    });
    const spoken = e.requested.slice(before).map((request) => request.text);
    expect(spoken.length).toBeGreaterThan(0);
    expect(spoken.join(" ")).toContain("Database down");
    expect(spoken.join(" ")).not.toContain("Press 1");
  });

  it("a second render of the same flow synthesizes nothing and a changed text releases the old pins", async () => {
    const e = chunkedEngine();
    const { clips, pins } = memoryClips();
    const tts = createTtsService({
      engines: () => [e],
      cache: memoryCache(),
      clips,
    });
    const texts = [{ text: "Press 1 to acknowledge.", locale: "en" }];
    await tts.prerender({ owner: "f", texts });
    const again = await tts.prerender({ owner: "f", texts });
    expect(again.synthesized).toBe(0);
    await tts.prerender({
      owner: "f",
      texts: [{ text: "Press 2 to decline.", locale: "en" }],
    });
    expect(pins.get("f")?.length).toBe(1);
  });

  it("stores a fixed prompt of an engine that speaks whole prompts, so no call synthesizes it again", async () => {
    const e = engine({ id: "server" });
    const { clips, pins } = memoryClips();
    const create = () =>
      createTtsService({ engines: () => [e], cache: memoryCache(), clips });
    const result = await create().prerender({
      owner: "o",
      texts: [
        { text: "Press 1 to acknowledge. Press 2 to escalate.", locale: "en" },
        { text: "Alert on {{system.name}}. Press 1.", locale: "en" },
      ],
    });
    // The whole prompt, and nothing of the one a call fills in.
    expect(result).toEqual({ chunks: 1, synthesized: 1, skipped: false });
    expect(pins.get("o")).toHaveLength(1);
    // Another pod, with a cache of its own.
    await create().synthesize({
      text: "Press 1 to acknowledge. Press 2 to escalate.",
      locale: "en",
    });
    expect(e.calls()).toBe(1);
  });

  it("does nothing without shared clip storage", async () => {
    const offline = createTtsService({
      engines: () => [chunkedEngine()],
      cache: memoryCache(),
      clips: memoryClips({ ready: false }).clips,
    });
    expect(
      await offline.prerender({
        owner: "o",
        texts: [{ text: "Hello there", locale: "en" }],
      }),
    ).toMatchObject({ skipped: true });
  });

  it("skips, without failing, while no engine is ready (an engine install queues a fresh render)", async () => {
    const down = {
      ...chunkedEngine(),
      checkAvailable: async () => ({
        available: false as const,
        reason: "still installing",
      }),
    };
    const tts = createTtsService({
      engines: () => [down],
      cache: memoryCache(),
      clips: memoryClips().clips,
    });
    expect(
      await tts.prerender({
        owner: "o",
        texts: [{ text: "Hello there", locale: "en" }],
      }),
    ).toEqual({ chunks: 0, synthesized: 0, skipped: true });
  });
});

describe("tts service over the engine registry: engine ids are qualified", () => {
  afterEach(() => {
    for (const pluginId of ["speech-a", "speech-b"])
      unregisterAllRegistriesByOwner({ pluginId });
  });

  it("status() names the engine as <pluginId>.<id>, and two plugins may use the same local id", async () => {
    const registry = createEngineRegistry<TtsEngine>({
      name: "voice.ttsEngine",
    });
    registry.register({
      owner: { pluginId: "speech-a" },
      engine: engine({ id: "local", precedence: 1 }),
    });
    registry.register({
      owner: { pluginId: "speech-b" },
      engine: engine({ id: "local", precedence: 5 }),
    });
    const tts = createTtsService({
      engines: () => registry.list(),
      cache: memoryCache(),
    });
    expect(await tts.status()).toEqual({
      available: true,
      engineId: "speech-b.local",
    });
    expect(tts.engineIdOfEntry({ entryId: "entry-local" })).toMatch(
      /^speech-[ab]\.local$/,
    );
    // Nothing available: the reported engine is the qualified id of the first that failed.
    const down = createEngineRegistry<TtsEngine>({ name: "voice.ttsEngine" });
    down.register({
      owner: { pluginId: "speech-a" },
      engine: engine({ id: "gone", available: false }),
    });
    expect(
      await createTtsService({
        engines: () => down.list(),
        cache: memoryCache(),
      }).status(),
    ).toEqual({
      available: false,
      engineId: "speech-a.gone",
      reason: "gone is missing",
    });
  });
});

describe("tts service: a failing engine", () => {
  const down = (id: string, precedence: number) => {
    const e = engine({ id, precedence });
    e.synthesize = async () => {
      throw new Error(`${id} is unreachable`);
    };
    return e;
  };

  it("falls back to another installed voice, whole and streamed", async () => {
    const local = engine({ id: "local" });
    const tts = createTtsService({
      engines: () => [down("remote", 10), local],
      cache: memoryCache(),
    });
    const whole = await tts.synthesize({ text: "page", locale: "en" });
    expect(whole.audio.byteLength).toBeGreaterThan(0);
    const pieces: TtsResult[] = [];
    for await (const piece of tts.synthesizeStream({
      text: "another page",
      locale: "en",
    })) {
      pieces.push(piece);
    }
    expect(pieces.length).toBeGreaterThan(0);
    expect(local.calls()).toBe(2);
  });

  it("does not ask a fallback engine for a voice it does not have", async () => {
    const remote = down("remote", 10);
    const local = engine({
      id: "local",
      voices: [{ id: "kal", label: "Kal" }],
    });
    const tts = createTtsService({
      engines: () => [remote, local],
      cache: memoryCache(),
    });
    await tts.synthesize({ text: "page", locale: "en", voice: "nova" });
    expect(local.calls()).toBe(1);
  });

  it("fails with the first engine's error when no engine can speak", async () => {
    const tts = createTtsService({
      engines: () => [down("remote", 10), down("local", 0)],
      cache: memoryCache(),
    });
    await expect(
      tts.synthesize({ text: "page", locale: "en" }),
    ).rejects.toThrow("remote is unreachable");
  });
});

describe("tts service: a model engine that fails mid-prompt", () => {
  it("hands only the text it has not spoken to the next engine", async () => {
    const neural = engine({ id: "neural", precedence: 10 });
    Object.assign(neural, { chunked: true });
    let chunk = 0;
    neural.synthesize = async () => {
      if (++chunk > 1) throw new Error("out of memory");
      return {
        audio: new Uint8Array([1]),
        format: "pcm_s16le_8k",
        durationMs: 1,
      };
    };
    const spoken: string[] = [];
    const local = engine({ id: "local" });
    local.synthesize = async ({ text }) => {
      spoken.push(text);
      return {
        audio: new Uint8Array([2]),
        format: "pcm_s16le_8k",
        durationMs: 1,
      };
    };
    const tts = createTtsService({
      engines: () => [neural, local],
      cache: memoryCache(),
    });
    const text =
      "The checkout system is down. Press one to acknowledge the alert. Press two to pass it on to somebody else.";
    await tts.synthesize({ text, locale: "en" });
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).not.toContain("The checkout system is down");
    expect(spoken[0]).toContain("pass it on");
  });
});

describe("the language of a voice", () => {
  it("speaks only what an available engine declares", async () => {
    const english = engine({ id: "en", locales: ["en"] });
    const tts = createTtsService({ engines: () => [english], cache: memoryCache() });
    expect(await tts.speaks({ locale: "en" })).toBe(true);
    expect(await tts.speaks({ locale: "de" })).toBe(false);
    const german = engine({ id: "de", locales: ["de"] });
    const both = createTtsService({
      engines: () => [english, german],
      cache: memoryCache(),
    });
    expect(await both.speaks({ locale: "de" })).toBe(true);
    await both.synthesize({ text: "Hallo", locale: "de" });
    await both.synthesize({ text: "Hello", locale: "en" });
    expect([german.calls(), english.calls()]).toEqual([1, 1]);
  });
});
