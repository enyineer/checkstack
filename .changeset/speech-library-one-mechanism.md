---
"@checkstack/voice-common": major
"@checkstack/voice-backend-api": major
"@checkstack/voice-backend": major
"@checkstack/voice-frontend": major
"@checkstack/voice-speech-prefetch": minor
"@checkstack/backend-api": minor
"@checkstack/backend": minor
"@checkstack/storage-backend": minor
---

Speech library: whisper models use the one library mechanism, the init-container prefetch runs the platform's own code, files can be uploaded for air-gapped installs, and whisper-cli is portable and fast.

BREAKING CHANGES:

- The RPCs `getSpeechRecognition`, `enableSpeechRecognition` and `removeSpeechModel` and their schemas (`SpeechRecognitionSettings`, `SpeechModelInfo`, `SpeechInstances`, ...) are removed. Install, switch and uninstall a whisper model with `installSpeechEntry({ entryId: "whisper-cpp", variantId })` and `uninstallSpeechEntry`; the model state is the ordinary per-server state of the `whisper-cpp` entry.
- `installSpeechEntry` input `modelId` is renamed `variantId`.
- `SpeechLibraryEntry` gains `variants` (installs exactly one of several artifacts); `SpeechLibraryEntryStatus` gains `variants`, `files` and `engineProblem`.
- The old model store, its `speech-model.selected` config row, the `speech-pod.<pod>` report rows and the `<dataDir>/voice/models` folder are gone. Existing installs keep working: at the first start the selected model is imported as an install row (`speech_installs`), and a model file already on a server's disk is re-hashed and kept, so it is not downloaded again.
- `bun run core/voice-backend/src/library/prefetch.ts` is replaced by `bun run core/voice-speech-prefetch/src/main.ts`, which needs `DATABASE_URL` (and `ENCRYPTION_MASTER_KEY`) like the app.

What is new:

- **Upload for air-gapped installs**: "Install without internet access" on a library card lists the pinned files; each upload is streamed (`PUT /api/voice/speech-upload/<entry>/<sha256>`) into the shared `voice-speech` storage, checked against the pinned SHA-256 and size (a mismatch stores nothing) and then installed by every server with no network. Needs large-file storage (the page points to Settings > Storage) and the voice provider manage rule.
- **Prefetch uses the real platform code**: the init-container command runs the app's reconciler with the saved outbound network settings (mirror rules, proxy, trusted certificates), the shared storage and the database lease, for every installed entry including whisper models.
- **Download lease fix**: the lease compared its `timestamp without time zone` expiry with SQL `now()`, so on a server not on UTC a fresh lease looked expired and two pods could download the same file. It now binds the instant. Integration test against Postgres in `Europe/Berlin` and a repo guard against `now()` comparisons.
- **whisper-cli performance**: built with runtime CPU feature dispatch (`GGML_BACKEND_DL` + `GGML_CPU_ALL_VARIANTS`) instead of a baseline-only build: about 25 to 35 percent faster on arm64, portable to old CPUs.
- **Platform**: `registerHttpHandler(handler, path, { maxBodyBytes })` lets one route accept a large streamed body (every other route keeps the default, host ceiling `CHECKSTACK_MAX_UPLOAD_BYTES`, default 2 GiB); `decryptConfigSecrets` is shared by the config service and headless readers; `createHeadlessStorageService` builds the storage service outside the plugin host.

State and scale: the desired state (`speech_installs`), per-pod status and the lease are Postgres rows; the model file is per pod by design (the file whisper opens), "ready" is derived from the verified file on that pod, and with large-file storage it is downloaded once and shared.
