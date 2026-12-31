---
"@checkstack/speech-neural-backend": minor
"@checkstack/voice-common": major
"@checkstack/voice-backend-api": major
"@checkstack/voice-backend": major
"@checkstack/voice-frontend": major
"@checkstack/voice-sip-backend": minor
---

Natural voices for phone calls on your own CPU. The new plugin `@checkstack/speech-neural-backend` adds Kokoro (recommended, Apache-2.0, 5 voices) and Kitten TTS (Apache-2.0, 11 voices) to the speech library through the public extension points. Models are install-on-request, pinned by SHA-256, downloaded through the platform outbound service into shared storage and reconciled per pod (the air-gapped upload works for them). Flite stays as a small robotic fallback. The "Install a voice" step recommends the entry with the highest `recommendedRank`, which Kokoro declares.

Engine-independent platform features in `voice-backend`, working for any text to speech engine plugin:

- Streaming: engines marked `chunked` are spoken in chunks of 3 to 10 words, the next chunk computed while the current one plays; the SIP provider plays `say` steps this way (`TtsSynthesizer.synthesizeStream`).
- Clip cache in the shared `voice-tts-clips` storage namespace (engine, voice, locale, text) and background prerendering of the fixed texts of a call flow when it is saved, with garbage collection of clips of removed flows or texts.
- Text normalization (ISO dates, clock times, phone numbers digit by digit, hyphenated words) and administrator pronunciations (respelling or IPA, Settings, Voice calls, Pronunciations), applied cluster-wide with `voice.provider` gating.
- Voice choice per model (`setSpeechVoice`) and a server-side voice Preview (`previewSpeech`) in the library cards; requirements show cores and RAM per server that speaks.

BREAKING CHANGES:

- `TtsSynthesizer` has a required `synthesizeStream` method (`wholeSynthesizer` builds one from a plain `synthesize` for tests and simple engines).
- `speechLibraryExtensionPoint.register` returns a registration with `localFiles()`; `SynthesizeArgs` carries `pronunciations`; `TtsEngine` has optional `chunked` and `pronunciations`; entries have optional `voices` and `meta.recommendedRank`; `effectiveCpuCount` moved to `@checkstack/voice-backend-api`.
- The one-click recommended voice is no longer a hardcoded id: it is declared by entry metadata (`recommendedRank`).
- New RPCs `setSpeechVoice`, `previewSpeech`, `listPronunciations`, `addPronunciation`, `updatePronunciation`, `deletePronunciation`; `getSpeechLibrary` entries have `voices`.
- New tables `tts_clips`, `tts_clip_pins`, `voice_pronunciations` (new migration, append-only). State and scale: clips and pronunciations live in Postgres plus shared storage and the shared platform cache; every pod reads the same answer.
