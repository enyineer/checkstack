---
"@checkstack/voice-common": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
"@checkstack/voice-sip-backend": minor
"@checkstack/ai-backend": minor
---

Voice calls understand spoken answers and can have the assistant write what they say.

Contract changes inside the unreleased voice packages (nothing published breaks): `VoiceProvider.placeCall` now also receives `stt` (speech to text) and `assistant` (decides what a transcript means); `CallConversationEngine` gained `isAvailable()` and `respond` takes the step's `prompt` and `maxWords` and no longer returns a `goto` target; the `speech` call event can carry the assistant's `reply`; `VoiceProviderHost` gained `respond` (for webhook providers); `getVoiceStatus` returns a `speech` block.

- **Speech to text**: a built-in whisper.cpp engine (subprocess, English models). The model is not in the image: an administrator clicks **Enable speech recognition** in Settings > Organization > Voice calls, and Checkstack downloads the pinned model into the data volume (`CHECKSTACK_DATA_DIR/voice/models`) from its official source and verifies its SHA-256 (a mismatch is deleted and reported). Status: not installed, downloading with progress, ready, or failed with the reason. Transcription runs off the request path with bounded concurrency and a timeout. A missing binary or model is a clear configuration state: `listen` steps fall back to key presses and nothing crashes. The runtime images (`Dockerfile`, `Dockerfile.satellite`) now install `espeak-ng` and `whisper.cpp` (together about 114 MB, measured on linux/arm64).
- **SIP listen**: a `listen` step records the caller after the prompt with energy-based end-of-speech detection (silence hangover, the step's maximum length, a pre-roll), decodes G.711, transcribes and reports a `speech` event; key presses still win.
- **Assistant in calls** (`ai-backend` contributes the `CallConversationEngine`): assistant-written `say` steps and `listen` steps in assistant mode. It acts as the person called, with read-only tools of operational plugins only, the usual result redaction, plain-speech output within a word limit and a latency budget. A transcript can only select one of the step's own actions or get a short spoken answer; it is untrusted input. Without an AI connection the engine reports itself unavailable and calls use their fallbacks.
- **Builder**: "Preview with a recent problem" for assistant-written steps (shows the composed text and marks the fallback), phrase hints and an assistant mode switch with explanations on listen steps, and a Speech recognition section on the settings page.

State and scale: the choice of speech model is shared platform config and every pod keeps and fetches its own copy of the file (see the closeout changeset); transcription concurrency is bounded per pod because it bounds that process's CPU; everything the assistant decides is carried in the call events, so any pod replays the same outcome.
