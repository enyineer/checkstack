/**
 * Runs INSIDE the Linux container of `speech-tinyasr.it.test.ts` (or inside the
 * built image, with WHISPER=1 to compare the latency with whisper-cli).
 *
 * 1. Installs the TinyASR packs `en-ru-uk` and `fr-de` and eSpeak NG through the
 *    same reconciler the app uses (real downloads, pinned SHA-256), and the
 *    natural voices Kokoro (English and German).
 * 2. Speaks phrases with them as 8 kHz phone audio, as a call hears it.
 * 3. Recognizes each through the platform's transcriber, live (20 ms pieces at
 *    the speed they are spoken) and as a whole recording, and matches the words
 *    like a call's listen step does.
 *
 * Prints one JSON line.
 */
import { currentSpeechPlatform } from "../core/voice-backend-api/src/index";
import {
  desiredFromCatalog,
  runPrefetch,
} from "../core/voice-backend/src/library/prefetch";
import {
  entryDirOf,
  installedFilesOf,
} from "../core/voice-backend/src/library/reconciler";
import { createSpeechService } from "../core/voice-backend/src/speech-service";
import { matchSpeech } from "../core/voice-common/src/keyword-matcher";
import { espeakEntry } from "../plugins/speech-espeak-backend/src/index";
import {
  createOnnxTtsEngine,
  kokoroEntry,
  kokoroGermanEntry,
  kokoroGermanSpec,
  kokoroSpec,
} from "../plugins/speech-neural-backend/src/index";
import { createEspeakPhonemizer } from "../plugins/speech-neural-backend/src/espeak-phonemizer";
import {
  createTinyasrEngine,
  locateTinyasr,
  tinyasrEntry,
  TINYASR_PACKS,
} from "../plugins/speech-tinyasr-backend/src/index";
import { createPackPool } from "../plugins/speech-tinyasr-backend/src/pack-process";
import { directNetwork } from "./speech-roundtrip-network";
import path from "node:path";

const voiceDir = process.env.VOICE_DIR ?? "/tmp/data/voice";
const platform = currentSpeechPlatform();
const PACKS = ["en-ru-uk", "fr-de"];

const PHRASES = [
  {
    locale: "en",
    text: "Yes, I acknowledge the alert.",
    phrases: ["acknowledge"],
  },
  {
    locale: "en",
    text: "Please escalate this to the database team.",
    phrases: ["escalate"],
  },
  {
    locale: "de",
    text: "Ja, ich bestätige den Alarm.",
    phrases: ["bestätige"],
  },
  {
    locale: "de",
    text: "Bitte weiterleiten an die Kollegen.",
    phrases: ["weiterleiten"],
  },
];

const timings: Record<string, number> = {};
const install = async (args: { entryId: string; packIds?: string[] }) => {
  const started = performance.now();
  const result = await runPrefetch({
    desired: desiredFromCatalog({
      entries: [espeakEntry, tinyasrEntry, kokoroEntry, kokoroGermanEntry],
      entryIds: [args.entryId],
      packIds: args.packIds,
    }),
    deps: {
      voiceDir,
      podId: "tinyasr",
      platform,
      network: directNetwork(),
      leases: { acquire: async () => true, release: async () => {} },
    },
  });
  if (result.failed.length > 0) throw new Error(JSON.stringify(result.failed));
  timings[`install-${args.entryId}`] = Math.round(performance.now() - started);
};
await install({ entryId: "espeak-ng" });
await install({ entryId: kokoroEntry.meta.id });
await install({ entryId: kokoroGermanEntry.meta.id });
await install({ entryId: "tinyasr", packIds: PACKS });

const files = () => installedFilesOf({ voiceDir, entryId: "tinyasr" });
const installed = await files();

// The codes written as data are the ones the program reads from the models.
const pool = createPackPool({ command: locateTinyasr });
const codes: Record<string, boolean> = {};
for (const id of PACKS) {
  const started = performance.now();
  const loaded = await pool.get({
    modelPath: installed[id]!,
    vadPath: installed["silero-vad"]!,
  }).ready;
  timings[`load-${id}`] = Math.round(performance.now() - started);
  const written = TINYASR_PACKS.find((pack) => pack.id === id)!.codes;
  codes[id] = JSON.stringify(loaded) === JSON.stringify(written);
}

const engine = createTinyasrEngine({ files, pool });
const speech = createSpeechService({
  engines: () => [engine],
  warn: (message) => console.error(message),
});

