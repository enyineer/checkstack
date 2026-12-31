---
title: "Speech library internals"
description: "How voice-backend installs, checks and ships speech engines on every pod: the reconciler, uploads, offline bundles and runtime notes."
---

This page is for people who change the speech library. To add an engine from a plugin, read [Speech providers](/checkstack/developer-guide/backend/speech-providers/).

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

## Upload and prefetch

Two more ways to get bytes onto a pod, both through the same reconciler:

- **Upload** (`PUT /api/voice/speech-upload/<entryId>/<sha256>`, `library/upload-route.ts`). The body is STREAMED into the `voice-speech` namespace; the storage platform hashes and counts while writing and stores nothing on a mismatch. It needs the voice provider manage rule and a large-file adapter. The route opts into a larger body with `rpc.registerHttpHandler({ handler, path, maxBodyBytes })`; every other route accepts 5 MiB, and the host ceiling is `CHECKSTACK_MAX_UPLOAD_BYTES` (default 2 GiB). A handler that uses it must stream `req.body`.
- **Prefetch** (`core/voice-speech-prefetch`, `bun run core/voice-speech-prefetch/src/main.ts`). A one-shot init-container command. It builds the app's infrastructure from the database: `createNetworkService` over the saved outbound settings (read read-only by `createDatabaseConfigReader`, decrypted with `ENCRYPTION_MASTER_KEY`), `createHeadlessStorageService` over the same object index and adapters, and the database lease, then runs `reconcileSpeechEngines` for every installed entry. See the [user guide](/checkstack/user-guide/guides/choose-speech-providers-for-voice-calls/) for the Kubernetes snippet.

The lease compares `expires_at` (a `timestamp` without time zone holding UTC) with a bound `Date`, never SQL `now()`, which follows the session time zone; `lease.it.test.ts` runs it against Postgres in `Europe/Berlin` and `scripts/sql-now-comparison.test.ts` forbids the pattern repo-wide.

## Offline bundle

Every artifact of every entry is registered with `pinnedArtifactExtensionPoint`, so the Outbound network page lists it with its license.

## Neural voices: runtime notes

Kokoro and Kitten TTS run on `onnxruntime-web` (WebAssembly) because the native `onnxruntime-node` binary does not load on musl (the Alpine image). The model loads once per pod on first use and stays in memory while it is used (about 1.2 GB RSS); inference runs one text at a time with `min(4, cores)` threads (`CHECKSTACK_VOICE_TTS_THREADS`). Phonemes come from `misaki-js` (Apache-2.0, own lexicons, no eSpeak): the American dictionary for the `af_*`/`am_*` voices and the British one (`gb`) for `bf_*`/`bm_*`, chosen from the voice language. Other languages (Spanish, French, Italian, Brazilian Portuguese, Hindi) are Kokoro's **Multilingual** variant: the text goes through the `espeak-ng -q --ipa -v <language>` program of the eSpeak entry, run as a separate process (`espeak-phonemizer.ts`, argument array, never linked), and the IPA is passed to the model, which drops symbols it does not know. eSpeak NG is GPL-3.0: it is downloaded on request from the Alpine mirror by the eSpeak entry and never vendored (`scripts/kokoro-espeak-not-vendored.test.ts` and `scripts/dockerfile-no-gpl-speech.test.ts` guard this). Japanese and Mandarin voices exist in Kokoro but need misaki's own G2P (not eSpeak), so they are not offered. The English Kokoro engine's `locales` stay `["en"]`, so its other voices are used by previews only. German calls use a second Kokoro engine (`kokoroGermanSpec` in `models.ts`, `locales: ["de"]`): the Apache-2.0 German fine-tune by Software Mansion, as the ONNX export pinned in `entries.ts` (the weights were compared tensor by tensor with the checkpoint, see the comment there), with its own pronunciation list in the model's phoneme notation (`german-pronunciations.ts`). eSpeak NG's German output needs two extra steps: `ç` is composed again after NFD, and `ʏ`, which the vocabulary lacks, becomes `yː` (with a plain `y` the voice says short `ü` unclearly). An engine releases its model after 15 minutes without a text (`IDLE_UNLOAD_MS`). WebAssembly memory never shrinks, so this makes room for the other model and lowers no process size. A guard test (`scripts/no-gpl-phonemizer.test.ts`) fails when a GPL phonemizer (`phonemizer`, `kokoro-js`, `piper-phonemize`, ...) appears in any `package.json` or `bun.lock`.

## Real round trip

`scripts/speech-roundtrip.it.test.ts` runs the reconciler code path inside an Alpine container (the whisper-cli of the `whisper-build` stage, built with runtime CPU dispatch so it is portable and fast): it installs Flite and the whisper tiny model, synthesizes "Press one to acknowledge", transcribes it with `whisper-cli` and asserts the transcript.

```bash
CHECKSTACK_IT=1 CHECKSTACK_E2E_NETWORK=1 bun test scripts/speech-roundtrip.it.test.ts
```

## The TinyASR engine

