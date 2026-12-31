import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import type { SynthesizeArgs, TtsEngine } from "@checkstack/voice-backend-api";
import { createTtsService } from "./tts-service";
import { ttsClipKey, type ClipStore } from "./tts/clip-store";
import { fillerTexts } from "@checkstack/voice-common";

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
  id = "a",
  ...rest
}: { id?: string } & Partial<
  Pick<TtsEngine, "speedRange" | "chunked" | "voices">
> = {}) {
  const spoken: SynthesizeArgs[] = [];
  const e: TtsEngine & { spoken: SynthesizeArgs[] } = {
    id,
    libraryEntryId: `entry-${id}`,
    label: id,
    ...rest,
    spoken,
    checkAvailable: async () => ({ available: true }),
    synthesize: async (args) => {
      spoken.push(args);
      return {
        audio: new Uint8Array([1, 2]),
        format: "pcm_s16le_8k",
        durationMs: 10,
      };
    },
  };
  return e;
}

const RANGE = { min: 0.7, max: 1.3 };

/** Clips kept in memory, with the pins of each owner. */
function memoryClips() {
  const stored = new Set<string>();
  const pins = new Map<string, readonly string[]>();
  const clips = {
    ready: async () => true,
    get: async () => {},
    put: async ({ key }: { key: string }) => void stored.add(key),
    pin: async ({ owner, keys }: { owner: string; keys: readonly string[] }) =>
      void pins.set(owner, keys),
  } as unknown as ClipStore;
  return { clips, pins };
}

describe("the clip key", () => {
  const parts = {
    engineId: "a",
    voice: "v",
    locale: "en",
    normalizedText: "hello",
  };
  const before = `clip:${createHash("sha256")
    .update(JSON.stringify(["a", "v", "en", "hello"]))
    .digest("hex")}`;

  it("is unchanged at the normal speed, so stored clips stay valid", () => {
    expect(ttsClipKey(parts)).toBe(before);
    expect(ttsClipKey({ ...parts, speed: 1 })).toBe(before);
    expect(ttsClipKey({ ...parts, speed: undefined })).toBe(before);
  });

  it("differs for every other speed", () => {
    const slow = ttsClipKey({ ...parts, speed: 0.9 });
    expect(slow).not.toBe(before);
    expect(ttsClipKey({ ...parts, speed: 1.1 })).not.toBe(slow);
  });
});

