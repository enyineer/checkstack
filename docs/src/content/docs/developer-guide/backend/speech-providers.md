---
title: "Speech providers"
description: "The speech library contract, the pinned artifact format, the reconciler that installs engines on every pod, and the license rules."
---

The speech library is how Checkstack gets text to speech (TTS) and speech to text (STT). `voice-backend` owns the extension point and the installer and ships NO engine: Flite, espeak-ng, whisper.cpp, the neural voices, the OpenAI API and a self-hosted speech server are plugins (`plugins/speech-*-backend`, `plugins/speech-openai-compatible-backend`) that contribute an entry and an engine through the public contract. This page is the contract and the rules behind it. The user view is [Choose speech providers](/checkstack/user-guide/guides/choose-speech-providers-for-voice-calls/).

## Contribute an entry

```ts
import { speechLibraryExtensionPoint, type SpeechLibraryEntry } from "@checkstack/voice-backend-api";

const entry: SpeechLibraryEntry = {
  meta: {
    id: "acme.my-tts",                  // starts with your plugin id; persisted: never rename
    label: "My TTS",
    kind: "tts",                        // "tts" | "stt" | "both"
    setup: "install",                   // "install" | "self-hosted" | "cloud" | "provider-native"
    summary: "One sentence.",
    requirements: { cpuCores: 1, ramMb: 128, diskMb: 60, gpu: "none", arches: ["x64", "arm64"] },
    latency: "Under 1 s", languages: { kind: "tags", tags: ["en-US"] }, cost: "Free",
    privacy: "Audio never leaves your instance.",
    pros: ["Small"], cons: ["Robotic"],
    licenses: [{ spdx: "MIT", scope: "engine", url: "https://..." }],
    installOnRequest: true,
  },
  artifacts: [{
    id: "engine", kind: "apk",          // open: "file", "apk" and "tar.gz" are unpacked today
    license: { spdx: "MIT" },
    sources: {
      "linux-x64": { url: "https://...", sha256: "<64 hex>", size: 123 },
      "linux-arm64": { url: "https://...", sha256: "<64 hex>", size: 123 },
      // a platform is "<os>-<arch>" and open ("darwin-arm64", "win32-x64"): a server installs an
      // entry only when the entry has a source for its own platform
    },
  }],
  layout: { binary: "usr/bin/my-tts", libraryDirs: ["usr/lib"], envPaths: {} },
};

const registration = env.getExtensionPoint(speechLibraryExtensionPoint).register({ entry });
```

The platform defines the contract; the plugin supplies the entry, so the dependency flows from the engine to `voice-backend-api` only. `register` returns a handle that resolves, once the entry is installed and verified on THIS server (and `undefined` before):

- `registration.localFiles()`: the absolute path of every `file` artifact by artifact id (a model).
- `registration.localProgram()`: `{ command, env }` of the entry's `layout` (an engine program). Run it with an argument array, never a shell.
- `registration.connection()`: for `self-hosted` and `cloud` entries, the saved `{ baseUrl, model, voice, apiKey }` with the secret read.