The `speech-tinyasr` plugin runs `checkstack-tinyasr`, our own program around the [tinyasr](https://github.com/dkaraush/tinyasr) library (Apache-2.0, pure Rust). It is built from a pinned commit in the `tinyasr-build` stage of the `Dockerfile` as a static binary. It runs as a separate process, one per language pack, because a crash of the library (it is built with `panic=abort`) must never take the server down. The protocol is length-prefixed binary frames over stdin and stdout (`plugins/speech-tinyasr-backend/src/protocol.ts`).

A process is started when a call is about to be placed, stays loaded until it was unused for 15 minutes, and a new one is started after a crash. At most six packs are loaded and eight answers are recognized at once per pack, one thread each. A recording is at most 90 seconds. The language codes of the 38 packs are written as data in `pack-data.ts`; `scripts/speech-tinyasr.it.test.ts` compares them with what the program reads from real models. The models give no probability, so a non-empty transcript has the confidence 0.8.

To run it in development, build `plugins/speech-tinyasr-backend/native` with a tinyasr checkout next to it and set `TINYASR_PATH`.

## The whisper.cpp engine

The whisper.cpp engine (the `speech-whisper` plugin) runs **whisper.cpp** (`whisper-cli`, built from the pinned MIT source in the `whisper-build` stage of the `Dockerfile`; the Alpine package is not used because it pulls GPL codecs into the image) as a subprocess with an argument array, the installed model, the call's language (`-l`) and the node's phrases as the initial prompt. The audio travels through a private temp directory that is always removed; confidence is the mean token probability.

The model is not part of the image. `plugins/speech-whisper-backend/src/speech-model.ts` pins the models (commit-pinned Hugging Face URLs, sizes and SHA-256): the English-only `small.en`, `base.en` and `tiny.en`, and the multilingual `base`, `small` and `small-q5_1`. The engine's `understands({ locale })` answers from the installed model, so the platform never sends it a language it would only guess. They are the **variants** of the `whisper-cpp` library entry: an install holds exactly one (`pinsOf({ entry, variantId })`), the administrator picks it on the whisper.cpp card, and `recommendedVariantOf({ variants, cpuCount })` proposes the first variant whose `minCpuCores` fits (`small.en` from 4 cores up, else `base.en`). `cpuCount` and whisper's thread count come from `effectiveCpuCount()` (exported by `voice-backend-api`), the smaller of the host's cores and the container's CPU quota (cgroup v2 `cpu.max`, or cgroup v1 `cpu.cfs_quota_us` over `cpu.cfs_period_us`, rounded down and never below 1), because `navigator.hardwareConcurrency` ignores `docker run --cpus` and Kubernetes limits. Installing, switching and uninstalling use the speech library procedures (`installSpeechEntry({ entryId, variantId? })`, `uninstallSpeechEntry`), not model-specific RPCs; there is no second model store.

### Where the model lives with several pods

Whisper models use the same state as every library entry (see [Speech providers](/checkstack/developer-guide/backend/speech-providers/)):

- **The decision is shared.** The install row of `whisper-cpp` in `speech_installs` pins the chosen model (URL, SHA-256, size). Uninstalling deletes the row.
- **The file is per pod.** Each pod's reconciler keeps it at `<CHECKSTACK_DATA_DIR>/voice/engines/whisper-cpp/<file>` and reports `ready` in `speech_pod_installs` only when the stamp of the pins is on its volume. `localFiles()` hands that path to the whisper engine, and only once the file is ready on THIS pod.
- **Shared storage.** With a large-file storage adapter the model is downloaded once, under a database lease, into the `voice-speech` namespace; the other pods pull it from there. An administrator can also upload the file (`PUT /api/voice/speech-upload/<entryId>/<sha256>`), so no pod needs internet access.
- **A shared volume needs no change.** If every pod mounts the same `voice/engines/` directory the stamp is already there and nothing is downloaded twice.

### Speech recognition latency

Measured with whisper.cpp 1.9.6 on an Apple M2 Max, CPU only (`-ng`), median of 3 runs after a warm-up, speech synthesized by espeak-ng, the whole `transcribe` call (process start, model load, inference):

| Audio | small.en 1 thread | small.en 2 | small.en 4 | base.en 1 | base.en 2 | base.en 4 |
|---|---|---|---|---|---|---|
| "What is wrong?" (1.3 s) | 8.4 s | 5.0 s | 3.0 s | 2.9 s | 1.7 s | 1.0 s |
| "Yes, I will take it." (1.9 s) | 9.8 s | 5.3 s | 3.2 s | 3.1 s | 1.7 s | 1.1 s |
| a 3.3 s sentence | 11.0 s | 6.2 s | 4.0 s | 3.7 s | 2.1 s | 1.3 s |
| a 6.8 s sentence | 13.3 s | 7.1 s | 4.9 s | 4.5 s | 2.4 s | 1.4 s |

The runtime image (Alpine, whisper.cpp 1.9.3, linux/arm64, CPU quota set with `docker run --cpus`) agrees: `small.en` answers "What is wrong?" and "Yes, I will take it." in 5.2 to 6.4 s with 2 CPUs and 3.6 s with 4; `base.en` in 2.1 s with 2 CPUs. `small.en` meets a 4 to 6 second answer budget only with about 4 free cores, and an M2 core is faster than a typical cloud vCPU. So: **use `base.en` on a server with 1 or 2 cores**, `small.en` with 4 or more, and raise a listen node's `transcribeSeconds` if the server is slow. `base.en` is less accurate on unusual words (the robotic espeak voice turned "yes" into nothing on some runs); the phrase hints and the keys cover that. Re-measure on your hardware with `plugins/speech-whisper-backend/src/whisper-engine.real.test.ts` (it prints the latency of each phrase when `WHISPER_MODEL_PATH` is set).