const espeakDir = entryDirOf({ voiceDir, entryId: "espeak-ng" });
const layout = espeakEntry.layout!;
const espeakProgram = async () => ({
  command: path.join(espeakDir, layout.binary),
  env: {
    LD_LIBRARY_PATH: layout.libraryDirs
      .map((dir) => path.join(espeakDir, dir))
      .join(":"),
    ...Object.fromEntries(
      Object.entries(layout.envPaths).map(([name, value]) => [
        name,
        path.join(espeakDir, value),
      ]),
    ),
  },
});

const voices = Object.fromEntries(
  [
    { locale: "en", entry: kokoroEntry, spec: kokoroSpec },
    { locale: "de", entry: kokoroGermanEntry, spec: kokoroGermanSpec },
  ].map(({ locale, entry, spec }) => {
    const dir = entryDirOf({ voiceDir, entryId: entry.meta.id });
    return [
      locale,
      createOnnxTtsEngine({
        spec,
        files: async () =>
          Object.fromEntries(
            entry.artifacts.map((artifact) => [
              artifact.id,
              path.join(dir, artifact.fileName ?? artifact.id),
            ]),
          ),
        missingReason: `${entry.meta.label} is not installed`,
        espeakPhonemize: createEspeakPhonemizer({ program: espeakProgram }),
      }),
    ];
  }),
);
const speak = async (args: { text: string; locale: string }) => {
  const spoken = await voices[args.locale]!.synthesize(args);
  return spoken.audio;
};

let whisper: ((audio: Uint8Array, locale: string) => Promise<number>) | undefined;
if (process.env.WHISPER === "1") {
  const { whisperEntry, createWhisperEngine } = await import(
    "../plugins/speech-whisper-backend/src/index"
  );
  const result = await runPrefetch({
    desired: desiredFromCatalog({
      entries: [whisperEntry],
      entryIds: ["whisper-cpp"],
      variantId: "whisper-base",
    }),
    deps: {
      voiceDir,
      podId: "tinyasr",
      platform,
      network: directNetwork(),
      leases: { acquire: async () => true, release: async () => {} },
    },
  });
  if (result.failed.length > 0) throw new Error(JSON.stringify(result.failed));
  const whisperEngine = createWhisperEngine({
    files: async () => ({
      "whisper-base": path.join(
        entryDirOf({ voiceDir, entryId: "whisper-cpp" }),
        "ggml-base.bin",
      ),
    }),
  });
  whisper = async (audio, locale) => {
    const started = performance.now();
    await whisperEngine.transcribe({
      audio,
      format: "pcm_s16le_8k",
      locale,
    });
    return Math.round(performance.now() - started);
  };
}

/** Whether a call's listen step would act on the words. */
function matched({
  text,
  rules,
}: {
  text: string | undefined;
  rules: Parameters<typeof matchSpeech>[0]["rules"];
}) {
  return matchSpeech({ text: text ?? "", confidence: 1, rules }) !== undefined;
}

const results: Array<Record<string, unknown>> = [];
for (const phrase of PHRASES) {
  const audio = await speak(phrase);
  const rules = [{ id: "hit", label: "Hit", phrases: phrase.phrases }];
  const request = {
    format: "pcm_s16le_8k" as const,
    locale: phrase.locale,
    hints: phrase.phrases,
  };

  let endOfTurnAtMs: number | undefined;
  const stream = speech.openStream({
    ...request,
    onEndOfTurn: ({ atMs }) => (endOfTurnAtMs ??= atMs),
  });
  // 20 ms pieces as fast as they are spoken, then the quiet a call hears.
  const quiet = new Uint8Array(16_000);
  const spoken = new Uint8Array(audio.length + quiet.length);
  spoken.set(audio);
  for (let at = 0; at < spoken.length; at += 320) {
    stream.push({ audio: spoken.subarray(at, at + 320) });
    await Bun.sleep(20);
  }
  const ended = performance.now();
  const live = await stream.finish();
  const liveMs = Math.round(performance.now() - ended);

  const started = performance.now();
  const whole = await speech.transcribe({ ...request, audio });
  const wholeMs = Math.round(performance.now() - started);

  results.push({
    locale: phrase.locale,
    said: phrase.text,
    audioMs: audio.length / 16,
    live: live?.text,
    liveMatched: matched({ text: live?.text, rules }),
    liveMs,
    endOfTurnAtMs,
    whole: whole?.text,
    wholeMatched: matched({ text: whole?.text, rules }),
    wholeMs,
    ...(whisper ? { whisperMs: await whisper(audio, phrase.locale) } : {}),
  });
}
pool.stopAll();

console.log(JSON.stringify({ arch: process.arch, codes, timings, results }));
