/**
 * Runs INSIDE the Linux container of `speech-roundtrip.it.test.ts`.
 *
 * 1. Installs the recommended voice (Kokoro, from the neural voice plugin) and a
 *    whisper model through the SAME reconciler the app uses (real downloads,
 *    pinned SHA-256, no root).
 * 2. Speaks three phrases through the platform's streaming text to speech
 *    service (chunks, the clip cache) and measures time to first audio and the
 *    real-time factor with `THREADS` model threads.
 * 3. With `TRANSCRIBE=1`, transcribes each phrase back with whisper-cli.
 *
 * Prints one JSON line.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  createOnnxTtsEngine,
  kokoroEntry,
  kokoroSpec,
} from "../plugins/speech-neural-backend/src/index";
import {
  whisperEntry,
  wavForWhisper,
} from "../plugins/speech-whisper-backend/src/index";
import { currentSpeechPlatform } from "../core/voice-backend-api/src/index";
import {
  desiredFromCatalog,
  runPrefetch,
} from "../core/voice-backend/src/library/prefetch";
import { directNetwork } from "./speech-roundtrip-network";
import { entryDirOf } from "../core/voice-backend/src/library/reconciler";
import { createTtsService } from "../core/voice-backend/src/tts-service";

const voiceDir = process.env.VOICE_DIR ?? "/data/voice";
const threads = Number(process.env.THREADS ?? "4");
const transcribe = process.env.TRANSCRIBE === "1";
process.env.CHECKSTACK_VOICE_TTS_THREADS = String(threads);

export const PHRASES = [
  {
    text: "Checkstack alert. The payments API is down in production since 14:32.",
    expect: [/payments?/i, /down/i],
  },
  {
    text: "Press 1 to acknowledge, press 2 to escalate, or press 9 to repeat this message.",
    expect: [/acknowledge/i, /escalate/i],
  },
  {
    text: "Incident summary. Since 14:32 the checkout service in the eu-west cluster returns errors for about 12 percent of requests. The database failover completed at 14:41, but the SLO for latency is still breached. Two engineers are investigating.",
    expect: [/checkout/i, /database|failover/i, /engineers/i],
  },
];

const platform = currentSpeechPlatform();
const timings: Record<string, number> = {};
const install = async ({
  entryId,
  variantId,
}: {
  entryId: string;
  variantId?: string;
}) => {
  const started = performance.now();
  const result = await runPrefetch({
    desired: desiredFromCatalog({
      entries: [kokoroEntry, whisperEntry],
      entryIds: [entryId],
      variantId,
    }),
    deps: {
      voiceDir,
      podId: "roundtrip",
      platform,
      network: directNetwork(),
      leases: { acquire: async () => true, release: async () => {} },
    },
  });
  if (result.failed.length > 0) throw new Error(JSON.stringify(result.failed));
  timings[`install-${entryId}`] = Math.round(performance.now() - started);
};
await install({ entryId: "kokoro" });
if (transcribe)
  await install({ entryId: "whisper-cpp", variantId: "whisper-tiny.en" });

const kokoroDir = entryDirOf({ voiceDir, entryId: "kokoro" });
const files = Object.fromEntries(
  kokoroEntry.artifacts.map((artifact) => [
    artifact.id,
    path.join(kokoroDir, artifact.fileName ?? artifact.id),
  ]),
);
const engine = createOnnxTtsEngine({
  spec: kokoroSpec,
  files: async () => files,
  missingReason: "Kokoro is not installed",
});
const memory = new Map<string, unknown>();
const tts = createTtsService({
  engines: () => [engine],
  cache: {
    wrap: async <T>({
      key,
      loader,
    }: {
      key: string;
      loader: () => Promise<T>;
    }) => {
      if (!memory.has(key)) memory.set(key, await loader());
      return memory.get(key) as T;
    },
  },
});

const loadStarted = performance.now();
await engine.warm();
timings.modelLoad = Math.round(performance.now() - loadStarted);
await engine.synthesize({ text: "Warm up.", locale: "en" });

const work = path.join(voiceDir, "..", "work");
await mkdir(work, { recursive: true });
const cli = process.env.WHISPER_CLI_PATH ?? "whisper-cli";
const model = path.join(
  entryDirOf({ voiceDir, entryId: "whisper-cpp" }),
  "ggml-tiny.en.bin",
);

const results: Array<Record<string, unknown>> = [];
for (const [index, phrase] of PHRASES.entries()) {
  memory.clear();
  const started = performance.now();
  let firstAudioMs = 0;
  const pieces: Uint8Array[] = [];
  let audioMs = 0;
  for await (const piece of tts.synthesizeStream({
    text: phrase.text,
    locale: "en",
  })) {
    if (pieces.length === 0) firstAudioMs = performance.now() - started;
    pieces.push(piece.audio);
    audioMs += piece.durationMs;
  }
  const totalMs = performance.now() - started;
  const row: Record<string, unknown> = {
    phrase: index + 1,
    chunks: pieces.length,
    ttfaMs: Math.round(firstAudioMs),
    totalMs: Math.round(totalMs),
    audioMs,
    rtf: Number((totalMs / audioMs).toFixed(2)),
  };
  if (transcribe) {
    const pcm = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const piece of pieces) {
      pcm.set(piece, offset);
      offset += piece.length;
    }
    const wavPath = path.join(work, `phrase-${index + 1}.wav`);
    await writeFile(wavPath, wavForWhisper({ pcm8k: pcm }));
    const proc = Bun.spawn(
      [cli, "-m", model, "-f", wavPath, "-l", "en", "-t", "2", "-nt", "-np"],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [out, , code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code !== 0) throw new Error(`whisper-cli exited ${code}`);
    const heard = out.replaceAll(/\s+/g, " ").trim();
    row.transcript = heard;
    row.matched = phrase.expect.every((pattern) => pattern.test(heard));
  }
  results.push(row);
}

console.log(
  JSON.stringify({
    threads,
    arch: process.arch,
    timings,
    results,
    rssMb: Math.round(process.memoryUsage.rss() / 1e6),
    peakRssMb: Math.round(process.resourceUsage().maxRSS / 1024),
  }),
);