describe("speaking speed", () => {
  for (const chunked of [true, false]) {
    const kind = chunked ? "a chunked" : "a whole-prompt";

    it(`uses the saved speed with ${kind} engine`, async () => {
      const e = engine({ speedRange: RANGE, chunked });
      const tts = createTtsService({
        engines: () => [e],
        cache: memoryCache(),
        speedFor: async () => 0.8,
      });
      await tts.synthesize({ text: "hello", locale: "en" });
      expect(e.spoken.map((args) => args.speed)).toEqual([0.8]);
    });
  }

  it("never passes a speed to an engine that cannot change it", async () => {
    const e = engine({ chunked: true });
    const cache = memoryCache();
    const tts = createTtsService({
      engines: () => [e],
      cache,
      speedFor: async () => 0.8,
    });
    await tts.synthesize({ text: "hello", locale: "en", speed: 0.8 });
    await tts.synthesizeWith({
      entryId: "entry-a",
      text: "bye",
      locale: "en",
      speed: 0.8,
    });
    expect(e.spoken.map((args) => "speed" in args)).toEqual([false, false]);
  });

  it("clamps to the range of the engine", async () => {
    const e = engine({ speedRange: RANGE });
    const tts = createTtsService({ engines: () => [e], cache: memoryCache() });
    await tts.synthesize({ text: "one", locale: "en", speed: 0.1 });
    await tts.synthesize({ text: "two", locale: "en", speed: 9 });
    expect(e.spoken.map((args) => args.speed)).toEqual([0.7, 1.3]);
  });

  it("does not play audio of the old speed after a change", async () => {
    const e = engine({ speedRange: RANGE, chunked: true });
    let speed = 1;
    const tts = createTtsService({
      engines: () => [e],
      cache: memoryCache(),
      speedFor: async () => speed,
    });
    await tts.synthesize({ text: "hello", locale: "en" });
    speed = 0.9;
    await tts.synthesize({ text: "hello", locale: "en" });
    await tts.synthesize({ text: "hello", locale: "en" });
    expect(e.spoken.map((args) => args.speed)).toEqual([undefined, 0.9]);
  });

  it("asks for the speed of the voice that speaks", async () => {
    const e = engine({ speedRange: RANGE, chunked: true });
    const asked: unknown[] = [];
    const tts = createTtsService({
      engines: () => [e],
      cache: memoryCache(),
      voiceFor: async () => "chosen",
      speedFor: async (args) => {
        asked.push(args);
        return args.voiceId === "other" ? 1.2 : 0.8;
      },
    });
    await tts.synthesize({ text: "one", locale: "en" });
    await tts.synthesize({ text: "two", locale: "en", voice: "other" });
    expect(asked).toEqual([
      { entryId: "entry-a", voiceId: "chosen", locale: "en" },
      { entryId: "entry-a", voiceId: "other", locale: "en" },
    ]);
    expect(e.spoken.map((args) => args.speed)).toEqual([0.8, 1.2]);
  });

  it("speaks a preview at the given speed, not the saved one", async () => {
    const e = engine({ speedRange: RANGE });
    const tts = createTtsService({
      engines: () => [e],
      cache: memoryCache(),
      speedFor: async () => 0.8,
    });
    await tts.synthesizeWith({
      entryId: "entry-a",
      text: "hello",
      locale: "en",
      speed: 1.15,
    });
    expect(e.spoken.map((args) => args.speed)).toEqual([1.15]);
  });

  for (const chunked of [true, false]) {
    it(`prepares and pins the fixed texts at the saved speed (${chunked ? "chunked" : "whole"})`, async () => {
      const e = engine({ speedRange: RANGE, chunked });
      const { clips, pins } = memoryClips();
      let speed = 1;
      const tts = createTtsService({
        engines: () => [e],
        cache: memoryCache(),
        clips,
        speedFor: async () => speed,
      });
      const texts = [{ text: "hello", locale: "en" }];
      await tts.prerender({ owner: "flow", texts });
      const normal = pins.get("flow");
      speed = 0.85;
      await tts.prerender({ owner: "flow", texts });
      expect(e.spoken.map((args) => args.speed)).toEqual([undefined, 0.85]);
      expect(pins.get("flow")).not.toEqual(normal);
    });
  }
});

describe("the short phrases after a change of the voice or the speed", () => {
  it("are synthesized again, never served from the old audio", async () => {
    const e = engine({
      speedRange: RANGE,
      chunked: true,
      voices: [
        { id: "anna", label: "Anna" },
        { id: "ben", label: "Ben" },
      ],
    });
    const { clips, pins } = memoryClips();
    let voice = "anna";
    let speed = 1;
    const tts = createTtsService({
      engines: () => [e],
      cache: memoryCache(),
      clips,
      voiceFor: async () => voice,
      speedFor: async () => speed,
    });
    const texts = fillerTexts().filter((entry) => entry.locale === "de");
    const seen: Array<readonly string[] | undefined> = [];
    for (const change of [
      () => {},
      () => void (voice = "ben"),
      () => void (speed = 0.8),
    ]) {
      change();
      await tts.prerender({ owner: "built-in", texts });
      seen.push(pins.get("built-in"));
    }
    expect(e.spoken.length).toBeGreaterThanOrEqual(texts.length * 3);
    expect(new Set(seen.flatMap((keys) => keys ?? [])).size).toBe(
      seen.flatMap((keys) => keys ?? []).length,
    );
  });
});
