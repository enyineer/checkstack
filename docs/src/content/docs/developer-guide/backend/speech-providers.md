---
title: "Speech providers"
description: "The speech library contract, the pinned artifact format, the reconciler that installs engines on every pod, and the license rules."
---

The speech library is how Checkstack gets text to speech (TTS) and speech to text (STT). `voice-backend` owns the extension point and the installer and ships NO engine: Flite, espeak-ng, TinyASR, whisper.cpp, the neural voices, the OpenAI API and a self-hosted speech server are plugins (`plugins/speech-*-backend`, `plugins/speech-openai-compatible-backend`) that contribute an entry and an engine through the public contract. This page is the contract and the rules behind it. The user view is [Choose speech providers](/checkstack/user-guide/guides/choose-speech-providers-for-voice-calls/).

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
    quality: "Natural voice",            // optional: how it sounds, in two or three words; shown first
    requirements: { cpuCores: 1, ramMb: 128, diskMb: 60, gpu: "none", arches: ["x64", "arm64"] },
    latency: "Under 1 s", languages: { kind: "tags", tags: ["en-US"] }, cost: "Free",
    privacy: "Audio stays on your servers.",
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

A card leads with the languages, `quality`, the download size and where the engine runs, then `summary`. Requirements, cost, privacy, `latency`, pros, cons and licenses wait under **Details**, so write `summary` for a person who does not know the engine: no license names and no API paths.

Metadata the platform uses beyond the facts shown on the card:

