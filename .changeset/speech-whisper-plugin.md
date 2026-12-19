---
"@checkstack/speech-whisper-backend": minor
---

whisper.cpp speech recognition moved out of `@checkstack/voice-backend` into the new plugin `@checkstack/speech-whisper-backend` (pluginId `speech-whisper`). It contributes the `whisper-cpp` library entry (English tiny, base and small models, pinned by SHA-256, one installed at a time) and the speech to text engine through the public extension points of `@checkstack/voice-backend-api`. The entry id is unchanged; the engine id is now qualified: `whisper.cpp` became `speech-whisper.whisper.cpp`. The model path comes from `registration.localFiles()`, a missing `whisper-cli` is reported through `engineProblem`, and `transcribe` returns a `SpeechTranscript` with `language` and, when whisper reports offsets, `segments`.