`register` also takes `engineProblem` (why the engine program is missing on this server, shown on the card) and `testConnection` (the card's "Test" button; returns a `ConnectionTestOutcome`). A connection entry declares `connection: { fixedBaseUrl?, defaults, placeholders }`, which is what the settings form starts from: a vendor API pins its base URL there, and the platform never special-cases a vendor. A duplicate entry id throws, naming both plugins, and a plugin's entries leave with it. Entry ids name the installed rows, the shared files and the folder every server extracts into, so they never change. Your entry's id starts with your plugin id (`acme.my-tts`, build it with `qualifyId`); only the built-in entries keep their older short ids.

Metadata the platform uses beyond the facts shown on the card:

- `recommendedRank` (optional integer): the text to speech entry with the highest rank is offered by the "Install a voice" step. Nothing in `voice-backend` names an engine.
- `languages` (required): BCP-47 tags, never free text. `{ kind: "tags", tags: ["en-US", "en-GB"] }` lists what the entry speaks, `{ kind: "many", count: 100, tags: [...] }` an engine with dozens of languages (`count` and `tags` are optional; without tags the entry is offered under every language filter), `{ kind: "depends" }` an engine whose languages depend on the model or server the administrator runs. The UI turns tags into names with `Intl.DisplayNames` in the viewer's language and filters the library by base language (`en` covers `en-GB`); the helpers (`languagesSummary`, `languageOptions`, `filterEntriesByLanguage`, `groupVoicesByLanguage`) live in `@checkstack/voice-common`. Entry metadata is code, never stored, so changing `languages` migrates nothing.
- `voices[].language` (optional BCP-47 tag): the dialect a voice speaks. The picker groups voices by it (Kokoro: `en-US` and `en-GB`) and hides other languages while the library is filtered.
- `variants[]` (optional): alternatives of an entry, installed one at a time. A variant is its `artifactId` plus `alsoArtifactIds` (a SET of files, so two variants may share files, as Kokoro's English files are part of its Multilingual variant). Optional: `languages` (what that variant speaks; the card and the filter follow the installed one), `notice` (one sentence shown with the variant) and `requiresEntries` (ids of other library entries the variant needs). Installing such a variant installs the required entries too, asks for the license acknowledgement when one of them is copyleft, and blocks uninstalling a required entry while the variant is installed. The entry runs the required program through `registration.localProgramOf({ entryId })`, which only answers for entries its variants list. Never link or bundle the program: spawn it with an argument array.
- `voices[].artifactId` (optional): the artifact that holds the voice. The voice is offered only while that file is part of the install, so a variant that is not installed shows none of its voices.
- `voices` (on the entry, optional): the voices of a model. All voice files are normal artifacts, installed with the model; the administrator picks the voice in the card (`setSpeechVoice`) and the platform passes it as `SynthesizeArgs.voice`.
- `requirements.recommendedCpuCores`: shown as a hint next to the minimum.

## Contribute an engine

The engine registers through `ttsEngineExtensionPoint` and names its entry with `libraryEntryId`. Pass the LOCAL id: the platform stores and serves it as `<pluginId>.<id>` (for example `speech-flite.flite`), so two plugins can never collide and the host binds your plugin id.

```ts
import { ttsEngineExtensionPoint, type TtsEngine } from "@checkstack/voice-backend-api";

const engine: TtsEngine = {
  id: "my-tts",                 // local id, stored as "<pluginId>.my-tts"
  label: "My TTS",             // Text: a string or a message ref
  libraryEntryId: "acme.my-tts",     // the entry the administrator installs and chooses
  locales: ["en"],              // optional: the platform prefers an engine that speaks the call's language
  voices: [{ id: "alice", label: "Alice" }], // optional: an undeclared voice is refused
  outputFormats: ["pcm_s16le_8k"], // optional: formats you can return (AudioFormat is open)
  precedence: 10,               // higher wins among the engines that are ready
  chunked: true,                // see below
  pronunciations: [{ word: "Kubernetes", kind: "ipa", value: "kˌubɚnˈɛtiz" }],
  checkAvailable: async () => ((await registration.localFiles()) ? { available: true } : { available: false, reason: "Not installed" }),
  synthesize: async ({ text, locale, voice, pronunciations }) => ({ audio, format: "pcm_s16le_8k", durationMs }),
};
env.getExtensionPoint(ttsEngineExtensionPoint).register(engine);
```

The neural voices (Kokoro, Kitten TTS) are exactly this: the `@checkstack/speech-neural-backend` plugin registers two entries and two engines and imports nothing from `voice-backend` but the contract. So do `speech-flite`, `speech-espeak`, `speech-whisper` and `speech-openai-compatible`. `scripts/speech-engine-plugins.test.ts` keeps every `plugins/speech-*-backend` on the contract, and `speech-guards.test.ts` fails when core names an engine.

### What the platform does for every engine

These are platform features, not engine code:

- **Text normalization** before the engine sees the text: ISO dates and clock times as words, phone numbers digit by digit, hyphenated words split (`normalizeSpokenText`).
- **Pronunciations**: the administrator's words (Settings, Voice calls, Pronunciations) and `TtsEngine.pronunciations` are matched against the text; the ones that occur arrive in `SynthesizeArgs.pronunciations`. `respelling` is plain words (substitute them for a text engine), `ipa` is phonemes for engines that work on phonemes. An engine ignores what it cannot use. The matched pronunciations are part of the cache key.
- **Chunking and streaming**: an engine with `chunked: true` (a model that is slow for a whole prompt) is called per chunk of 3 to 10 words; `TtsSynthesizer.synthesizeStream` yields the pieces in order and starts the next chunk while the consumer plays the current one. The SIP provider plays `say` steps this way. An engine without the flag answers whole prompts.
- **Clip cache**: every chunk is stored in the shared `voice-tts-clips` storage namespace (small objects, indexed in Postgres by a hash of engine, voice, locale and text), so a fixed prompt is synthesized once for the whole cluster. Without shared storage the shared platform cache is used. Idle clips are dropped after 14 days; the namespace's `listReferenced` returns the audio still indexed, so the storage clean-up removes the rest.
- **Prerendering**: saving a call flow queues a background job that renders its fixed texts (the chunks without `{{variables}}`) and pins them to the flow; deleting or editing the flow releases them. A voice, pronunciation or engine change renders every flow again. A call then only synthesizes what it fills in.

```ts
// A provider speaks a say step: first audio after the first chunk, not the whole prompt.
for await (const piece of tts.synthesizeStream({ text, locale })) {
  await call.say({ pcm: ttsToPcm({ result: piece }) });
}
```

> [!NOTE]
> Preview in the settings page calls `synthesizeWith({ entryId, ... })` for the engine of any installed entry, with the same normalization, pronunciations and 8 kHz conversion as a call.

## License rule

Checkstack is Elastic-2.0. The library enforces it in three places:

- `register` throws when an entry carries a license that is not permissive (anything but MIT, BSD, Apache-2.0, ISC, CC-BY, CC0, MPL-2.0) unless it is `installOnRequest` with a `licenseNotice`.
- each engine plugin's `entries.test.ts` checks its entries: each artifact license is listed on the entry, restrictive entries are install-on-request with a notice, and only downloaded entries are GPL-family.
- `scripts/dockerfile-no-gpl-speech.test.ts` fails when the shipped image installs a GPL-family speech engine or an unlisted package. whisper.cpp is built from source in its own stage because the Alpine package pulls GPL codecs.

An administrator acknowledges a restrictive license before installing; `speech_installs.license_acknowledged_by/at` records it.

## Desired state and the reconciler

State lives in Postgres: `speech_installs` (one row per installed or configured entry, with the frozen pins), `speech_pod_installs` (what each pod reports) and `speech_download_leases`. Installing in the UI writes the row and broadcasts `voiceHooks.speechLibraryChanged`. Every app pod (never a satellite) runs `reconcileSpeechEngines` at boot, on that hook, and every minute.

For each desired entry the pod compares the stamp of `<CHECKSTACK_DATA_DIR>/voice/engines/<entry>/.installed.json` with the pins. When it differs it gets each artifact:

1. from the storage namespace `voice-speech` (large size class) when a large adapter is configured and holds the file;
2. otherwise from upstream through `outboundNetworkRef.fetchVerified` (mirrors, proxy, trusted CAs, SHA-256 and size). With a large adapter, one pod holds a database lease (a compare-and-set row, no pod-local lock), downloads, stores the file for the others, and releases. The others wait and then pull from storage.

Archives are parsed in-process (`archive.ts`): no `tar` subprocess, no root, nothing executed. Paths with `..`, absolute paths, device nodes and links that leave the destination are refused; setuid bits are dropped. Files extract to a staging directory that is renamed into place. An entry that is no longer desired is deleted from the volume, and `listReferenced` lets the storage clean-up drop the objects.

## Gating call jobs

The place-call worker defers a job on a pod whose engines are not ready (`decideCallClaim`): it re-enqueues the call under a new job id after 5 seconds, up to 18 times, so a ready pod can take it. Only providers with `usesPlatformSpeech: true` (SIP) are gated; Twilio does its own speech. `runCall` claims the call row, so a call is never placed twice.

## Requiring a voice before activation

No engine is vendored in the image, so a voice is always installed or connected. `evaluateSpeechReadiness` (`@checkstack/voice-common`, `speech-readiness.ts`) is the one decision the backend and the UI share. It returns `ready_local` (a tts or both entry, installed, Ready on at least one server), `ready_remote` (a saved self-hosted or cloud connection), `installing`, `failed` or `no_engine`, and a message.

```ts
const readiness = evaluateSpeechReadiness({ entries: (await library.list()).entries });
if (!readiness.canActivate) throw new ORPCError("BAD_REQUEST", { message: readiness.message });
```

`setActiveProvider` applies it to providers with `usesPlatformSpeech: true` (SIP); a provider with its own speech (Twilio) is not gated. `uninstallSpeechEntry` applies `evaluateSpeechUninstall`: removing the last ready engine while such a provider is active is refused (removing a failed, installing or recognition entry is always allowed). `listProviders` exposes `usesPlatformSpeech` so the settings page shows the **Install a voice** step only where it matters.

## Speech to text

A speech-to-text engine registers through `speechToTextEngineExtensionPoint` with the same `libraryEntryId` rule. `transcribe` takes a `TranscribeRequest` (audio, format, locale, hints) and returns a `SpeechTranscript`: `text` and `confidence` are required, `language`, `segments` and `alternatives` are optional and additive. The platform's `SpeechTranscriber` (what a provider calls) takes and returns the same two types. An engine declares `inputFormats` and `locales`; the platform skips an engine that does not understand the call's language and never hands it a format it did not declare.

## Audio helpers

`voice-backend-api` exports a small deliberate audio surface for engine plugins: `parseWavPcm16`, `resamplePcm16`, `pcm16ToBytes`, `bytesToPcm16`, `TELEPHONY_SAMPLE_RATE`, `prepareSpeechText`, `matchingPronunciations` and `effectiveCpuCount` (the container's CPU quota, not the host's cores). The G.711 codec lives in the SIP provider and the cgroup parsing stays private.

## Variants

An entry that installs ONE of several artifacts (the whisper models) declares `variants: [{ artifactId, label, description, minCpuCores }]`, most preferred first. `pinsOf({ entry, variantId })` keeps every artifact that is not a variant plus the chosen one, so the install row, the reconciler stamp and the status all describe that one file. `installSpeechEntry({ entryId, variantId })` chooses (default: the first variant that fits the server's CPU) and installing another variant switches.

```ts
const modelsEntry: SpeechLibraryEntry = {
  meta: { id: "my-stt", /* ... */ },
  artifacts: [smallModel, baseModel, tinyModel],
  variants: [
    { artifactId: "whisper-small.en", label: "Whisper small", description: "More accurate", minCpuCores: 4 },
    { artifactId: "whisper-base.en", label: "Whisper base", description: "Faster", minCpuCores: 1 },
  ],
};
```

## Upload and prefetch

Two more ways to get bytes onto a pod, both through the same reconciler:

- **Upload** (`PUT /api/voice/speech-upload/<entryId>/<sha256>`, `library/upload-route.ts`). The body is STREAMED into the `voice-speech` namespace; the storage platform hashes and counts while writing and stores nothing on a mismatch. It needs the voice provider manage rule and a large-file adapter. The route opts into a larger body with `rpc.registerHttpHandler({ handler, path, maxBodyBytes })`; every other route keeps the 128 MiB default (`DEFAULT_MAX_REQUEST_BODY_BYTES`), and the host ceiling is `CHECKSTACK_MAX_UPLOAD_BYTES` (default 2 GiB). A handler that uses it must stream `req.body`.
- **Prefetch** (`core/voice-speech-prefetch`, `bun run core/voice-speech-prefetch/src/main.ts`). A one-shot init-container command. It builds the app's infrastructure from the database: `createNetworkService` over the saved outbound settings (read read-only by `createDatabaseConfigReader`, decrypted with `ENCRYPTION_MASTER_KEY`), `createHeadlessStorageService` over the same object index and adapters, and the database lease, then runs `reconcileSpeechEngines` for every installed entry. See the [user guide](/checkstack/user-guide/guides/choose-speech-providers-for-voice-calls/) for the Kubernetes snippet.

The lease compares `expires_at` (a `timestamp` without time zone holding UTC) with a bound `Date`, never SQL `now()`, which follows the session time zone; `lease.it.test.ts` runs it against Postgres in `Europe/Berlin` and `scripts/sql-now-comparison.test.ts` forbids the pattern repo-wide.

## Offline bundle

Every artifact of every entry is registered with `pinnedArtifactExtensionPoint`, so the Outbound network page lists it with its license.

## Neural voices: runtime notes

Kokoro and Kitten TTS run on `onnxruntime-web` (WebAssembly) because the native `onnxruntime-node` binary does not load on musl (the Alpine image). The model loads once per pod on first use and stays in memory (about 1.2 GB RSS); inference runs one text at a time with `min(4, cores)` threads (`CHECKSTACK_VOICE_TTS_THREADS`). Phonemes come from `misaki-js` (Apache-2.0, own lexicons, no eSpeak): the American dictionary for the `af_*`/`am_*` voices and the British one (`gb`) for `bf_*`/`bm_*`, chosen from the voice language. Other languages (Spanish, French, Italian, Brazilian Portuguese, Hindi) are Kokoro's **Multilingual** variant: the text goes through the `espeak-ng -q --ipa -v <language>` program of the eSpeak entry, run as a separate process (`espeak-phonemizer.ts`, argument array, never linked), and the IPA is passed to the model, which drops symbols it does not know. eSpeak NG is GPL-3.0: it is downloaded on request from the Alpine mirror by the eSpeak entry and never vendored (`scripts/kokoro-espeak-not-vendored.test.ts` and `scripts/dockerfile-no-gpl-speech.test.ts` guard this). Japanese and Mandarin voices exist in Kokoro but need misaki's own G2P (not eSpeak), so they are not offered. Engine `locales` stay `["en"]`: calls choose an engine by language, so non-English voices are used by previews today and by flows once flows pick a voice per language. A guard test (`scripts/no-gpl-phonemizer.test.ts`) fails when a GPL phonemizer (`phonemizer`, `kokoro-js`, `piper-phonemize`, ...) appears in any `package.json` or `bun.lock`.

## Real round trip

`scripts/speech-roundtrip.it.test.ts` runs the reconciler code path inside an Alpine container (the whisper-cli of the `whisper-build` stage, built with runtime CPU dispatch so it is portable and fast): it installs Flite and the whisper tiny model, synthesizes "Press one to acknowledge", transcribes it with `whisper-cli` and asserts the transcript.

```bash
CHECKSTACK_IT=1 CHECKSTACK_E2E_NETWORK=1 bun test scripts/speech-roundtrip.it.test.ts
```