- `recommendedRank` (optional integer): the text to speech entry with the highest rank is offered by the "Install a voice" step. Nothing in `voice-backend` names an engine.
- `languages` (required): BCP-47 tags, never free text. `{ kind: "tags", tags: ["en-US", "en-GB"] }` lists what the entry speaks, `{ kind: "many", count: 100, tags: [...] }` an engine with dozens of languages (`count` and `tags` are optional; without tags the entry is offered under every language filter), `{ kind: "depends" }` an engine whose languages depend on the model or server the administrator runs. The UI turns tags into names with `Intl.DisplayNames` in the viewer's language and filters the library by base language (`en` covers `en-GB`); the helpers (`languagesSummary`, `languageOptions`, `filterEntriesByLanguage`, `groupVoicesByLanguage`) live in `@checkstack/voice-common`. Entry metadata is code, never stored, so changing `languages` migrates nothing.
- `voices[].language` (optional BCP-47 tag): the dialect a voice speaks. The picker groups voices by it (Kokoro: `en-US` and `en-GB`) and hides other languages while the library is filtered.
- `variants[]` (optional): alternatives of an entry, installed one at a time. A variant is its `artifactId` plus `alsoArtifactIds` (a SET of files, so two variants may share files, as Kokoro's English files are part of its Multilingual variant). Optional: `languages` (what that variant speaks; the card and the filter follow the installed one), `notice` (one sentence shown with the variant) and `requiresEntries` (ids of other library entries the variant needs). Installing such a variant installs the required entries too, asks for the license acknowledgement when one of them is copyleft, and blocks uninstalling a required entry while the variant is installed. The entry runs the required program through `registration.localProgramOf({ entryId })`, which only answers for entries its variants list. Never link or bundle the program: spawn it with an argument array.
- `voices[].artifactId` (optional): the artifact that holds the voice. The voice is offered only while that file is part of the install, so a variant that is not installed shows none of its voices.
- `defaultSpeed` (on the entry and on each voice, optional): the speed used until an administrator saves one. A voice's own value wins over the entry's. An engine without listed voices that speaks some languages faster than others also declares `defaultSpeedByLanguage` (`{ de: 0.9 }`), which wins over `defaultSpeed` for texts in that language. It only applies to an engine with a `speedRange` (see [Speaking speed](#speaking-speed)). Changing it needs no migration: a saved speed stays, and the others follow the new default.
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
  speedRange: { min: 0.7, max: 1.3 }, // optional: declare it when synthesize honors `speed`
  precedence: 10,               // higher wins among the engines that are ready
  chunked: true,                // see below
  pronunciations: [{ word: "Kubernetes", kind: "ipa", value: "kˌubɚnˈɛtiz" }],
  checkAvailable: async () => ((await registration.localFiles()) ? { available: true } : { available: false, reason: "Not installed" }),
  synthesize: async ({ text, locale, voice, speed = 1, pronunciations }) => ({ audio, format: "pcm_s16le_8k", durationMs }),
};
env.getExtensionPoint(ttsEngineExtensionPoint).register(engine);
```

The neural voices (Kokoro, Kitten TTS) are exactly this: the `@checkstack/speech-neural-backend` plugin registers two entries and two engines and imports nothing from `voice-backend` but the contract. So do `speech-flite`, `speech-espeak`, `speech-tinyasr`, `speech-whisper` and `speech-openai-compatible`. `scripts/speech-engine-plugins.test.ts` keeps every `plugins/speech-*-backend` on the contract, and `speech-guards.test.ts` fails when core names an engine.

### Speaking speed

Declare `speedRange` when your engine can speak slower or faster. `1` is your normal speed and `0.8` is slower. An administrator then sets a speed per voice, and the platform passes it as `SynthesizeArgs.speed`:

- `speed` is only ever set for an engine that declares `speedRange`, and always lies within it. It is absent at the normal speed, so treat absent as `1`.
- The platform stores the saved speed (`setSpeechSpeed`), applies the `defaultSpeed` of your entry or voice until one is saved, and makes the speed part of the clip key. At the normal speed the key is the same as without a speed.
- The platform never decides by engine id, so a third-party engine works the same way.

The built-in engines all declare 0.7 to 1.3:

| Engine | What the speed changes |
| --- | --- |
| Kokoro, Kitten TTS | the model's `speed` input |
| eSpeak NG | words per minute (`-s`, 150 at normal speed) |
| Flite | the `duration_stretch` feature (the inverse of the speed) |
| OpenAI API and your own speech server | `speed` in the speech request, left out at normal speed. A model or server that ignores it, such as OpenAI's `gpt-4o-mini-tts`, keeps its own speed. |

### What the platform does for every engine

These are platform features, not engine code:

- **Text normalization** before the engine sees the text: ISO dates and clock times as words, phone numbers digit by digit, hyphenated words split (`normalizeSpokenText`).
- **Pronunciations**: the administrator's words (Settings, Voice calls, Pronunciations) and `TtsEngine.pronunciations` are matched against the text; the ones that occur arrive in `SynthesizeArgs.pronunciations`. `respelling` is plain words (substitute them for a text engine), `ipa` is phonemes for engines that work on phonemes. An engine ignores what it cannot use. The matched pronunciations are part of the cache key.
- **Chunking and streaming**: an engine with `chunked: true` (a model that is slow for a whole prompt) is called per chunk of 3 to 10 words; `TtsSynthesizer.synthesizeStream` yields the pieces in order and starts the next chunk while the consumer plays the current one. The SIP provider plays `say` steps this way. An engine without the flag answers whole prompts, and each is stored as one clip.
- **Clip cache**: every chunk (or whole prompt) is stored in the shared `voice-tts-clips` storage namespace (small objects, indexed in Postgres by a hash of engine, voice, locale, text and, when it is not normal, speed), so a fixed prompt is synthesized once for the whole cluster. Without shared storage the shared platform cache is used. Idle clips are dropped after 14 days; the namespace's `listReferenced` returns the audio still indexed, so the storage clean-up removes the rest.
- **Prerendering**: saving a call flow queues a background job that renders its fixed texts (the chunks, or whole prompts, without `{{variables}}`) and pins them to the flow; deleting or editing the flow releases them. A voice, speed, pronunciation or engine change renders every flow again, and so does every start of the backend. A call then only synthesizes what it fills in.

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

## Speech to text

A speech-to-text engine registers through `speechToTextEngineExtensionPoint` with the same `libraryEntryId` rule. `transcribe` takes a `TranscribeRequest` (audio, format, locale, hints) and returns a `SpeechTranscript`: `text` and `confidence` are required, `language`, `segments` and `alternatives` are optional and additive. The platform's `SpeechTranscriber` (what a provider calls) takes and returns the same two types. An engine declares `inputFormats` and `locales`; the platform skips an engine that does not understand the call's language and never hands it a format it did not declare. When the answer depends on what is installed (a model), also implement `understands({ locale })`; it wins over `locales`.

## Live recognition

An engine may recognize while the person speaks by adding `openStream`; `prepare` lets it load before a call starts. Both are optional.

```ts
interface SpeechToTextEngine {
  transcribe(args: TranscribeRequest & { signal?: AbortSignal }): Promise<SpeechTranscript>;
  openStream?(args: SpeechStreamRequest): Promise<SpeechStream>;
  prepare?(args: { locale: string }): Promise<void>;
}
type SpeechStreamRequest = Omit<TranscribeRequest, "audio"> & {
  signal: AbortSignal;
  onPartial?: (args: { text: string }) => void;
  onEndOfTurn?: (args: { atMs: number }) => void;
};
interface SpeechStream {
  push(args: { audio: Uint8Array }): void;
  finish(): Promise<SpeechTranscript>;
  abort(): void;
}
```

- `push` never waits; the audio is in the request's `format`, in order. A model that needs another rate resamples across pieces with `createStreamingUpsampler`.
- Report `onEndOfTurn` only when the words form a finished sentence. `atMs` is the position in the pushed audio it was judged at; the phone provider ignores a judgement about an earlier pause.
- Keep `transcribe` working: it is the fallback.

A phone provider uses `SpeechTranscriber.openStream`, which works with every engine. It keeps the audio and transcribes the whole recording at `finish` when the engine cannot stream, when too many streams are open, or when a stream fails at any point. The SIP provider opens it when the caller starts to speak, ends the answer after half a second of quiet instead of 0.9 s when the engine reports the end of turn, and never changes the longest answer. A pressed key ends listening at once.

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

## Packs

An entry whose downloads can be combined declares `packs` instead of `variants`. Any number of packs can be installed, and adding or removing one neither downloads the others again nor interrupts them.

```ts
packs: [
  {
    id: "fr-de",
    label: "French and German",
    languages: ["fr", "de"],
    artifactIds: ["fr-de"],
    preferredFor: [],
  },
],
```

- Artifacts that no pack lists are shared and installed once. Pack files are of the kind `file` or `gz`; a `gz` artifact states `unpackedBytes`, and unpacking stops above it.
- `installSpeechEntry({ entryId, packIds })` adds packs (without `packIds`: those the call flows need). `uninstallSpeechEntry({ entryId, packIds })` removes them; removing the last one removes the entry.
- `localFiles()` returns the files that are on this server now, so an engine uses each pack as soon as it arrives.
- When several packs have a language, `preferredFor` names the first choice.
- Give a file that no voice, variant or pack names a `label`, so the offline bundle lists it in words.

## Inside the platform

To change the platform itself, read [Speech library internals](/checkstack/developer-guide/internals/speech-providers/).
